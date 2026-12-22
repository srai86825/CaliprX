<p align="center">
  <img src="./assets/caliprx-logo.png" alt="CaliprX Logo" width="96" height="96" />
</p>

<h1 align="center">CaliprX</h1>

<p align="center"><strong>Reclaim your mental model of any codebase.</strong></p>

`CaliprX` turns standard Python docstrings, optional inline `@meta` tags, and static AST call graphs into an interactive, shareable workspace:

- **Interactive N-ary Call Tree Canvas** — Pan/zoom dot-grid canvas with typed `params → returnType` nodes, automatic multi-row grid packing for wide fan-outs (`4×6` grid instead of 7,000px strips), dynamic min/max zoom & clamped pan bounds, ancestor pass-through filtering, and a zero-shift **Outline** view toggle.
- **IDE File & Folder Map** — Browse module docs, exports, signatures, and coverage dots; click any file name anywhere to open a **File Preview Modal** (with **Open in Detail ↗** in a new tab).
- **Definition Drawer with Live Source Peek** — Click any node → **View Definition** to see syntax-highlighted source code, parameters, return type, metadata provenance (`explicit` | `rule` | `default`), callers/callees, and clickable filter pills.
- **AI Architecture Guide (`Guide` Tab)** — Generates a structured 3–4 page onboarding handbook (`TL;DR`, mental model, data flow walkthrough, subsystems, entry points, gotchas, reading order) with **graph-validated deep links** directly to files and symbols. Supports **OpenAI, Azure OpenAI / Foundry, Gemini, and DeepSeek**.
- **Guided Onboarding Wizard** — Start with zero `config.json` and fill everything in the browser (path check, `.docignore` toggles, core-only profile, entry-point decorators, layer rules, and optional AI env variable names).
- **Versioned Snapshots + UUID URLs** — Every sync creates an immutable snapshot under `data/versions/` with a unique UUID and deep-linkable URL (`/sync/<uuid>/calls`, `/files`, `/guide`, `/validation`, `/config`).
- **Docstring / `@meta` Validator + Bootstrap Prompts** — Automatically audits gaps after every sync. Includes drop-in [AGENT_RULES.md](./AGENT_RULES.md) and [ANNOTATE_PROMPT.md](./ANNOTATE_PROMPT.md).
- **Light & Dark Themes** — Editorial warm light mode and obsidian dark mode with Signal Vermilion/Orange accents.

---

## Quick Start (Web UI First — No Manual JSON Required)

Requires **Python 3.10+** (zero third-party Python dependencies) and **Node 18+**.

```bash
git clone https://github.com/srai86825/CaliprX.git
cd CaliprX

# 1. Build the React UI once
cd web && npm install && npm run build && cd ..

# 2. Start the local server (works even before config.json exists!)
python3 scanner/server.py --config config.json --port 8765
```

Open **`http://localhost:8765`**. The **Setup Wizard** opens automatically to let you:
1. Enter your repository path (validates live & counts Python files)
2. Toggle `.docignore` directories & optionally pick folders for a focused `core-only` scan profile
3. Configure entry-point decorators (`@app.get`, `@router.post`, custom decorators) and `layer_rules`
4. Optionally select an AI provider & `.env` variable name for Guide generation
5. Click **Save & Run First Sync**

*(Prefer manual config? Copy `config.example.json` → `config.json` and `.docignore.example` → `.docignore`.)*

---

## CLI Commands

```bash
# Create a new versioned snapshot (+ run validation automatically)
python3 scanner/sync.py --config config.json
python3 scanner/sync.py --config config.json --profile full-repo --name "Before refactor"

# Preview included & ignored files without creating a snapshot
python3 scanner/sync.py --config config.json --preview

# Validate docstrings and @meta coverage
python3 scanner/validator.py --config config.json
python3 scanner/validator.py --config config.json --file api/service.py
python3 scanner/validator.py --config config.json --strict

# Generate a structured LLM Architecture Guide for the latest snapshot
python3 scanner/guide_generator.py --config config.json

# Export a self-contained static bundle for Vercel / Netlify / GitHub Pages
python3 scanner/export_static.py --config config.json --out web/public/static-data
```

---

