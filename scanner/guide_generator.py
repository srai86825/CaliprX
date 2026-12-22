"""Structured LLM architecture guide generator for callmark.

Reads a snapshot's manifest, file_tree, graph, and entrypoints, sends a compact
structural digest to any configured LLM (Gemini native or OpenAI-compatible such
as OpenAI / Azure OpenAI v1 / DeepSeek / Ollama / OpenRouter), validates every
emitted file path and symbol_id against the real graph, and writes:
    data/versions/<scan_id>/guide.json

Zero third-party dependencies — uses stdlib urllib.request only.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import sys
from typing import Any
import urllib.error
import urllib.request

if __package__ in {None, ""}:
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from scanner.sync import _versions_dir, find_version_entry, load_config


def _load_dotenv_file(path: Path) -> None:
    if not path.exists():
        return
    for raw in path.read_text(encoding="utf-8", errors="replace").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        key = key.strip()
        val = val.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = val


def check_llm_status(config: dict[str, Any], base_dir: Path) -> dict[str, Any]:
    """Check whether LLM credentials are available WITHOUT exposing any secret value."""
    llm_cfg = config.get("llm") or {}
    _load_dotenv_file(base_dir / ".env")
    if llm_cfg.get("env_file"):
        ep = Path(llm_cfg["env_file"])
        if not ep.is_absolute():
            ep = (base_dir / ep).resolve()
        _load_dotenv_file(ep)

    provider = str(llm_cfg.get("provider") or os.getenv("CALLMARK_LLM_PROVIDER") or "").lower().strip()
    api_key_env = str(llm_cfg.get("api_key_env") or "")
    base_url_env = str(llm_cfg.get("base_url_env") or "")
    model = str(llm_cfg.get("model") or os.getenv("CALLMARK_LLM_MODEL") or "")

    if not provider:
        if os.getenv("AZURE_OPENAI_API_KEY") and os.getenv("AZURE_OPENAI_ENDPOINT"):
            provider = "azure_openai"
        elif os.getenv("GOOGLE_API_KEY") or os.getenv("GEMINI_API_KEY"):
            provider = "gemini"
        elif os.getenv("OPENAI_API_KEY"):
            provider = "openai"
        elif os.getenv("DEEPSEEK_API_KEY"):
            provider = "deepseek"

    if not provider:
        return {
            "configured": False,
            "provider": None,
            "model": model or None,
            "api_key_env": api_key_env or "OPENAI_API_KEY",
            "message": "No AI credentials configured. Set an LLM provider in Config and add its API key to .env to generate Architecture Guides.",
        }

    if provider in {"azure_openai", "azure"}:
        k_env = api_key_env or "AZURE_OPENAI_API_KEY"
        u_env = base_url_env or "AZURE_OPENAI_ENDPOINT"
        has_key = bool(os.getenv(k_env))
        has_url = bool(llm_cfg.get("base_url") or os.getenv(u_env))
        ok = has_key and has_url
        missing = [n for n, present in ((k_env, has_key), (u_env, has_url)) if not present]
        return {
            "configured": ok,
            "provider": provider,
            "model": model or os.getenv("AZURE_FOUNDRY_BIG_MODEL") or "DeepSeek-V4-Flash",
            "api_key_env": k_env,
            "message": "Ready" if ok else f"Missing env variable(s): {', '.join(missing)}. Add them to .env to enable AI Guide generation.",
        }
    if provider == "gemini":
        k_env = api_key_env or ("GOOGLE_API_KEY" if os.getenv("GOOGLE_API_KEY") else "GEMINI_API_KEY")
        ok = bool(os.getenv(k_env) or os.getenv("GOOGLE_API_KEY") or os.getenv("GEMINI_API_KEY"))
        return {
            "configured": ok,
            "provider": provider,
            "model": model or os.getenv("GEMINI_BIG_MODEL") or "gemini-2.5-flash",
            "api_key_env": k_env,
            "message": "Ready" if ok else f"Missing env variable '{k_env}'. Add it to .env to enable AI Guide generation.",
        }
    if provider == "deepseek":
        k_env = api_key_env or "DEEPSEEK_API_KEY"
        ok = bool(os.getenv(k_env))
        return {
            "configured": ok,
            "provider": provider,
            "model": model or os.getenv("DEEPSEEK_BIG_MODEL") or "deepseek-chat",
            "api_key_env": k_env,
            "message": "Ready" if ok else f"Missing env variable '{k_env}'. Add it to .env to enable AI Guide generation.",
        }
    k_env = api_key_env or "OPENAI_API_KEY"
    ok = bool(os.getenv(k_env))
    return {
        "configured": ok,
        "provider": provider,
        "model": model or "gpt-4o-mini",
        "api_key_env": k_env,
        "message": "Ready" if ok else f"Missing env variable '{k_env}'. Add it to .env to enable AI Guide generation.",
    }


def _build_digest(
    manifest: dict[str, Any],
    graph: dict[str, Any],
    entrypoints: list[dict[str, Any]],
) -> str:
    """Build a crisp, token-efficient structural digest of the snapshot for the LLM."""
    files: dict[str, Any] = graph.get("files", {})
    symbols: dict[str, Any] = graph.get("symbols", {})
    edges: list[dict[str, Any]] = graph.get("edges", [])

    # Outgoing adjacency for top-level orchestration visibility
    out_map: dict[str, list[str]] = {}
    in_count: dict[str, int] = {}
    for e in edges:
        src = e["from"]
        dst = e["to"]
        if dst.startswith("ext::"):
            continue
        out_map.setdefault(src, [])
        if dst not in out_map[src]:
            out_map[src].append(dst)
        in_count[dst] = in_count.get(dst, 0) + 1

    lines: list[str] = [
        f"REPO: {manifest.get('repo_name')} | LANGUAGE: {manifest.get('language')} | PROFILE: {manifest.get('profile')}",
        f"STATS: {manifest['stats']['files']} files, {manifest['stats']['symbols']} symbols, {manifest['stats']['edges']} edges, {manifest['stats']['entrypoints']} entrypoints",
        "",
        "=== ENTRY POINTS ===",
    ]
    for ep in entrypoints[:40]:
        sid = ep["id"]
        sym = symbols.get(sid, {})
        doc = (sym.get("docstring") or "").splitlines()[0][:140] if sym.get("docstring") else ""
        callees = out_map.get(sid, [])[:8]
        lines.append(f"- {ep['label']} | id={sid} | doc={doc}")
        if callees:
            lines.append(f"    calls: {', '.join(callees)}")

    lines.append("")
    lines.append("=== FILES & KEY SYMBOLS ===")
    # Sort files so entrypoints, api, backend, and larger/annotated files come first
    sorted_files = sorted(
        files.values(),
        key=lambda f: (
            0 if f.get("has_meta") else 1,
            -len(f.get("symbols", [])),
            f["path"],
        ),
    )
    # Cap at 90 files to stay comfortably within context budgets on huge full-repo scans
    for f in sorted_files[:90]:
        fdoc = (f.get("docstring") or "").replace("\n", " ")[:180]
        layer = f.get("meta", {}).get("layer", {}).get("value", "unassigned")
        lines.append(f"\nFILE: {f['path']} [layer={layer}, lines={f['lines']}]")
        if fdoc:
            lines.append(f"  summary: {fdoc}")
        # Select highest-signal symbols per file (entrypoints, explicit meta, high priority, high fan-in/out)
        sym_objs = [symbols[sid] for sid in f.get("symbols", []) if sid in symbols]
        sym_objs.sort(
            key=lambda s: (
                0 if s.get("is_entrypoint") else 1,
                0 if s.get("has_meta") else 1,
                -len(out_map.get(s["id"], [])) - in_count.get(s["id"], 0),
                s.get("line", 0),
            )
        )
        for s in sym_objs[:12]:
            p = s.get("meta", {}).get("priority", {}).get("value", "normal")
            r = s.get("meta", {}).get("role", {}).get("value", "helper")
            sdoc = (s.get("docstring") or "").splitlines()[0][:110] if s.get("docstring") else ""
            callees = [c for c in out_map.get(s["id"], [])[:5]]
            callee_str = f" -> calls[{', '.join(c.split('::')[-1] for c in callees)}]" if callees else ""
            lines.append(f"  * {s['id']} [{p}/{r}]{callee_str} :: {sdoc}")

    return "\n".join(lines)


GUIDE_JSON_SCHEMA: dict[str, Any] = {
    "type": "object",
    "required": [
        "title",
        "tldr",
        "architecture_overview",
        "data_flow_walkthrough",
        "subsystems",
        "entry_points_guide",
        "gotchas_and_conventions",
        "reading_order",
    ],
    "properties": {
        "title": {"type": "string"},
        "tldr": {"type": "string"},
        "architecture_overview": {
            "type": "object",
            "required": ["summary", "mental_model_bullets"],
            "properties": {
                "summary": {"type": "string"},
                "mental_model_bullets": {"type": "array", "items": {"type": "string"}},
            },
        },
        "data_flow_walkthrough": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["step", "title", "summary", "refs"],
                "properties": {
                    "step": {"type": "integer"},
                    "title": {"type": "string"},
                    "summary": {"type": "string"},
                    "refs": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "required": ["label", "type", "path"],
                            "properties": {
                                "label": {"type": "string"},
                                "type": {"type": "string", "enum": ["file", "symbol"]},
                                "path": {"type": "string"},
                                "symbol_id": {"type": "string"},
                            },
                        },
                    },
                },
            },
        },
        "subsystems": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["name", "purpose", "key_files", "key_symbols"],
                "properties": {
                    "name": {"type": "string"},
                    "purpose": {"type": "string"},
                    "key_files": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "required": ["path", "summary"],
                            "properties": {
                                "path": {"type": "string"},
                                "role": {"type": "string"},
                                "summary": {"type": "string"},
                            },
                        },
                    },
                    "key_symbols": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "required": ["symbol_id", "label", "why"],
                            "properties": {
                                "symbol_id": {"type": "string"},
                                "label": {"type": "string"},
                                "why": {"type": "string"},
                            },
                        },
                    },
                },
            },
        },
        "entry_points_guide": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["symbol_id", "label", "summary", "downstream_highlights"],
                "properties": {
                    "symbol_id": {"type": "string"},
                    "label": {"type": "string"},
                    "summary": {"type": "string"},
                    "downstream_highlights": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "required": ["symbol_id", "label"],
                            "properties": {
                                "symbol_id": {"type": "string"},
                                "label": {"type": "string"},
                            },
                        },
                    },
                },
            },
        },
        "gotchas_and_conventions": {"type": "array", "items": {"type": "string"}},
        "reading_order": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["order", "path", "why"],
                "properties": {
                    "order": {"type": "integer"},
                    "path": {"type": "string"},
                    "why": {"type": "string"},
                },
            },
        },
    },
}

SYSTEM_PROMPT = """You are a principal software architect writing a crisp, deeply practical 3-4 page onboarding handbook for a developer reclaiming full understanding of this codebase.

