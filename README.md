# callmark

**Reclaim your mental model of any codebase.**

`callmark` is a lightweight, zero-coupling code documentation explorer that turns standard docstrings, optional inline `@meta` tags, and static AST call graphs into:

1. **Recursive Call Tree Explorer** — Start from any entry point or function and dig in or skip as deep as you want, with **priority pass-through filtering** (hides low-priority helpers *only* if none of their descendants match your query).
2. **IDE-Style File & Folder Map** — Browse repo structure on the left; inspect module purpose, metadata provenance, exports, and callables on the right.
3. **Metadata Provenance `(i)`** — Every parameter (`priority`, `role`, `layer`, `tags`, `skip_children`) transparently shows whether it was **`explicit`** (written in source), **`rule`** (matched a `config.json` path rule), or **`default`** (fallback).
4. **Versioned Snapshots** — Every Sync creates an immutable snapshot under `data/versions/<id>/` with timestamp, git commit/branch, scan profile, and coverage stats. Toggle between versions or rename them right from the UI.
5. **Scan Profiles + Pre-Sync Preview** — Switch between focused scans (e.g. `custom-only`) and `full-repo` scans without hacking `.docignore`. Preview exact `.docignore` rules and skipped files before running.
6. **Docstring / `@meta` Validator + Bootstrap Prompt** — Automatically audits missing module docstrings, missing function/class docstrings, docstring-only definitions, and malformed `@meta` tags after every sync. Pair with `ANNOTATE_PROMPT.md` and `AGENT_RULES.md` to bring any repo up to 100% clarity.

## Quick Start

```bash
# 1. Copy example config (already configured if cloned into a repo)
cp config.example.json config.json
cp .docignore.example .docignore
# Edit config.json -> set "target_path" to your repository's absolute path.

# 2. Run an initial scan & validation report (Python 3.10+, zero third-party deps)
python3 scanner/sync.py --config config.json

# 3. Install & run the React explorer UI + local Sync API
python3 scanner/server.py --config config.json --port 8765 &
cd web && npm install && npm run dev
```

Or build the UI once and serve everything from the single Python server:

```bash
cd web && npm install && npm run build && cd ..
python3 scanner/server.py --config config.json --port 8765
# Open http://localhost:8765
```

## CLI Commands

```bash
# Run a scan (creates a new versioned snapshot under data/versions/)
python3 scanner/sync.py --config config.json
python3 scanner/sync.py --config config.json --profile full-repo --name "Before refactor"

# Preview what files will be scanned vs skipped without writing a snapshot
python3 scanner/sync.py --config config.json --preview

# Validate docstrings and @meta coverage across the target repo (or a single file)
python3 scanner/validator.py --config config.json
python3 scanner/validator.py --config config.json --file api/service.py
python3 scanner/validator.py --config config.json --strict  # non-zero exit on errors/missing
```

## `@meta` Convention

Zero runtime imports, zero decorators. Place inside standard docstrings (preferred) or in `# @meta` comments above definitions:

```python
async def handle_checkout(cart_id: str) -> Receipt:
    """Charge payment provider, persist order, and send receipt.

    @meta
    priority: critical
    role: orchestrator
    layer: billing
    tags: [payment, db, email]
    """
```

See [AGENT_RULES.md](./AGENT_RULES.md) for the complete schema and drop-in AI agent rules, and [ANNOTATE_PROMPT.md](./ANNOTATE_PROMPT.md) for bootstrapping an existing codebase.

## Architecture (Open-Source Ready)

- **`scanner/adapters/base.py`** — Language-agnostic adapter interface.
- **`scanner/adapters/python_ast.py`** — Python AST analyzer (modules, classes, methods, imports, aliases, decorators, call edges, cycle detection). Ready to extend with TypeScript/JS/Go adapters.
- **`scanner/ignore.py`** — Regex `.docignore` matcher with `#` comments and `!` negation.
- **`scanner/metadata.py`** — `@meta` parser + rule/default merging with per-field provenance.
- **`scanner/validator.py`** — Standalone & post-sync coverage/schema auditor.
- **`scanner/sync.py`** — Snapshot version manager (`data/versions/index.json`).
- **`scanner/server.py`** — Zero-dependency stdlib HTTP server for UI Sync, preview, version rename, and static snapshot serving.
- **`web/`** — Vite + React + TypeScript + Tailwind UI.

## License

MIT
