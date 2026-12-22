"""Export callmark snapshots into a self-contained static data bundle for Vercel / Netlify / GitHub Pages.

Copies non-secret metadata + snapshot JSONs into `<out_dir>` (default: `web/public/static-data/`)
so the React UI can run completely serverlessly with zero Python backend required.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import shutil
import sys

if __package__ in {None, ""}:
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from scanner.sync import _versions_dir, load_config, load_version_index

STATIC_ARTIFACTS = ("manifest.json", "file_tree.json", "graph.json", "entrypoints.json", "validation.json", "guide.json")


def export_static_bundle(
    config_path: Path,
    out_dir: Path,
    version_refs: list[str] | None = None,
) -> dict[str, object]:
    cfg = load_config(config_path)
    base_dir = config_path.parent
    vdir = _versions_dir(cfg, base_dir)
    index = load_version_index(cfg, base_dir)

    if out_dir.exists():
        shutil.rmtree(out_dir)
    (out_dir / "versions").mkdir(parents=True, exist_ok=True)

    selected = index.get("versions", [])
    if version_refs:
        ref_set = set(version_refs)
        selected = [v for v in selected if v.get("uuid") in ref_set or v.get("id") in ref_set]

    exported_versions = []
    for entry in selected:
        src = vdir / entry["id"]
        if not src.exists():
            continue
        dst = out_dir / "versions" / (entry.get("uuid") or entry["id"])
        dst.mkdir(parents=True, exist_ok=True)
        for name in STATIC_ARTIFACTS:
            f = src / name
            if f.exists():
                shutil.copy2(f, dst / name)
        exported_versions.append({**entry, "has_guide": (src / "guide.json").exists()})

    latest_uuid = exported_versions[0].get("uuid") if exported_versions else None
    for v in exported_versions:
        if v.get("id") == index.get("latest_id") or v.get("uuid") == index.get("latest_uuid"):
            latest_uuid = v.get("uuid") or v.get("id")
            break

    # Safe public config (NO absolute local paths, NO secrets, NO env_file)
    public_config = {
        "name": cfg.get("name", "project"),
        "language": cfg["language"],
        "target_path": f"<static-bundle:{cfg.get('name', 'project')}>",
        "default_profile": cfg["default_profile"],
        "profiles": cfg["profiles"],
        "layer_rules": cfg.get("layer_rules", []),
        "folder_descriptions": cfg.get("folder_descriptions", {}),
        "entry_point_decorators": cfg.get("entry_point_decorators", []),
        "defaults": cfg.get("defaults", {}),
        "llm": {
            "provider": (cfg.get("llm") or {}).get("provider", ""),
            "model": (cfg.get("llm") or {}).get("model", ""),
        } if cfg.get("llm") else {},
        "llm_status": {
            "configured": False,
            "provider": (cfg.get("llm") or {}).get("provider") or None,
            "model": (cfg.get("llm") or {}).get("model") or None,
            "api_key_env": (cfg.get("llm") or {}).get("api_key_env") or "OPENAI_API_KEY",
            "message": "Static deployment: configure AI env vars on your host (e.g. Vercel) to regenerate guides dynamically.",
        },
        "ignore_file": ".docignore",
        "ignore_rules": [],
        "static_mode": True,
        "needs_setup": False,
    }

    (out_dir / "config.json").write_text(json.dumps(public_config, indent=2), encoding="utf-8")
    (out_dir / "versions" / "index.json").write_text(
        json.dumps(
            {
                "latest_id": latest_uuid,
                "latest_uuid": latest_uuid,
                "versions": exported_versions,
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    return {"out_dir": str(out_dir), "count": len(exported_versions), "latest_uuid": latest_uuid}


def main() -> int:
    parser = argparse.ArgumentParser(description="Export callmark snapshots as a static bundle for Vercel/Netlify/Pages.")
    parser.add_argument("--config", "-c", default="config.json", help="Path to config.json")
    parser.add_argument("--out", "-o", default="web/public/static-data", help="Output directory")
    parser.add_argument("--version", "-v", action="append", help="Specific snapshot UUID/ID to export (repeatable)")
    args = parser.parse_args()

    cfg_path = Path(args.config).resolve()
    out_dir = Path(args.out)
    if not out_dir.is_absolute():
        out_dir = (cfg_path.parent / out_dir).resolve()
    res = export_static_bundle(cfg_path, out_dir, version_refs=args.version)
    print(f"Exported {res['count']} snapshot(s) to {res['out_dir']} (latest: {res['latest_uuid']})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
