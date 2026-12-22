# ANNOTATE_PROMPT.md — Bootstrap Docstrings & `@meta` Annotations

Use the prompts below with any AI coding agent to populate missing module docstrings, function/class docstrings, and `@meta` blocks on a fresh repository (or iteratively fix gaps reported by `scanner/validator.py`).

---

## 1. Full Repository Bootstrap Prompt

Copy and paste this to your coding agent:

```text
You are annotating this repository for callmark (a static call-tree and file-map documentation explorer).

Goal: Populate accurate module docstrings, class/function docstrings, and meaningful `@meta` blocks across all files NOT excluded by `.docignore` (within the active scan profile in `config.json`).

Strict Safety Rules:
- Documentation & `@meta` ONLY. Do NOT change runtime logic, signatures, imports, formatting of non-docstring code, or behavior.
- Never add runtime imports or decorators — `@meta` lives inside docstrings (preferred) or as `# @meta key=value` comments directly above the definition.
- Work in clean, reviewable batches (e.g., 5 files at a time), starting with entry points and core orchestrators.

Steps:
1. Run `python3 <callmark_dir>/scanner/sync.py --config <callmark_dir>/config.json` and read the validation summary (or run `python3 <callmark_dir>/scanner/validator.py --config <callmark_dir>/config.json`).
2. Read the files listed as missing module docstrings, missing function/class docstrings, or missing `@meta`.
3. For each file:
   - Ensure the top-of-file module docstring concisely explains what the module owns and how it fits into the architecture, plus a `@meta` block (`layer`, `role`, `priority`, `tags`).
   - For each class and function:
     - Write or refine a concise docstring describing its purpose, side effects (I/O, HTTP, DB, LLM, browser, mutations), and key return value.
     - Add a `@meta` block using only these fields and allowed values:
       - `priority`: `critical` | `high` | `normal` | `low` | `noise`
       - `role`: `entrypoint` | `orchestrator` | `stage` | `adapter` | `model` | `helper` | `transform` | `io` | `telemetry`
       - `layer`: optional (only if overriding `config.json` `layer_rules`)
       - `tags`: `[tag1, tag2]` (short lowercase keywords)
       - `skip_children`: `true` | `false` (only set `true` for noisy utility internals)
     - Be honest with priority: mark logging/span/serialization/normalization helpers as `low` or `noise`; entry points and main orchestrators as `critical`; major stages/clients/judges as `high`.
4. After each batch, re-run `python3 <callmark_dir>/scanner/validator.py --config <callmark_dir>/config.json` to confirm:
   - Zero malformed `@meta` blocks.
   - Coverage metrics strictly improved.
5. Finish by running `python3 <callmark_dir>/scanner/sync.py --config <callmark_dir>/config.json` so the UI shows the updated snapshot and report the before/after validation summary.
```

---

## 2. Single-File Targeted Prompt (Iterative Cleanup)

Use this with the **"Copy prompt"** button in the callmark Validation tab:

```text
Annotate `<RELATIVE_FILE_PATH>` for callmark without changing any runtime logic.

Missing items reported by validator:
<PASTE_MISSING_ITEMS_FROM_VALIDATOR>

Rules:
- Add/keep a clear module docstring at the top of the file with `@meta` (`priority`, `role`, `tags`).
- Add concise docstrings + `@meta` blocks only to the listed classes/functions (do not overwrite good existing prose — enhance it with `@meta`).
- Allowed `priority`: critical | high | normal | low | noise
- Allowed `role`: entrypoint | orchestrator | stage | adapter | model | helper | transform | io | telemetry
- Run `python3 <callmark_dir>/scanner/validator.py --config <callmark_dir>/config.json --file <RELATIVE_FILE_PATH>` to verify zero malformed tags.
```
