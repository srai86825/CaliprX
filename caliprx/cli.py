"""Unified CLI entry point for CaliprX (`uvx caliprx` / `caliprx`).

Commands:
    caliprx                 Start the local UI + Setup Wizard (defaults to ./.caliprx/config.json)
    caliprx serve           Same as above (explicit)
    caliprx sync            Scan repository, create versioned UUID snapshot, run validator
    caliprx validate        Audit docstrings & @meta annotations
    caliprx guide           Generate structured LLM Architecture Handbook
    caliprx prompts         Inspect, print, or write bundled ANNOTATE_PROMPT.md & AGENT_RULES.md
    caliprx export          Export deployable static site (prebuilt UI + static-data/)
"""

from __future__ import annotations

import argparse
from http.server import ThreadingHTTPServer
import json
import os
from pathlib import Path
import shutil
import socket
import sys
import webbrowser

from caliprx import __version__
from scanner.export_static import export_static_bundle
from scanner.guide_generator import generate_guide
from scanner.server import _make_handler
from scanner.sync import _collect_paths, load_config, run_sync, scan_repository
from scanner.validator import build_validation_report, format_validation_summary


TEMPLATE_FILES = {
    "annotate": "ANNOTATE_PROMPT.md",
    "rules": "AGENT_RULES.md",
    "config": "config.example.json",
    "docignore": ".docignore.example",
}


def _find_template(filename: str) -> Path:
    pkg_tpl = Path(__file__).resolve().parent / "templates" / filename
    if pkg_tpl.exists():
        return pkg_tpl
    repo_tpl = Path(__file__).resolve().parent.parent / filename
    if repo_tpl.exists():
        return repo_tpl
    return pkg_tpl


def _find_ui_dist() -> Path:
    """Locate prebuilt web UI: bundled wheel `caliprx/web_dist` first, then repo `web/dist`."""
    pkg_dist = Path(__file__).resolve().parent / "web_dist"
    if (pkg_dist / "index.html").exists():
        return pkg_dist
    repo_dist = Path(__file__).resolve().parent.parent / "web" / "dist"
    if (repo_dist / "index.html").exists():
        return repo_dist
    return pkg_dist


def _resolve_config_path(raw_config: str | None, raw_dir: str | None) -> Path:
    if raw_config:
        return Path(raw_config).expanduser().resolve()
    base = Path(raw_dir).expanduser().resolve() if raw_dir else (Path.cwd() / ".caliprx")
    # If user runs inside a clone with config.json in cwd, respect it automatically
    cwd_cfg = Path.cwd() / "config.json"
    if not raw_dir and cwd_cfg.exists() and not (base / "config.json").exists():
        return cwd_cfg.resolve()
    base.mkdir(parents=True, exist_ok=True)
    return (base / "config.json").resolve()


def _find_free_port(host: str, start_port: int, max_tries: int = 25) -> int:
    for p in range(start_port, start_port + max_tries):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind((host, p))
                return p
            except OSError:
                continue
    raise RuntimeError(f"No free port found between {start_port} and {start_port + max_tries - 1}.")


def _cmd_serve(args: argparse.Namespace) -> int:
    cfg_path = _resolve_config_path(args.config, args.dir)
    dist_dir = _find_ui_dist()
    if not (dist_dir / "index.html").exists():
        print(
            "Warning: prebuilt UI not found. Build it with `cd web && npm install && npm run build` "
            "or install from PyPI/Release wheel.",
            file=sys.stderr,
        )
    port = args.port
    explicit_port = port is not None
    desired_port = port if explicit_port else 8765
    try:
        server = ThreadingHTTPServer((args.host, desired_port), _make_handler(cfg_path, dist_dir))
        bound_port = desired_port
    except OSError as exc:
        if explicit_port:
            print(f"Error: port {desired_port} is already in use ({exc}). Try another port with --port {desired_port + 1}.", file=sys.stderr)
            return 1
        bound_port = _find_free_port(args.host, desired_port + 1)
        print(f"Port {desired_port} is busy — automatically using free port {bound_port}.")
        server = ThreadingHTTPServer((args.host, bound_port), _make_handler(cfg_path, dist_dir))

    handler_url = f"http://{args.host}:{bound_port}"
    print(f"CaliprX v{__version__} listening on {handler_url}")
    print(f"Config workspace: {cfg_path}")
    if not cfg_path.exists():
        print(f"First run detected — opening Setup Wizard for {os.getcwd()}...")
    if not args.no_open:
        try:
            webbrowser.open(handler_url)
        except Exception:
            pass
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down.")
    return 0


