<p align="center">
  <img src="./assets/caliprx-logo.png" alt="CaliprX Logo" width="96" height="96" />
</p>

<h1 align="center">CaliprX</h1>

<p align="center"><strong>Reclaim your mental model of any codebase.</strong></p>

<p align="center">
  <a href="https://caliprx.saurabhrai.dev/">Website</a> ·
  <a href="https://caliprx.saurabhrai.dev/docs">Docs</a> ·
  <a href="https://caliprx.saurabhrai.dev/docs#deploy">Deploy Safely</a> ·
  <a href="https://pypi.org/project/caliprx/">PyPI</a> ·
  <a href="https://github.com/srai86825/CaliprX/releases">Releases</a>
</p>

`CaliprX` turns standard Python docstrings, optional inline `@meta` tags, and static AST call graphs into an interactive, shareable workspace:

- **Interactive N-ary Call Tree Canvas** — Pan/zoom dot-grid canvas with typed `params → returnType` nodes, automatic multi-row grid packing for wide fan-outs (`4×6` grid instead of 7,000px strips), dynamic min/max zoom & clamped pan bounds, ancestor pass-through filtering, and a zero-shift **Outline** view toggle.
- **IDE File & Folder Map** — Browse module docs, exports, signatures, and coverage dots; click any file name anywhere to open a **File Preview Modal** (with **Open in Detail ↗** in a new tab).
- **Definition Drawer with Live Source Peek** — Click any node → **View Definition** to see syntax-highlighted source code, parameters, return type, metadata provenance (`explicit` | `rule` | `default`), callers/callees, and clickable filter pills.
- **AI Architecture Guide (`Guide` Tab)** — Generates a structured 3–4 page onboarding handbook (`TL;DR`, mental model, data flow walkthrough, subsystems, entry points, gotchas, reading order) with **graph-validated deep links** directly to files and symbols. Supports **OpenAI, Azure OpenAI / Foundry, Gemini, and DeepSeek**.
- **Guided Onboarding Wizard** — Start with zero `config.json` and fill everything in the browser (path check, `.docignore` toggles, core-only profile, entry-point decorators, layer rules, and optional AI env variable names).
- **Versioned Snapshots + UUID URLs** — Every sync creates an immutable snapshot with a unique UUID and deep-linkable URL (`/sync/<uuid>/calls`, `/files`, `/guide`, `/validation`, `/config`).
- **Docstring / `@meta` Validator + Bootstrap Prompts** — Automatically audits gaps after every sync. Includes drop-in [AGENT_RULES.md](./AGENT_RULES.md) and [ANNOTATE_PROMPT.md](./ANNOTATE_PROMPT.md).
- **Light & Dark Themes** — Editorial warm light mode and obsidian dark mode with Signal Vermilion/Orange accents.

---

## Quick Start

### Option 1: `uvx caliprx` (Recommended — Zero Clone, Zero Node.js)

