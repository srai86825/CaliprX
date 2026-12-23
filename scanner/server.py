"""Zero-dependency local HTTP server for CaliprX UI.

Serves:
- GET  /api/config                       -> active config, profiles, ignore rules
- GET  /api/versions                     -> snapshot index.json
- GET  /api/versions/<id>/<artifact>     -> manifest | file_tree | graph | entrypoints | validation
- PATCH /api/versions/<id>               -> rename a snapshot version { "name": "..." }
- POST /api/preview-scan                 -> preview .docignore + skipped files for a profile
- POST /api/sync                         -> run scan + validation, create new snapshot version
- GET  /api/validate?profile=...&file=.. -> live validation without saving a snapshot
- Static web UI from web/dist/ (SPA fallback) when built.
"""

from __future__ import annotations

import argparse
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import sys
from typing import Any
from urllib.parse import parse_qs, urlparse

if __package__ in {None, ""}:
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from scanner.export_static import export_static_bundle
from scanner.guide_generator import check_llm_status, generate_guide
from scanner.ignore import IgnoreMatcher
from scanner.sync import (
    _collect_paths,
    _versions_dir,
    find_version_entry,
    load_config,
    load_version_index,
    rename_version_by_any,
    run_sync,
    scan_repository,
)
from scanner.validator import build_validation_report

ALLOWED_ARTIFACTS = {"manifest", "file_tree", "graph", "entrypoints", "validation", "guide"}