def _cmd_sync(args: argparse.Namespace) -> int:
    cfg_path = _resolve_config_path(args.config, args.dir)
    if not cfg_path.exists():
        print(f"Config not found at {cfg_path}. Run `caliprx` first to complete the Setup Wizard.", file=sys.stderr)
        return 1
    cfg = load_config(cfg_path)
    if args.preview:
        _, preview = _collect_paths(cfg, cfg_path.parent, profile_name=args.profile)
        print(f"Profile: {preview['profile']} ({preview['profile_label']})")
        print(f"Included files: {preview['included_count']}")
        print(f"Ignored dirs: {len(preview['ignored_dirs'])}")
        print(f"Skipped files (outside profile): {preview['ignored_by_profile_count']}")
        return 0
    manifest, validation = run_sync(cfg_path, profile_name=args.profile, version_name=args.name)
    print(f"Saved snapshot: {manifest['uuid']} ('{manifest['name']}')")
    print(
        f"Stats: {manifest['stats']['files']} files, {manifest['stats']['symbols']} symbols, "
        f"{manifest['stats']['edges']} edges, {manifest['stats']['entrypoints']} entrypoints"
    )
    print()
    print(format_validation_summary(validation))
    return 0


def _cmd_validate(args: argparse.Namespace) -> int:
    cfg_path = _resolve_config_path(args.config, args.dir)
    if not cfg_path.exists():
        print(f"Config not found at {cfg_path}. Run `caliprx` first to complete the Setup Wizard.", file=sys.stderr)
        return 1
    cfg = load_config(cfg_path)
    files, _, _ = scan_repository(cfg, cfg_path.parent, profile_name=args.profile)
    report = build_validation_report(files, target_file=args.file)
    if args.json:
        print(json.dumps(report, indent=2))
    else:
        print(format_validation_summary(report))
    if args.strict:
        s = report["summary"]
        if s["malformed_count"] > 0 or s["symbols_missing_both"] > 0 or s["files_missing_both"] > 0:
            return 1
    return 0


def _cmd_guide(args: argparse.Namespace) -> int:
    cfg_path = _resolve_config_path(args.config, args.dir)
    if not cfg_path.exists():
        print(f"Config not found at {cfg_path}. Run `caliprx` first to complete the Setup Wizard.", file=sys.stderr)
        return 1
    guide = generate_guide(cfg_path, version_ref=args.version)
    print(f"Generated guide: {guide['title']} (model: {guide['model']})")
    print(
        f"  Subsystems: {len(guide.get('subsystems', []))} | "
        f"Flow steps: {len(guide.get('data_flow_walkthrough', []))} | "
        f"Entrypoints: {len(guide.get('entry_points_guide', []))}"
    )
    return 0


def _cmd_prompts(args: argparse.Namespace) -> int:
    if args.print_name:
        filename = TEMPLATE_FILES[args.print_name]
        p = _find_template(filename)
        if not p.exists():
            print(f"Error: bundled template not found: {filename}", file=sys.stderr)
            return 1
        print(p.read_text(encoding="utf-8"), end="")
        return 0

    if args.write:
        out_dir = Path(args.out).expanduser().resolve()
        out_dir.mkdir(parents=True, exist_ok=True)
        keys = list(TEMPLATE_FILES.keys()) if args.all else ["annotate", "rules"]
        written = []
        for k in keys:
            filename = TEMPLATE_FILES[k]
            src = _find_template(filename)
            if not src.exists():
                print(f"Warning: template not found: {filename}", file=sys.stderr)
                continue
            dst = out_dir / filename
            shutil.copy2(src, dst)
            written.append(str(dst))
        print(f"Wrote {len(written)} file(s) to {out_dir}:")
        for w in written:
            print(f"  - {w}")
        return 0

    print("Bundled CaliprX prompt & template files:")
    for key, filename in TEMPLATE_FILES.items():
        status = "available" if _find_template(filename).exists() else "missing"
        print(f"  {key:<10} {filename:<22} ({status})")
    print()
    print("Usage:")
    print("  uvx caliprx prompts --write              # writes ANNOTATE_PROMPT.md & AGENT_RULES.md to ./.caliprx/")
    print("  uvx caliprx prompts --write --all        # also writes config.example.json & .docignore.example")
    print("  uvx caliprx prompts --print annotate     # prints ANNOTATE_PROMPT.md to stdout")
    print("  uvx caliprx prompts --print rules        # prints AGENT_RULES.md to stdout")
    return 0


def _cmd_export(args: argparse.Namespace) -> int:
    cfg_path = _resolve_config_path(args.config, args.dir)
    if not cfg_path.exists():
        print(f"Config not found at {cfg_path}. Run `caliprx` first to complete the Setup Wizard.", file=sys.stderr)
        return 1
    out_dir = Path(args.out).expanduser().resolve()
    if args.data_only:
        res = export_static_bundle(cfg_path, out_dir, version_refs=args.version)
        print(f"Exported static data ({res['count']} snapshot(s)) to {res['out_dir']}")
        return 0

    # Full ready-to-deploy static site: copy bundled web UI + exported static-data/
    dist_dir = _find_ui_dist()
    if not (dist_dir / "index.html").exists():
        print("Error: prebuilt web UI not found to bundle into export.", file=sys.stderr)
        return 1
    if out_dir.exists():
        shutil.rmtree(out_dir)
    shutil.copytree(dist_dir, out_dir)
    # Include vercel.json SPA rewrites if present
    vercel_src = Path(__file__).resolve().parent.parent / "web" / "vercel.json"
    if vercel_src.exists():
        shutil.copy2(vercel_src, out_dir / "vercel.json")
    else:
        (out_dir / "vercel.json").write_text(
            json.dumps(
                {"rewrites": [{"source": "/((?!api/|static-data/|assets/|favicon.ico|favicon.png).*)", "destination": "/index.html"}]},
                indent=2,
            ),
            encoding="utf-8",
        )
    res = export_static_bundle(cfg_path, out_dir / "static-data", version_refs=args.version)
    print(f"Exported deployable site ({res['count']} snapshot(s)) to {out_dir}")
    print("SECURITY NOTE: Deployments to Vercel/Netlify/Pages are PUBLIC by default.")
    print("Put your deployed site behind authentication (e.g. Cloudflare Zero Trust or Vercel Password Protection).")
    return 0