The UI is prebuilt inside the Python package. Requires only [`uv`](https://docs.astral.sh/uv/) (or Python 3.10+ with `pipx`).

```bash
cd /path/to/your/python-repo
uvx caliprx
```

Your browser opens automatically to the **Setup Wizard**. Config, `.docignore`, and versioned snapshots are saved safely inside `./.caliprx/` in your repo directory.

```bash
uvx caliprx                 # Start UI + Setup Wizard (alias: uvx caliprx serve)
uvx caliprx sync            # Create a new versioned snapshot + run validator
uvx caliprx sync -p full-repo -n "Before refactor"
uvx caliprx validate        # Audit missing docstrings / @meta
uvx caliprx guide           # Generate structured LLM Architecture Handbook
uvx caliprx prompts --write # Write bundled ANNOTATE_PROMPT.md & AGENT_RULES.md to ./.caliprx/
uvx caliprx export          # Output deployable static site -> ./caliprx-site/
```

*(Prefer persistent install? `uv tool install caliprx` or `pipx install caliprx`.)*

---

### Option 2: Download a GitHub Release (No Node.js Needed)

1. Download `caliprx-vX.Y.Z-prebuilt.zip` from [GitHub Releases](https://github.com/srai86825/CaliprX/releases).
2. Extract it and run:
   ```bash
   python3 scanner/server.py --config config.json --port 8765
   ```
3. Open `http://localhost:8765` — the **Setup Wizard** runs automatically.

---

### Option 3: `git clone` (For Contributors & Customizing the UI)

Requires **Python 3.10+** (zero third-party Python dependencies) and **Node 18+**.

```bash
git clone https://github.com/srai86825/CaliprX.git
cd CaliprX

# Build the React UI once
cd web && npm install && npm run build && cd ..

# Start the local server (works even before config.json exists!)
python3 scanner/server.py --config config.json --port 8765
```

*(Prefer manual config? Copy `config.example.json` → `config.json` and `.docignore.example` → `.docignore`.)*

---

## Deploy a Snapshot to Vercel / Netlify / Pages

> **⚠️ SECURITY WARNING — Public By Default:**
> Deployments to Vercel, Netlify, Cloudflare Pages, or GitHub Pages are **PUBLIC by default**. A static CaliprX bundle contains your full file structure, function names, signatures, docstrings, call graph, and generated architecture guide.
>
> **For private or proprietary codebases, ALWAYS place the deployed site behind authentication**, such as:
> - **Cloudflare Zero Trust (Access)** — free for small teams, works in front of any domain
> - **Vercel Deployment Protection / Password Protection**
> - **Tailscale / private VPC / internal static host**
>
> **Never commit raw API keys** — only store env var names in `config.json` and keep keys inside `.env` or your host's Environment Variables panel.

### With `uvx caliprx` (Easiest — Includes Prebuilt UI)

```bash
# 1. Optional: generate the AI Architecture Guide locally first (requires .env creds)
uvx caliprx guide

# 2. Export ready-to-deploy static site (prebuilt UI + static-data/ + vercel.json)
uvx caliprx export --out caliprx-site

# 3. Deploy caliprx-site/ to Vercel (or Netlify / Cloudflare Pages)
cd caliprx-site && npx vercel --prod
```

### From a `git clone`

```bash
# 1. Optional: generate the AI guide locally first
python3 scanner/guide_generator.py --config config.json

# 2. Export data bundle into web/public/static-data/
python3 scanner/export_static.py --config config.json --out web/public/static-data

# 3. In Vercel: Root Directory = `web`, Framework = `Vite`, Build = `npm run build`, Output = `dist`
```

> **Note:** Static deployments run in read-only **`Static Snapshot`** mode (no Python backend). If you do not generate `guide.json` locally before exporting (or if AI credentials are missing), the `Guide` tab will clearly warn that AI credentials are not configured. Missing AI credentials **never** block Sync!

---

## AI Credentials Configuration

Configure `llm` in `config.json` (or via the **Setup Wizard**). Only the **environment variable name** is stored in `config.json`:

| Provider | `provider` | Example `model` | Key Env Var | Extra |
| :--- | :--- | :--- | :--- | :--- |
| OpenAI | `openai` | `gpt-4o-mini` | `OPENAI_API_KEY` | optional `base_url` |
| Azure OpenAI / Foundry | `azure_openai` | `DeepSeek-V4-Flash` | `AZURE_OPENAI_API_KEY` | `base_url_env: "AZURE_OPENAI_ENDPOINT"` |
| Google Gemini | `gemini` | `gemini-2.5-flash` | `GOOGLE_API_KEY` | native JSON mode |
| DeepSeek API | `deepseek` | `deepseek-chat` | `DEEPSEEK_API_KEY` | `https://api.deepseek.com/v1` |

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

## Releases & Publishing (Maintainers)

Releases are fully automated via `.github/workflows/release.yml` using **PyPI Trusted Publishing (OIDC)** (no API tokens or certificates needed):

```bash
# 1. Bump version in pyproject.toml and caliprx/__init__.py
# 2. Tag and push:
git tag v0.1.0
git push origin v0.1.0
```

GitHub Actions automatically builds `web/dist`, bundles it into the Python wheel, creates the GitHub Release (`.whl`, `.tar.gz`, `-prebuilt.zip`), and publishes `caliprx` to PyPI.

---

## Architecture

- **`caliprx/cli.py`** — Unified CLI (`serve`, `sync`, `validate`, `guide`, `export`).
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