def _make_handler(config_path: Path, dist_dir: Path):
    base_dir = config_path.parent

    class CaliprXHandler(SimpleHTTPRequestHandler):
        def __init__(self, *args: Any, **kwargs: Any) -> None:
            super().__init__(*args, directory=str(dist_dir), **kwargs)

        def log_message(self, format: str, *args: Any) -> None:
            sys.stderr.write(f"[CaliprX] {self.command} {self.path} -> {args[1] if len(args) > 1 else ''}\n")

        def _send_cors(self) -> None:
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, PATCH, PUT, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")

        def _send_json(self, payload: Any, status: int = 200) -> None:
            body = json.dumps(payload).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self._send_cors()
            self.end_headers()
            self.wfile.write(body)

        def _read_json_body(self) -> dict[str, Any]:
            length = int(self.headers.get("Content-Length", "0") or "0")
            if length <= 0:
                return {}
            raw = self.rfile.read(length).decode("utf-8")
            return json.loads(raw) if raw.strip() else {}

        def do_OPTIONS(self) -> None:  # noqa: N802
            self.send_response(HTTPStatus.NO_CONTENT)
            self._send_cors()
            self.end_headers()

        def do_GET(self) -> None:  # noqa: N802
            parsed = urlparse(self.path)
            path = parsed.path
            qs = parse_qs(parsed.query)

            try:
                if path == "/api/prompts":
                    root = Path(__file__).resolve().parent.parent
                    tpl_dir = root / "caliprx" / "templates"
                    def _read_tpl(filename: str) -> str:
                        for cand in (tpl_dir / filename, root / filename):
                            if cand.exists():
                                return cand.read_text(encoding="utf-8")
                        return ""
                    return self._send_json({
                        "annotate_prompt": _read_tpl("ANNOTATE_PROMPT.md"),
                        "agent_rules": _read_tpl("AGENT_RULES.md"),
                        "config_example": _read_tpl("config.example.json"),
                        "docignore_example": _read_tpl(".docignore.example"),
                    })

                if path == "/api/config":
                    if not config_path.exists():
                        return self._send_json({
                            "needs_setup": True,
                            "static_mode": False,
                            "name": Path.cwd().name,
                            "language": "python",
                            "target_path": str(Path.cwd().resolve()),
                            "default_profile": "core-only",
                            "profiles": {},
                            "layer_rules": [],
                            "folder_descriptions": {},
                            "entry_point_decorators": ["app.get", "app.post", "app.put", "app.delete", "router.get", "router.post"],
                            "defaults": {"priority": "normal", "role": "helper", "layer": "unassigned", "tags": [], "skip_children": False},
                            "llm": {},
                            "llm_status": {
                                "configured": False,
                                "provider": None,
                                "model": None,
                                "api_key_env": "OPENAI_API_KEY",
                                "message": "Complete setup to configure optional AI credentials.",
                            },
                            "ignore_file": str((base_dir / ".docignore").resolve()),
                            "ignore_text": "",
                            "ignore_rules": [],
                            "raw_config": None,
                        })
                    cfg = load_config(config_path)
                    ignore_path = Path(cfg["ignore_file"])
                    if not ignore_path.is_absolute():
                        ignore_path = (base_dir / ignore_path).resolve()
                    matcher = IgnoreMatcher.from_file(ignore_path)
                    ignore_text = ignore_path.read_text(encoding="utf-8") if ignore_path.exists() else ""
                    return self._send_json({
                        "needs_setup": False,
                        "static_mode": False,
                        "name": cfg.get("name"),
                        "language": cfg["language"],
                        "target_path": cfg["target_path"],
                        "default_profile": cfg["default_profile"],
                        "profiles": cfg["profiles"],
                        "layer_rules": cfg["layer_rules"],
                        "folder_descriptions": cfg.get("folder_descriptions", {}),
                        "entry_point_decorators": cfg.get("entry_point_decorators", []),
                        "defaults": cfg["defaults"],
                        "llm": {
                            k: v for k, v in (cfg.get("llm") or {}).items()
                            if "key" not in k.lower() or k.lower().endswith("_env")
                        },
                        "llm_status": check_llm_status(cfg, base_dir),
                        "ignore_file": str(ignore_path),
                        "ignore_text": ignore_text,
                        "ignore_rules": matcher.raw_rules(),
                        "raw_config": cfg,
                    })

                if path == "/api/versions":
                    if not config_path.exists():
                        return self._send_json({"latest_id": None, "latest_uuid": None, "versions": []})
                    cfg = load_config(config_path)
                    return self._send_json(load_version_index(cfg, base_dir))

                if path.startswith("/api/versions/"):
                    parts = path.strip("/").split("/")
                    if len(parts) == 4:
                        _, _, version_ref, artifact = parts
                        if artifact not in ALLOWED_ARTIFACTS:
                            return self._send_json({"error": f"Unknown artifact '{artifact}'"}, 404)
                        cfg = load_config(config_path)
                        entry = find_version_entry(cfg, base_dir, version_ref)
                        folder_id = entry["id"] if entry else version_ref
                        vfile = (_versions_dir(cfg, base_dir) / folder_id / f"{artifact}.json").resolve()
                        if not vfile.exists():
                            return self._send_json({"error": f"Artifact not found: {version_ref}/{artifact}"}, 404)
                        body = vfile.read_bytes()
                        self.send_response(200)
                        self.send_header("Content-Type", "application/json; charset=utf-8")
                        self.send_header("Content-Length", str(len(body)))
                        self._send_cors()
                        self.end_headers()
                        self.wfile.write(body)
                        return

                if path == "/api/source":
                    cfg = load_config(config_path)
                    rel = qs.get("file", [""])[0].strip()
                    if not rel:
                        return self._send_json({"error": "Query parameter 'file' is required"}, 400)
                    target_root = Path(cfg["target_path"]).expanduser().resolve()
                    abs_file = (target_root / rel).resolve()
                    try:
                        abs_file.relative_to(target_root)
                    except ValueError:
                        return self._send_json({"error": "Forbidden path outside target_path"}, 403)
                    if not abs_file.exists() or not abs_file.is_file():
                        return self._send_json({"error": f"File not found: {rel}"}, 404)
                    all_lines = abs_file.read_text(encoding="utf-8", errors="replace").splitlines()
                    start_line = max(1, int(qs.get("line", ["1"])[0] or "1"))
                    raw_end = qs.get("end_line", [None])[0]
                    end_line = min(len(all_lines), int(raw_end) if raw_end else min(len(all_lines), start_line + 120))
                    # Cap snippet size to keep popups snappy
                    if end_line - start_line > 200:
                        end_line = start_line + 200
                    snippet = "\n".join(all_lines[start_line - 1 : end_line])
                    return self._send_json({
                        "file": rel,
                        "start_line": start_line,
                        "end_line": end_line,
                        "total_lines": len(all_lines),
                        "truncated": raw_end is not None and int(raw_end) > end_line,
                        "code": snippet,
                    })

                if path == "/api/validate":
                    cfg = load_config(config_path)
                    profile = qs.get("profile", [None])[0]
                    target_file = qs.get("file", [None])[0]
                    files, _, _ = scan_repository(cfg, base_dir, profile_name=profile)
                    return self._send_json(build_validation_report(files, target_file=target_file))

                # Static SPA fallback
                if dist_dir.exists():
                    target = dist_dir / path.lstrip("/")
                    if path == "/" or not target.exists() or target.is_dir():
                        index_file = dist_dir / "index.html"
                        if index_file.exists():
                            body = index_file.read_bytes()
                            self.send_response(200)
                            self.send_header("Content-Type", "text/html; charset=utf-8")
                            self.send_header("Content-Length", str(len(body)))
                            self.end_headers()
                            self.wfile.write(body)
                            return
                    return super().do_GET()

                return self._send_json(
                    {"status": "ok", "message": "CaliprX API running. Build web/dist or run Vite dev server."},
                    200,
                )
            except Exception as exc:
                return self._send_json({"error": str(exc)}, 500)

        def do_POST(self) -> None:  # noqa: N802
            parsed = urlparse(self.path)
            try:
                body = self._read_json_body()
                if parsed.path == "/api/check-path":
                    raw_path = str(body.get("path", "")).strip()
                    if not raw_path:
                        return self._send_json({"exists": False, "error": "Enter an absolute directory path."})
                    p = Path(raw_path).expanduser().resolve()
                    if not p.exists() or not p.is_dir():
                        return self._send_json({"exists": False, "error": f"Directory not found: {p}"})
                    top_dirs = sorted(
                        d.name for d in p.iterdir()
                        if d.is_dir() and not d.name.startswith(".") and d.name not in {"__pycache__", "node_modules", "venv", "dist", "build"}
                    )[:30]
                    top_files = sorted(
                        f.name for f in p.iterdir()
                        if f.is_file() and f.name.endswith(".py")
                    )[:30]
                    py_count = 0
                    decorator_counts: dict[str, int] = {}
                    import re as _re
                    dec_re = _re.compile(r"^\s*@([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*)", _re.MULTILINE)
                    for sub in p.rglob("*.py"):
                        parts = sub.parts
                        if any(skip in parts for skip in ("__pycache__", ".venv", "venv", "node_modules", ".git", "dist", "build")):
                            continue
                        py_count += 1
                        if py_count <= 250:
                            try:
                                text = sub.read_text(encoding="utf-8", errors="ignore")
                                for m in dec_re.finditer(text):
                                    dname = m.group(1)
                                    # Skip universal stdlib noise decorators so entrypoints stand out
                                    if dname in {"property", "staticmethod", "classmethod", "dataclass", "dataclasses.dataclass", "override", "overload", "typing.overload", "abstractmethod", "abc.abstractmethod", "lru_cache", "functools.lru_cache", "field_validator", "model_validator", "validator", "root_validator", "asynccontextmanager", "contextmanager", "cached_property"}:
                                        continue
                                    decorator_counts[dname] = decorator_counts.get(dname, 0) + 1
                            except OSError:
                                pass
                        if py_count >= 5000:
                            break
                    detected_decorators = [
                        {"name": k, "count": v}
                        for k, v in sorted(decorator_counts.items(), key=lambda kv: (-kv[1], kv[0]))[:25]
                    ]
                    return self._send_json({
                        "exists": True,
                        "resolved_path": str(p),
                        "suggested_name": p.name,
                        "top_dirs": top_dirs,
                        "top_files": top_files,
                        "detected_decorators": detected_decorators,
                        "py_files": py_count,
                        "has_dotenv": (p / ".env").exists(),
                    })

                if parsed.path == "/api/preview-scan":
                    cfg = load_config(config_path)
                    _, preview = _collect_paths(cfg, base_dir, profile_name=body.get("profile"))
                    return self._send_json(preview)

                if parsed.path == "/api/sync":
                    manifest, validation = run_sync(
                        config_path,
                        profile_name=body.get("profile"),
                        version_name=body.get("name"),
                    )
                    cfg = load_config(config_path)
                    return self._send_json({
                        "manifest": manifest,
                        "validation_summary": validation["summary"],
                        "llm_status": check_llm_status(cfg, base_dir),
                        "index": load_version_index(cfg, base_dir),
                    })

                if parsed.path == "/api/export":
                    import shutil
                    cfg = load_config(config_path)
                    target_out = (base_dir / "caliprx-site").resolve()
                    if target_out.exists():
                        shutil.rmtree(target_out)
                    if dist_dir.exists() and (dist_dir / "index.html").exists():
                        shutil.copytree(dist_dir, target_out)
                        (target_out / "vercel.json").write_text(
                            json.dumps(
                                {"rewrites": [{"source": "/((?!api/|static-data/|assets/|favicon.ico|favicon.png).*)", "destination": "/index.html"}]},
                                indent=2,
                            ),
                            encoding="utf-8",
                        )
                    else:
                        target_out.mkdir(parents=True, exist_ok=True)
                    versions = body.get("versions")
                    res = export_static_bundle(
                        config_path,
                        target_out / "static-data",
                        version_refs=versions if isinstance(versions, list) else None,
                    )
                    return self._send_json({
                        "out_dir": str(target_out),
                        "count": res["count"],
                        "latest_uuid": res["latest_uuid"],
                    })

                if parsed.path.startswith("/api/versions/") and parsed.path.endswith("/generate-guide"):
                    parts = parsed.path.strip("/").split("/")
                    if len(parts) == 4:
                        version_ref = parts[2]
                        guide = generate_guide(config_path, version_ref=version_ref)
                        return self._send_json(guide)

                return self._send_json({"error": "Not found"}, 404)
            except Exception as exc:
                return self._send_json({"error": str(exc)}, 500)

        def do_PUT(self) -> None:  # noqa: N802
            parsed = urlparse(self.path)
            try:
                body = self._read_json_body()
                if parsed.path == "/api/config":
                    new_cfg = body.get("config")
                    if not isinstance(new_cfg, dict) or not new_cfg.get("target_path"):
                        return self._send_json({"error": "Valid config object with target_path is required"}, 400)
                    config_path.write_text(json.dumps(new_cfg, indent=2) + "\n", encoding="utf-8")
                    if isinstance(body.get("ignore_text"), str):
                        ignore_path = Path(new_cfg.get("ignore_file", ".docignore"))
                        if not ignore_path.is_absolute():
                            ignore_path = (base_dir / ignore_path).resolve()
                        ignore_path.write_text(body["ignore_text"], encoding="utf-8")
                    loaded = load_config(config_path)
                    return self._send_json({
                        "ok": True,
                        "config": loaded,
                        "llm_status": check_llm_status(loaded, base_dir),
                    })

                if parsed.path == "/api/ignore":
                    text = str(body.get("text", ""))
                    cfg = load_config(config_path)
                    ignore_path = Path(cfg["ignore_file"])
                    if not ignore_path.is_absolute():
                        ignore_path = (base_dir / ignore_path).resolve()
                    ignore_path.write_text(text, encoding="utf-8")
                    matcher = IgnoreMatcher.from_file(ignore_path)
                    return self._send_json({"ok": True, "rules": matcher.raw_rules(), "errors": matcher.errors})

                return self._send_json({"error": "Not found"}, 404)
            except Exception as exc:
                return self._send_json({"error": str(exc)}, 500)

        def do_PATCH(self) -> None:  # noqa: N802
            parsed = urlparse(self.path)
            try:
                if parsed.path.startswith("/api/versions/"):
                    parts = parsed.path.strip("/").split("/")
                    if len(parts) == 3:
                        version_id = parts[2]
                        body = self._read_json_body()
                        new_name = str(body.get("name", "")).strip()
                        if not new_name:
                            return self._send_json({"error": "Field 'name' is required"}, 400)
                        cfg = load_config(config_path)
                        updated = rename_version_by_any(cfg, base_dir, version_id, new_name)
                        return self._send_json(updated)
                return self._send_json({"error": "Not found"}, 404)
            except KeyError as exc:
                return self._send_json({"error": str(exc)}, 404)
            except Exception as exc:
                return self._send_json({"error": str(exc)}, 500)

    return CaliprXHandler


def main() -> int:
    parser = argparse.ArgumentParser(description="Run CaliprX local Sync & UI server.")
    parser.add_argument("--config", "-c", default="config.json", help="Path to config.json")
    parser.add_argument("--port", type=int, default=8765, help="Port to bind (default: 8765)")
    parser.add_argument("--host", default="127.0.0.1", help="Host to bind (default: 127.0.0.1)")
    args = parser.parse_args()

    cfg_path = Path(args.config).resolve()
    repo_dist = (Path(__file__).resolve().parent.parent / "web" / "dist").resolve()
    cfg_dist = (cfg_path.parent / "web" / "dist").resolve()
    dist_dir = repo_dist if repo_dist.exists() else cfg_dist
    handler = _make_handler(cfg_path, dist_dir)
    server = ThreadingHTTPServer((args.host, args.port), handler)
    print(f"CaliprX server listening on http://{args.host}:{args.port} (config: {cfg_path})")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