STRICT RULES:
1. Return ONLY valid JSON matching the exact requested schema.
2. Every `path` MUST be an exact relative file path from the provided digest (e.g. `api/service.py`).
3. Every `symbol_id` MUST be an exact `file::qualname` ID copied verbatim from the provided digest (e.g. `api/service.py::_run_probe_background`).
4. Never invent files, endpoints, or functions that are not in the digest.
5. Write clearly, directly, and concretely — zero buzzwords, zero fluff. Focus on *how pieces connect*, *what triggers what*, and *where to look to make changes safely*.
6. Cover all major subsystems and all entry points shown in the digest.
"""


def _http_post_json(url: str, headers: dict[str, str], body: dict[str, Any], timeout: int = 120) -> dict[str, Any]:
    data = json.dumps(body).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json", **headers}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        err_body = exc.read().decode("utf-8", errors="replace")[:500]
        raise RuntimeError(f"LLM HTTP {exc.code}: {err_body}") from exc


def _call_gemini(api_key: str, model: str, digest: str) -> tuple[dict[str, Any], str]:
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
    payload = {
        "systemInstruction": {"parts": [{"text": SYSTEM_PROMPT}]},
        "contents": [
            {
                "role": "user",
                "parts": [
                    {
                        "text": (
                            "Generate a structured architecture handbook JSON for this repository snapshot.\n\n"
                            f"JSON Schema:\n{json.dumps(GUIDE_JSON_SCHEMA)}\n\n"
                            f"Codebase Digest:\n{digest}"
                        )
                    }
                ],
            }
        ],
        "generationConfig": {
            "temperature": 0.2,
            "responseMimeType": "application/json",
        },
    }
    resp = _http_post_json(url, {}, payload)
    text = resp["candidates"][0]["content"]["parts"][0]["text"]
    return json.loads(text), f"gemini:{model}"


def _call_openai_compat(api_key: str, base_url: str, model: str, digest: str, extra_headers: dict[str, str] | None = None) -> tuple[dict[str, Any], str]:
    url = base_url.rstrip("/") + "/chat/completions"
    headers = {"Authorization": f"Bearer {api_key}", **(extra_headers or {})}
    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {
            "role": "user",
            "content": (
                "Generate a structured architecture handbook JSON strictly matching this schema:\n"
                f"{json.dumps(GUIDE_JSON_SCHEMA)}\n\n"
                f"Codebase Digest:\n{digest}"
            ),
        },
    ]
    payload: dict[str, Any] = {
        "model": model,
        "messages": messages,
        "temperature": 0.2,
        "response_format": {"type": "json_object"},
    }
    resp = _http_post_json(url, headers, payload)
    text = resp["choices"][0]["message"]["content"]
    return json.loads(text), f"openai:{model}"


def _validate_and_fix_links(raw: dict[str, Any], graph: dict[str, Any]) -> dict[str, Any]:
    """Ensure every file path and symbol_id deep-link resolves cleanly in the snapshot graph."""
    files = graph.get("files", {})
    symbols = graph.get("symbols", {})

    # Fallback lookup by short qualname when unique
    by_qual: dict[str, list[str]] = {}
    for sid, sym in symbols.items():
        by_qual.setdefault(sym["qualname"], []).append(sid)

    def resolve_symbol(sid: str | None) -> str | None:
        if not sid:
            return None
        if sid in symbols:
            return sid
        if "::" in sid:
            q = sid.split("::", 1)[1]
            hits = by_qual.get(q, [])
            if len(hits) == 1:
                return hits[0]
        else:
            hits = by_qual.get(sid, [])
            if len(hits) == 1:
                return hits[0]
        return None

    def resolve_file(path: str | None) -> str | None:
        if not path:
            return None
        clean = path.strip().lstrip("./")
        return clean if clean in files else None

    for step in raw.get("data_flow_walkthrough", []):
        valid_refs = []
        for ref in step.get("refs", []):
            rtype = ref.get("type", "file")
            if rtype == "symbol":
                sid = resolve_symbol(ref.get("symbol_id"))
                if sid:
                    valid_refs.append({
                        "label": ref.get("label") or symbols[sid]["qualname"],
                        "type": "symbol",
                        "path": symbols[sid]["file_path"],
                        "symbol_id": sid,
                    })
                    continue
            fpath = resolve_file(ref.get("path"))
            if fpath:
                valid_refs.append({
                    "label": ref.get("label") or fpath,
                    "type": "file",
                    "path": fpath,
                })
        step["refs"] = valid_refs

    for sub in raw.get("subsystems", []):
        sub["key_files"] = [
            {**kf, "path": rf}
            for kf in sub.get("key_files", [])
            if (rf := resolve_file(kf.get("path")))
        ]
        fixed_syms = []
        for ks in sub.get("key_symbols", []):
            sid = resolve_symbol(ks.get("symbol_id"))
            if sid:
                fixed_syms.append({
                    "symbol_id": sid,
                    "label": ks.get("label") or symbols[sid]["qualname"],
                    "why": ks.get("why", ""),
                })
        sub["key_symbols"] = fixed_syms

    fixed_eps = []
    for ep in raw.get("entry_points_guide", []):
        sid = resolve_symbol(ep.get("symbol_id"))
        if not sid:
            continue
        hl = []
        for d in ep.get("downstream_highlights", []):
            dsid = resolve_symbol(d.get("symbol_id"))
            if dsid:
                hl.append({"symbol_id": dsid, "label": d.get("label") or symbols[dsid]["qualname"]})
        fixed_eps.append({
            "symbol_id": sid,
            "label": ep.get("label") or symbols[sid].get("entrypoint_label") or symbols[sid]["qualname"],
            "summary": ep.get("summary", ""),
            "downstream_highlights": hl,
        })
    raw["entry_points_guide"] = fixed_eps

    raw["reading_order"] = [
        {**item, "path": rf}
        for item in raw.get("reading_order", [])
        if (rf := resolve_file(item.get("path")))
    ]
    return raw


def generate_guide(
    config_path: Path,
    version_ref: str | None = None,
) -> dict[str, Any]:
    cfg = load_config(config_path)
    base_dir = config_path.parent
    llm_cfg = cfg.get("llm") or {}

    # Load .env files (local .env first, then optional configured env_file)
    _load_dotenv_file(base_dir / ".env")
    if llm_cfg.get("env_file"):
        ep = Path(llm_cfg["env_file"])
        if not ep.is_absolute():
            ep = (base_dir / ep).resolve()
        _load_dotenv_file(ep)

    # Resolve snapshot folder
    vdir = _versions_dir(cfg, base_dir)
    if version_ref:
        entry = find_version_entry(cfg, base_dir, version_ref)
        folder_id = entry["id"] if entry else version_ref
    else:
        latest_json = vdir.parent / "latest.json"
        if latest_json.exists():
            folder_id = json.loads(latest_json.read_text(encoding="utf-8")).get("latest_id")
        else:
            raise RuntimeError("No snapshots found. Run sync.py first.")

    snap_dir = vdir / str(folder_id)
    if not snap_dir.exists():
        raise RuntimeError(f"Snapshot directory not found: {snap_dir}")

    manifest = json.loads((snap_dir / "manifest.json").read_text(encoding="utf-8"))
    graph = json.loads((snap_dir / "graph.json").read_text(encoding="utf-8"))
    entrypoints = json.loads((snap_dir / "entrypoints.json").read_text(encoding="utf-8"))
    digest = _build_digest(manifest, graph, entrypoints)

    # Determine provider & credentials
    provider = str(llm_cfg.get("provider") or os.getenv("CALLMARK_LLM_PROVIDER") or "").lower().strip()
    api_key_env = str(llm_cfg.get("api_key_env") or "")
    base_url_env = str(llm_cfg.get("base_url_env") or "")
    model = str(llm_cfg.get("model") or os.getenv("CALLMARK_LLM_MODEL") or "")

    # Auto-detect if not explicitly specified
    if not provider:
        if os.getenv("AZURE_OPENAI_API_KEY") and os.getenv("AZURE_OPENAI_ENDPOINT"):
            provider = "azure_openai"
        elif os.getenv("GOOGLE_API_KEY") or os.getenv("GEMINI_API_KEY"):
            provider = "gemini"
        elif os.getenv("OPENAI_API_KEY"):
            provider = "openai"
        elif os.getenv("DEEPSEEK_API_KEY"):
            provider = "deepseek"
        else:
            raise RuntimeError(
                "No LLM API key configured. Set `llm` in config.json (or CALLMARK_LLM_PROVIDER + API key in .env)."
            )

    if provider in {"azure_openai", "azure"}:
        api_key = os.getenv(api_key_env or "AZURE_OPENAI_API_KEY") or ""
        base_url = llm_cfg.get("base_url") or os.getenv(base_url_env or "AZURE_OPENAI_ENDPOINT") or ""
        model = model or os.getenv("AZURE_FOUNDRY_BIG_MODEL") or "gpt-4o-mini"
        if not api_key or not base_url:
            raise RuntimeError("Missing AZURE_OPENAI_API_KEY or AZURE_OPENAI_ENDPOINT.")
        # Azure OpenAI v1 supports Bearer api-key header too
        parsed, used_model = _call_openai_compat(api_key, base_url, model, digest, extra_headers={"api-key": api_key})
    elif provider == "gemini":
        api_key = os.getenv(api_key_env or "GOOGLE_API_KEY") or os.getenv("GEMINI_API_KEY") or ""
        model = model or os.getenv("GEMINI_BIG_MODEL") or "gemini-2.5-flash"
        if not api_key:
            raise RuntimeError("Missing GOOGLE_API_KEY / GEMINI_API_KEY.")
        parsed, used_model = _call_gemini(api_key, model, digest)
    elif provider == "deepseek":
        api_key = os.getenv(api_key_env or "DEEPSEEK_API_KEY") or ""
        base_url = llm_cfg.get("base_url") or "https://api.deepseek.com/v1"
        model = model or os.getenv("DEEPSEEK_BIG_MODEL") or "deepseek-chat"
        if not api_key:
            raise RuntimeError("Missing DEEPSEEK_API_KEY.")
        parsed, used_model = _call_openai_compat(api_key, base_url, model, digest)
    else:
        api_key = os.getenv(api_key_env or "OPENAI_API_KEY") or ""
        base_url = llm_cfg.get("base_url") or os.getenv(base_url_env or "OPENAI_BASE_URL") or "https://api.openai.com/v1"
        model = model or "gpt-4o-mini"
        if not api_key:
            raise RuntimeError(f"Missing API key env '{api_key_env or 'OPENAI_API_KEY'}'.")
        parsed, used_model = _call_openai_compat(api_key, base_url, model, digest)

    validated = _validate_and_fix_links(parsed, graph)
    result = {
        **validated,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "model": used_model,
        "snapshot_id": manifest["id"],
        "snapshot_uuid": manifest.get("uuid"),
        "snapshot_name": manifest["name"],
    }

    out_path = snap_dir / "guide.json"
    out_path.write_text(json.dumps(result, indent=2), encoding="utf-8")
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate structured LLM architecture guide for a callmark snapshot.")
    parser.add_argument("--config", "-c", default="config.json", help="Path to config.json")
    parser.add_argument("--version", "-v", default=None, help="Snapshot UUID or ID (defaults to latest)")
    args = parser.parse_args()

    guide = generate_guide(Path(args.config).resolve(), version_ref=args.version)
    print(f"Generated guide: {guide['title']} (model: {guide['model']})")
    print(
        f"  Subsystems: {len(guide.get('subsystems', []))} | "
        f"Flow steps: {len(guide.get('data_flow_walkthrough', []))} | "
        f"Entrypoints: {len(guide.get('entry_points_guide', []))}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