def build_parser() -> argparse.ArgumentParser:
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("--config", "-c", default=None, help="Path to config.json (default: ./.caliprx/config.json)")
    common.add_argument("--dir", "-d", default=None, help="Workspace folder for config/data (default: ./.caliprx)")

    parser = argparse.ArgumentParser(
        prog="caliprx",
        description="CaliprX — N-ary call-tree explorer, file/folder doc map, @meta tracker & LLM guide.",
        parents=[common],
    )
    parser.add_argument("--version", "-V", action="version", version=f"caliprx {__version__}")

    sub = parser.add_subparsers(dest="command")

    p_serve = sub.add_parser("serve", parents=[common], help="Start local web UI and Setup Wizard")
    p_serve.add_argument("--host", default="127.0.0.1", help="Host to bind (default: 127.0.0.1)")
    p_serve.add_argument("--port", type=int, default=None, help="Port to bind (default: 8765, auto-increments if busy)")
    p_serve.add_argument("--no-open", action="store_true", help="Do not auto-open browser")
    p_serve.set_defaults(func=_cmd_serve)

    p_sync = sub.add_parser("sync", parents=[common], help="Scan repo and save a versioned UUID snapshot")
    p_sync.add_argument("--profile", "-p", default=None, help="Scan profile name")
    p_sync.add_argument("--name", "-n", default=None, help="Human label for this snapshot")
    p_sync.add_argument("--preview", action="store_true", help="Preview included & skipped files only")
    p_sync.set_defaults(func=_cmd_sync)

    p_val = sub.add_parser("validate", parents=[common], help="Audit docstrings & @meta coverage")
    p_val.add_argument("--profile", "-p", default=None, help="Scan profile name")
    p_val.add_argument("--file", "-f", default=None, help="Validate a single relative POSIX file path")
    p_val.add_argument("--json", action="store_true", help="Output raw JSON report")
    p_val.add_argument("--strict", action="store_true", help="Exit non-zero on missing/malformed docs")
    p_val.set_defaults(func=_cmd_validate)

    p_guide = sub.add_parser("guide", parents=[common], help="Generate LLM Architecture Handbook for a snapshot")
    p_guide.add_argument("--version", "-v", default=None, help="Snapshot UUID or ID (defaults to latest)")
    p_guide.set_defaults(func=_cmd_guide)

    p_prompts = sub.add_parser("prompts", parents=[common], help="Print or write bundled ANNOTATE_PROMPT.md & AGENT_RULES.md")
    p_prompts.add_argument("--print", dest="print_name", choices=list(TEMPLATE_FILES.keys()), default=None, help="Print a template to stdout")
    p_prompts.add_argument("--write", action="store_true", help="Write prompt/template files to --out directory")
    p_prompts.add_argument("--all", action="store_true", help="With --write, also write config.example.json and .docignore.example")
    p_prompts.add_argument("--out", "-o", default=".caliprx", help="Output directory for --write (default: ./.caliprx)")
    p_prompts.set_defaults(func=_cmd_prompts)

    p_exp = sub.add_parser("export", parents=[common], help="Export ready-to-deploy static site (UI + snapshot data)")
    p_exp.add_argument("--out", "-o", default="caliprx-site", help="Output directory (default: ./caliprx-site)")
    p_exp.add_argument("--version", "-v", action="append", help="Specific snapshot UUID/ID (repeatable)")
    p_exp.add_argument("--data-only", action="store_true", help="Export only static-data JSONs without copying UI")
    p_exp.set_defaults(func=_cmd_export)

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    raw_argv = list(sys.argv[1:] if argv is None else argv)

    # Allow bare `caliprx` (with optional --config/--dir) to default to `serve`
    known_cmds = {"serve", "sync", "validate", "guide", "prompts", "export", "-h", "--help", "-V", "--version"}
    if not raw_argv or raw_argv[0] not in known_cmds:
        raw_argv = ["serve", *raw_argv]

    args = parser.parse_args(raw_argv)
    if not hasattr(args, "func"):
        args.func = _cmd_serve
        args.host = "127.0.0.1"
        args.port = 8765
        args.no_open = False
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
