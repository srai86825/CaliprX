# AGENT_RULES.md — Documentation & Call-Graph Metadata Rules

> Drop-in AI agent guidelines for repositories tracked with **callmark**.
> Include or reference this file from your project's `AGENTS.md` / `CLAUDE.md`.

## Core Contract

Whenever you **create** or **substantially modify** a non-ignored source file, class, or function:

1. **Keep the file header docstring accurate** (top of file in Python):
   - 1–3 concise sentences explaining *why* the module exists and its place in the architecture.
   - Optionally include a `@meta` block describing `layer`, `role`, `priority`, and `tags`.
2. **Keep function & class docstrings accurate**:
   - Use standard language docstrings (single source of truth — never duplicate prose elsewhere).
   - State what the callable *does*, key side effects (network, DB, LLM, browser, filesystem), and important return behavior.
3. **Add `@meta` only when overriding defaults is meaningful**:
   - Do **not** spam boilerplate `@meta` blocks with default values on trivial code unless bootstrapping coverage.
   - Use `@meta` to make architectural intent obvious so the call-tree explorer can separate critical spine calls from low-level transforms/helpers.
4. **Never break runtime behavior for documentation**:
   - `@meta` lives inside docstrings (preferred) or in `# @meta ...` comments immediately above a definition. Zero runtime imports or decorators required.
5. **Respect `.docignore` and scan profiles**:
   - Do not annotate vendored, generated, or `.docignore`-excluded files.
   - Do not hack `.docignore` just to narrow a view temporarily — use named scan profiles in `config.json`.
6. **Sync & validate after structural edits**:
   - After adding/renaming/removing modules, endpoints, classes, or key call edges, run:
     ```bash
     python3 scanner/sync.py --config config.json
     python3 scanner/validator.py --config config.json
     ```
   - Report any newly introduced missing docstrings or malformed `@meta` blocks.

## `@meta` Block Format

Place inside the docstring (preferred):

```python
async def process_order(order_id: str) -> OrderResult:
    """Validate payment, reserve inventory, and emit confirmation event.

    @meta
    priority: critical
    role: orchestrator
    layer: orders
    tags: [payment, inventory, events]
    skip_children: false
    """
```

Or as a lightweight comment directly above the definition (useful for compact helpers):

```python
# @meta priority=low role=transform tags=[formatting]
def _slugify(name: str) -> str:
    """Convert display name into URL-safe lowercase slug."""
    ...
```

## Allowed Schema Values

| Field | Values | Default |
| :--- | :--- | :--- |
| `priority` | `critical` (5), `high` (4), `normal` (3), `low` (2), `noise` (1) | `normal` |
| `role` | `entrypoint`, `orchestrator`, `stage`, `adapter`, `model`, `helper`, `transform`, `io`, `telemetry` | `helper` |
| `layer` | Any project layer name (configured via `layer_rules` in `config.json`) | `unassigned` |
| `tags` | List of short lowercase tags, e.g. `[auth, llm, db]` | `[]` |
| `skip_children` | `true` or `false` (starts collapsed in the call tree UI) | `false` |

### Priority Guidelines

- **`critical`**: Top-level entrypoints, core pipeline orchestrators, irreversible state transitions, primary business flows.
- **`high`**: Major stages, external service boundaries (DB/LLM/CDP/HTTP clients), key decision/judge logic.
- **`normal`**: Standard domain logic and reusable methods (the default when omitted).
- **`low`**: Data normalization, formatting, payload shaping, thin wrappers, simple getters.
- **`noise`**: Logging wrappers, timing hooks, trivial serialization boilerplate, telemetry spans.

> Remember: In the **callmark** UI, filtering by `priority >= high` only hides a `low`/`noise` node if **none** of its descendants match the query. Always annotate real priorities honestly rather than inflating helpers to `high`.