## Deploy a Snapshot to Vercel (Static Bundle)

`CaliprX` can deploy **any exported sync snapshot** to Vercel (or Netlify / Cloudflare Pages / GitHub Pages) as a zero-backend static web app!

1. **Generate an optional Architecture Guide locally first** *(requires your AI credentials in `.env`)*:
   ```bash
   python3 scanner/guide_generator.py --config config.json
   ```
   > **Warning:** Static deployments do **not** run a Python backend. If you do not generate the guide locally before exporting (or if AI credentials are missing), the `Guide` tab will clearly warn that AI credentials are not configured. **Never commit raw API keys** — only store env var names in `config.json` and keep keys inside `.env` or your host's Environment Variables panel.

2. **Export the static bundle** (contains zero local paths and zero secrets):
   ```bash
   python3 scanner/export_static.py --config config.json --out web/public/static-data
   ```
   *(To export only specific snapshots, pass `--version <uuid>`.)*

3. **Deploy on Vercel**:
   - Push the repo (including `web/public/static-data/` if you want a live public demo; note `.gitignore` excludes `web/public/static-data/` by default so private code graphs aren't committed accidentally).
   - Import the repo in **Vercel**:
     - **Root Directory**: `web`
     - **Framework Preset**: `Vite`
     - **Build Command**: `npm run build`
     - **Output Directory**: `dist`
   - `web/vercel.json` is already included to rewrite `/sync/<uuid>/*` deep links cleanly to `index.html`.
   - When deployed without a Python API, the UI automatically enters **`Static Snapshot`** mode (read-only explorer, full deep linking, Light/Dark themes, N-ary canvas, File Preview, and pre-generated Guide).

---

## AI Credentials Configuration

Configure `llm` in `config.json` (or via the **Setup Wizard**). Only the **environment variable name** is stored in `config.json`:

| Provider | `provider` | Example `model` | Key Env Var | Extra |
| :--- | :--- | :--- | :--- | :--- |
| OpenAI | `openai` | `gpt-4o-mini` | `OPENAI_API_KEY` | optional `base_url` |
| Azure OpenAI / Foundry | `azure_openai` | `DeepSeek-V4-Flash` | `AZURE_OPENAI_API_KEY` | `base_url_env: "AZURE_OPENAI_ENDPOINT"` |
| Google Gemini | `gemini` | `gemini-2.5-flash` | `GOOGLE_API_KEY` | native JSON mode |
| DeepSeek API | `deepseek` | `deepseek-chat` | `DEEPSEEK_API_KEY` | `https://api.deepseek.com/v1` |

> Missing AI credentials **never** block Sync! Sync completes cleanly and displays a clear warning that AI Guide generation requires valid `.env` credentials.

---

## `@meta` Annotation Format

Zero runtime imports, zero decorators. Place inside docstrings (preferred) or in `# @meta` comments above definitions:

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

See [AGENT_RULES.md](./AGENT_RULES.md) for the complete schema and drop-in AI agent rules, and [ANNOTATE_PROMPT.md](./ANNOTATE_PROMPT.md) for bootstrapping docstrings on an existing repo.

---

## Architecture

- **`scanner/adapters/base.py`** — Language-agnostic adapter interface (ready for TS/JS/Go adapters).
- **`scanner/adapters/python_ast.py`** — Zero-dependency Python AST analyzer & call graph resolver.
- **`scanner/ignore.py`** — Regex `.docignore` matcher with `#` comments and `!` negation.
- **`scanner/metadata.py`** — `@meta` parser + rule/default merging with per-field provenance.
- **`scanner/validator.py`** — Standalone & post-sync coverage/schema auditor.
- **`scanner/guide_generator.py`** — Structured LLM handbook generator with graph-validated links.
- **`scanner/export_static.py`** — Zero-secret static bundle exporter for Vercel / Pages.
- **`scanner/sync.py`** — Versioned UUID snapshot manager (`data/versions/index.json`).
- **`scanner/server.py`** — Zero-dependency stdlib HTTP server for local UI, onboarding, sync, source peek, and config editing.
- **`web/`** — Vite + React + TypeScript + Tailwind UI with automatic static-mode fallback.

## License

MIT
