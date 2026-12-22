"""Snapshot scanner & version manager for callmark.

Reads config.json + .docignore, runs the configured language adapter, executes
validation automatically, and persists an immutable versioned snapshot under:
    data/versions/<scan_id>/
        manifest.json
        file_tree.json
        graph.json
        entrypoints.json
        validation.json
and updates data/versions/index.json (supporting user-renamable snapshot names).
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import subprocess
import sys
import uuid
from typing import Any

if __package__ in {None, ""}:
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from scanner.adapters.base import ExtractedFile, LanguageAdapter
from scanner.adapters.python_ast import PythonASTAdapter
from scanner.ignore import IgnoreMatcher, compile_profile_patterns, matches_profile
from scanner.validator import build_validation_report, format_validation_summary


def get_adapter(language: str) -> LanguageAdapter:
    lang = language.lower().strip()
    if lang == "python":
        return PythonASTAdapter()
    raise ValueError(f"Unsupported language '{language}'. Currently supported: python")


def load_config(config_path: Path) -> dict[str, Any]:
    raw = json.loads(config_path.read_text(encoding="utf-8"))
    if not raw.get("target_path"):
        raise ValueError("config.json must define 'target_path'")
    raw.setdefault("language", "python")
    raw.setdefault("ignore_file", ".docignore")
    raw.setdefault("data_dir", "data")
    raw.setdefault("default_profile", "default")
    raw.setdefault("profiles", {"default": {"label": "Default", "description": "", "include_patterns": [], "exclude_patterns": []}})
    raw.setdefault("layer_rules", [])
    raw.setdefault("folder_descriptions", {})
    raw.setdefault("entry_point_decorators", [])
    raw.setdefault("defaults", {"priority": "normal", "role": "helper", "layer": "unassigned", "tags": [], "skip_children": False})
    return raw


def _git_info(target_path: Path) -> dict[str, str | None]:
    def run(cmd: list[str]) -> str | None:
        try:
            out = subprocess.check_output(cmd, cwd=target_path, stderr=subprocess.DEVNULL, text=True).strip()
            return out or None
        except Exception:
            return None

    return {
        "commit": run(["git", "rev-parse", "--short", "HEAD"]),
        "branch": run(["git", "rev-parse", "--abbrev-ref", "HEAD"]),
        "dirty": "true" if run(["git", "status", "--porcelain"]) else "false",
    }


def _resolve_profile(config: dict[str, Any], profile_name: str | None) -> tuple[str, dict[str, Any]]:
    profiles = config["profiles"]
    chosen = profile_name or config.get("default_profile") or next(iter(profiles.keys()))
    if chosen not in profiles:
        raise ValueError(f"Unknown scan profile '{chosen}'. Available: {', '.join(profiles.keys())}")
    return chosen, profiles[chosen]


def _collect_paths(
    config: dict[str, Any],
    base_dir: Path,
    profile_name: str | None = None,
) -> tuple[list[tuple[Path, str]], dict[str, Any]]:
    """Walk target_path applying .docignore and scan profile patterns."""
    target_path = Path(config["target_path"]).expanduser().resolve()
    adapter = get_adapter(config["language"])
    ignore_path = Path(config["ignore_file"])
    if not ignore_path.is_absolute():
        ignore_path = (base_dir / ignore_path).resolve()
    matcher = IgnoreMatcher.from_file(ignore_path)

    active_name, profile = _resolve_profile(config, profile_name)
    includes, excludes = compile_profile_patterns(
        profile.get("include_patterns", []),
        profile.get("exclude_patterns", []),
    )

    included: list[tuple[Path, str]] = []
    ignored_by_docignore: list[dict[str, str]] = []
    ignored_by_profile: list[str] = []
    ignored_dirs: list[dict[str, str]] = []

    def walk(directory: Path) -> None:
        try:
            entries = sorted(directory.iterdir(), key=lambda p: (not p.is_dir(), p.name.lower()))
        except PermissionError:
            return
        for entry in entries:
            rel_posix = entry.relative_to(target_path).as_posix()
            if entry.is_dir():
                reason = matcher.match_reason(rel_posix, is_dir=True)
                if reason:
                    ignored_dirs.append({"path": rel_posix + "/", "rule": reason})
                    continue
                walk(entry)
            elif entry.is_file():
                if not entry.name.endswith(adapter.extensions):
                    continue
                reason = matcher.match_reason(rel_posix, is_dir=False)
                if reason:
                    ignored_by_docignore.append({"path": rel_posix, "rule": reason})
                    continue
                ok, skip_reason = matches_profile(rel_posix, includes, excludes)
                if not ok:
                    ignored_by_profile.append(rel_posix)
                    continue
                included.append((entry, rel_posix))

    walk(target_path)

    preview = {
        "target_path": str(target_path),
        "language": config["language"],
        "profile": active_name,
        "profile_label": profile.get("label", active_name),
        "profile_description": profile.get("description", ""),
        "include_patterns": profile.get("include_patterns", []),
        "exclude_patterns": profile.get("exclude_patterns", []),
        "ignore_file": str(ignore_path),
        "ignore_rules": matcher.raw_rules(),
        "ignore_errors": matcher.errors,
        "included_count": len(included),
        "included_files": [rel for _, rel in included],
        "ignored_dirs": ignored_dirs,
        "ignored_by_docignore_count": len(ignored_by_docignore),
        "ignored_by_docignore": ignored_by_docignore[:200],
        "ignored_by_profile_count": len(ignored_by_profile),
        "ignored_by_profile": ignored_by_profile[:200],
    }
    return included, preview


def scan_repository(
    config: dict[str, Any],
    base_dir: Path,
    profile_name: str | None = None,
) -> tuple[list[ExtractedFile], dict[str, Any], tuple[list[dict[str, Any]], list[dict[str, Any]]]]:
    adapter = get_adapter(config["language"])
    included, preview = _collect_paths(config, base_dir, profile_name=profile_name)
    defaults = config["defaults"]
    layer_rules = config["layer_rules"]
    entry_decs = config["entry_point_decorators"]

    files: list[ExtractedFile] = []
    for abs_path, rel_posix in included:
        ef = adapter.parse_file(abs_path, rel_posix, defaults, layer_rules, entry_decs)
        files.append(ef)

    edges, external_nodes = adapter.resolve_graph(files)
    return files, preview, (edges, external_nodes)


def _build_file_tree(
    files: list[ExtractedFile],
    folder_descriptions: dict[str, str],
) -> dict[str, Any]:
    root: dict[str, Any] = {
        "name": "/",
        "path": "",
        "type": "folder",
        "description": "",
        "children": {},
    }

    init_docs: dict[str, str] = {}
    for ef in files:
        if ef.path.endswith("/__init__.py"):
            folder = ef.path[: -len("/__init__.py")]
            if ef.docstring:
                init_docs[folder] = ef.docstring

    for ef in files:
        parts = ef.path.split("/")
        cur = root
        accum: list[str] = []
        for folder_name in parts[:-1]:
            accum.append(folder_name)
            fpath = "/".join(accum)
            if folder_name not in cur["children"]:
                desc = folder_descriptions.get(fpath) or init_docs.get(fpath) or ""
                desc_source = "config" if fpath in folder_descriptions else ("__init__.py" if fpath in init_docs else "none")
                cur["children"][folder_name] = {
                    "name": folder_name,
                    "path": fpath,
                    "type": "folder",
                    "description": desc,
                    "description_source": desc_source,
                    "children": {},
                }
            cur = cur["children"][folder_name]

        fname = parts[-1]
        sym_count = len(ef.symbols)
        doc_count = sum(1 for s in ef.symbols if s.has_docstring)
        meta_count = sum(1 for s in ef.symbols if s.has_meta)
        cur["children"][fname] = {
            "name": fname,
            "path": ef.path,
            "type": "file",
            "lines": ef.lines,
            "layer": ef.meta["layer"]["value"],
            "priority": ef.meta["priority"]["value"],
            "role": ef.meta["role"]["value"],
            "has_docstring": ef.has_docstring,
            "has_meta": ef.has_meta,
            "symbols_count": sym_count,
            "doc_coverage_pct": round((doc_count / sym_count) * 100, 1) if sym_count else 100.0,
            "meta_coverage_pct": round((meta_count / sym_count) * 100, 1) if sym_count else 100.0,
        }

    def finalize(node: dict[str, Any]) -> dict[str, Any]:
        if node["type"] == "file":
            return node
        raw_children = list(node["children"].values())
        children = [finalize(c) for c in raw_children]
        children.sort(key=lambda c: (0 if c["type"] == "folder" else 1, c["name"].lower()))
        node["children"] = children
        node["file_count"] = sum(1 if c["type"] == "file" else c["file_count"] for c in children)
        node["lines"] = sum(c["lines"] for c in children)
        node["symbols_count"] = sum(c["symbols_count"] for c in children)
        return node

    return finalize(root)


def _versions_dir(config: dict[str, Any], base_dir: Path) -> Path:
    d = Path(config["data_dir"])
    if not d.is_absolute():
        d = (base_dir / d).resolve()
    vdir = d / "versions"
    vdir.mkdir(parents=True, exist_ok=True)
    return vdir


def load_version_index(config: dict[str, Any], base_dir: Path) -> dict[str, Any]:
    index_path = _versions_dir(config, base_dir) / "index.json"
    if not index_path.exists():
        return {"latest_id": None, "versions": []}
    return json.loads(index_path.read_text(encoding="utf-8"))


def save_version_index(config: dict[str, Any], base_dir: Path, index: dict[str, Any]) -> None:
    index_path = _versions_dir(config, base_dir) / "index.json"
    index_path.write_text(json.dumps(index, indent=2), encoding="utf-8")


def rename_version(config: dict[str, Any], base_dir: Path, version_id: str, new_name: str) -> dict[str, Any]:
    index = load_version_index(config, base_dir)
    for v in index["versions"]:
        if v["id"] == version_id:
            v["name"] = new_name.strip() or v["id"]
            save_version_index(config, base_dir, index)
            return v
    raise KeyError(f"Version '{version_id}' not found")


def run_sync(
    config_path: Path,
    profile_name: str | None = None,
    version_name: str | None = None,
) -> tuple[dict[str, Any], dict[str, Any]]:
    config = load_config(config_path)
    base_dir = config_path.parent
    files, preview, (edges, external_nodes) = scan_repository(config, base_dir, profile_name=profile_name)
    validation = build_validation_report(files)
    file_tree = _build_file_tree(files, config.get("folder_descriptions", {}))
    git = _git_info(Path(config["target_path"]).expanduser().resolve())

    now = datetime.now(timezone.utc)
    stamp = now.strftime("%Y%m%d-%H%M%S")
    active_profile = preview["profile"]
    scan_uuid = str(uuid.uuid4())
    scan_id = f"{stamp}-{active_profile}"
    vdir = _versions_dir(config, base_dir)
    out_dir = vdir / scan_id
    # Ensure uniqueness if run twice in the same second
    suffix = 1
    while out_dir.exists():
        suffix += 1
        scan_id = f"{stamp}-{active_profile}-{suffix}"
        out_dir = vdir / scan_id
    out_dir.mkdir(parents=True, exist_ok=True)

    # Serialize files & symbols
    file_records: dict[str, Any] = {}
    symbol_records: dict[str, Any] = {}
    entrypoints: list[dict[str, Any]] = []

    for ef in files:
        file_records[ef.path] = {
            "path": ef.path,
            "language": ef.language,
            "lines": ef.lines,
            "docstring": ef.docstring,
            "has_docstring": ef.has_docstring,
            "has_meta": ef.has_meta,
            "meta_location": ef.meta_location,
            "meta": ef.meta,
            "meta_errors": ef.meta_errors,
            "exports": ef.exports,
            "symbols": [s.id for s in ef.symbols],
            "parse_error": ef.parse_error,
        }
        for s in ef.symbols:
            symbol_records[s.id] = {
                "id": s.id,
                "name": s.name,
                "qualname": s.qualname,
                "kind": s.kind,
                "file_path": s.file_path,
                "line": s.line,
                "end_line": s.end_line,
                "signature": s.signature,
                "parent_class": s.parent_class,
                "decorators": s.decorators,
                "docstring": s.docstring,
                "has_docstring": s.has_docstring,
                "has_meta": s.has_meta,
                "meta_location": s.meta_location,
                "meta": s.meta,
                "meta_errors": s.meta_errors,
                "is_entrypoint": s.is_entrypoint,
                "entrypoint_label": s.entrypoint_label,
            }
            if s.is_entrypoint:
                entrypoints.append({
                    "id": s.id,
                    "label": s.entrypoint_label or s.qualname,
                    "name": s.name,
                    "file_path": s.file_path,
                    "line": s.line,
                    "layer": s.meta["layer"]["value"],
                    "priority": s.meta["priority"]["value"],
                })

    entrypoints.sort(key=lambda e: (e["file_path"], e["line"]))

    display_name = (version_name or "").strip() or f"{preview['profile_label']} · {now.strftime('%Y-%m-%d %H:%M UTC')}"

    manifest = {
        "id": scan_id,
        "uuid": scan_uuid,
        "name": display_name,
        "repo_name": config.get("name", Path(config["target_path"]).name),
        "target_path": str(Path(config["target_path"]).expanduser().resolve()),
        "language": config["language"],
        "profile": active_profile,
        "profile_label": preview["profile_label"],
        "created_at": now.isoformat(),
        "git": git,
        "stats": {
            "files": len(files),
            "symbols": len(symbol_records),
            "edges": len(edges),
            "external_nodes": len(external_nodes),
            "entrypoints": len(entrypoints),
            "total_lines": sum(ef.lines for ef in files),
            "ignored_dirs": len(preview["ignored_dirs"]),
            "ignored_by_docignore": preview["ignored_by_docignore_count"],
            "ignored_by_profile": preview["ignored_by_profile_count"],
        },
        "coverage": validation["summary"],
        "ignore_rules": preview["ignore_rules"],
        "ignore_errors": preview["ignore_errors"],
        "ignored_dirs": preview["ignored_dirs"],
        "ignored_by_docignore_sample": preview["ignored_by_docignore"][:50],
        "ignored_by_profile_sample": preview["ignored_by_profile"][:50],
        "config_snapshot": {
            "language": config["language"],
            "target_path": str(Path(config["target_path"]).expanduser().resolve()),
            "profile": active_profile,
            "include_patterns": preview["include_patterns"],
            "exclude_patterns": preview["exclude_patterns"],
            "layer_rules": config.get("layer_rules", []),
            "folder_descriptions": config.get("folder_descriptions", {}),
            "entry_point_decorators": config.get("entry_point_decorators", []),
            "defaults": config.get("defaults", {}),
        },
    }

    graph = {
        "files": file_records,
        "symbols": symbol_records,
        "external_nodes": {n["id"]: n for n in external_nodes},
        "edges": edges,
    }

    (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    (out_dir / "file_tree.json").write_text(json.dumps(file_tree, indent=2), encoding="utf-8")
    (out_dir / "graph.json").write_text(json.dumps(graph), encoding="utf-8")
    (out_dir / "entrypoints.json").write_text(json.dumps(entrypoints, indent=2), encoding="utf-8")
    (out_dir / "validation.json").write_text(json.dumps(validation, indent=2), encoding="utf-8")

    # Update index.json
    index = load_version_index(config, base_dir)
    entry = {
        "id": scan_id,
        "uuid": scan_uuid,
        "name": display_name,
        "profile": active_profile,
        "profile_label": preview["profile_label"],
        "created_at": now.isoformat(),
        "git_commit": git["commit"],
        "git_branch": git["branch"],
        "stats": manifest["stats"],
        "coverage": validation["summary"],
    }
    index["versions"].insert(0, entry)
    index["latest_id"] = scan_id
    save_version_index(config, base_dir, index)

    # Also write data/latest.json convenience pointer
    (vdir.parent / "latest.json").write_text(
        json.dumps({"latest_id": scan_id, "latest_uuid": scan_uuid}, indent=2),
        encoding="utf-8",
    )
    return manifest, validation


def find_version_entry(config: dict[str, Any], base_dir: Path, identifier: str) -> dict[str, Any] | None:
    """Resolve a snapshot entry by either UUID or legacy folder ID."""
    index = load_version_index(config, base_dir)
    for v in index.get("versions", []):
        if v.get("uuid") == identifier or v.get("id") == identifier:
            return v
    return None


def rename_version_by_any(config: dict[str, Any], base_dir: Path, identifier: str, new_name: str) -> dict[str, Any]:
    """Rename a snapshot matched by either UUID or folder ID."""
    index = load_version_index(config, base_dir)
    for v in index["versions"]:
        if v.get("uuid") == identifier or v.get("id") == identifier:
            v["name"] = new_name.strip() or v["id"]
            save_version_index(config, base_dir, index)
            return v
    raise KeyError(f"Version '{identifier}' not found")


def main() -> int:
    parser = argparse.ArgumentParser(description="Run callmark repository scan and generate versioned snapshot.")
    parser.add_argument("--config", "-c", default="config.json", help="Path to config.json")
    parser.add_argument("--profile", "-p", default=None, help="Scan profile name")
    parser.add_argument("--name", "-n", default=None, help="Optional human label for this snapshot version")
    parser.add_argument("--preview", action="store_true", help="Preview included & skipped files without writing data/")
    args = parser.parse_args()

    cfg_path = Path(args.config).resolve()
    cfg = load_config(cfg_path)

    if args.preview:
        _, preview = _collect_paths(cfg, cfg_path.parent, profile_name=args.profile)
        print(f"Profile: {preview['profile']} ({preview['profile_label']})")
        print(f"Included files: {preview['included_count']}")
        print(f"Ignored dirs: {len(preview['ignored_dirs'])}")
        for d in preview["ignored_dirs"]:
            print(f"  [dir] {d['path']}  (rule: {d['rule']})")
        print(f"Ignored files (.docignore): {preview['ignored_by_docignore_count']}")
        print(f"Skipped files (outside profile): {preview['ignored_by_profile_count']}")
        return 0

    manifest, validation = run_sync(cfg_path, profile_name=args.profile, version_name=args.name)
    print(f"Saved snapshot: {manifest['id']} ('{manifest['name']}')")
    print(
        f"Stats: {manifest['stats']['files']} files, {manifest['stats']['symbols']} symbols, "
        f"{manifest['stats']['edges']} edges, {manifest['stats']['entrypoints']} entrypoints"
    )
    print()
    print(format_validation_summary(validation))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
