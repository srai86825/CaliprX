"""Parser and provenance resolver for callmark @meta annotations.

Supports zero-dependency metadata in:
1. Docstring `@meta` block (preferred):
       Summary text.

       @meta
       priority: critical
       role: orchestrator
       layer: api
       tags: [probe, auth]
       skip_children: false

2. Inline comment right above a definition (or top/bottom of a file):
       # @meta priority=low role=transform tags=[helper]
       # @file-meta layer=core role=stage priority=high tags=[runner]

Every resolved field records its source: "explicit" | "rule" | "default".
"""

from __future__ import annotations

from dataclasses import dataclass, field
import re
from typing import Any

PRIORITY_RANK: dict[str, int] = {
    "critical": 5,
    "high": 4,
    "normal": 3,
    "low": 2,
    "noise": 1,
}

VALID_PRIORITIES = set(PRIORITY_RANK.keys())

VALID_ROLES = {
    "entrypoint",
    "orchestrator",
    "stage",
    "adapter",
    "model",
    "helper",
    "transform",
    "io",
    "telemetry",
}

ALLOWED_FIELDS = {"priority", "role", "layer", "tags", "skip_children", "owner", "notes"}

_META_HEADER_RE = re.compile(r"^\s*@meta\s*:?\s*$", re.IGNORECASE)
_META_KV_RE = re.compile(r"^\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*[:=]\s*(.+?)\s*$")
_COMMENT_META_RE = re.compile(r"^\s*#\s*@(file-)?meta\s+(.+?)\s*$", re.IGNORECASE)
_INLINE_PAIR_RE = re.compile(r"([a-zA-Z_][a-zA-Z0-9_]*)\s*[:=]\s*(\[[^\]]*\]|\"[^\"]*\"|'[^']*'|[^\s,]+)")


@dataclass
class ParsedMeta:
    """Extracted metadata, cleaned docstring text, and any schema errors."""

    clean_doc: str
    raw_fields: dict[str, Any] = field(default_factory=dict)
    has_meta: bool = False
    meta_location: str | None = None  # "docstring" | "comment" | "both" | None
    errors: list[str] = field(default_factory=list)


def _parse_value(key: str, raw: str) -> Any:
    val = raw.strip()
    if key == "tags":
        if val.startswith("[") and val.endswith("]"):
            inner = val[1:-1].strip()
            if not inner:
                return []
            return [item.strip().strip("'\"") for item in inner.split(",") if item.strip()]
        return [item.strip().strip("'\"") for item in val.split(",") if item.strip()]
    if key == "skip_children":
        return val.lower() in {"true", "1", "yes"}
    return val.strip("'\"")


def _validate_fields(raw_fields: dict[str, Any]) -> tuple[dict[str, Any], list[str]]:
    clean: dict[str, Any] = {}
    errors: list[str] = []
    for k, v in raw_fields.items():
        key = k.strip().lower()
        if key not in ALLOWED_FIELDS:
            errors.append(f"Unknown @meta field '{k}'")
            continue
        if key == "priority":
            s = str(v).lower()
            if s not in VALID_PRIORITIES:
                errors.append(f"Invalid priority '{v}' (allowed: {', '.join(sorted(VALID_PRIORITIES))})")
                continue
            clean[key] = s
        elif key == "role":
            s = str(v).lower()
            if s not in VALID_ROLES:
                errors.append(f"Invalid role '{v}' (allowed: {', '.join(sorted(VALID_ROLES))})")
                continue
            clean[key] = s
        elif key == "tags":
            if isinstance(v, list):
                clean[key] = [str(x).strip().lower() for x in v if str(x).strip()]
            else:
                clean[key] = [str(v).strip().lower()]
        elif key == "skip_children":
            clean[key] = bool(v)
        else:
            clean[key] = str(v).strip()
    return clean, errors


def parse_docstring_and_meta(docstring: str | None, comment_meta: dict[str, Any] | None = None) -> ParsedMeta:
    """Split a docstring into clean human prose + parsed @meta fields."""
    doc_fields: dict[str, Any] = {}
    errors: list[str] = []
    clean_lines: list[str] = []

    if docstring:
        lines = docstring.splitlines()
        in_meta = False
        for line in lines:
            if not in_meta and _META_HEADER_RE.match(line):
                in_meta = True
                continue
            if in_meta:
                stripped = line.strip()
                if not stripped:
                    # Blank line ends the @meta section
                    in_meta = False
                    continue
                m = _META_KV_RE.match(stripped)
                if m:
                    key, raw_val = m.group(1).lower(), m.group(2)
                    doc_fields[key] = _parse_value(key, raw_val)
                else:
                    # Non-KV line ends @meta block and stays in docstring
                    in_meta = False
                    clean_lines.append(line)
            else:
                clean_lines.append(line)

    merged_raw: dict[str, Any] = {}
    if comment_meta:
        merged_raw.update(comment_meta)
    merged_raw.update(doc_fields)

    valid_fields, val_errors = _validate_fields(merged_raw)
    errors.extend(val_errors)

    has_doc_meta = bool(doc_fields)
    has_comment_meta = bool(comment_meta)
    if has_doc_meta and has_comment_meta:
        location = "both"
    elif has_doc_meta:
        location = "docstring"
    elif has_comment_meta:
        location = "comment"
    else:
        location = None

    clean_doc = "\n".join(clean_lines).strip()
    return ParsedMeta(
        clean_doc=clean_doc,
        raw_fields=valid_fields,
        has_meta=has_doc_meta or has_comment_meta,
        meta_location=location,
        errors=errors,
    )


def parse_comment_meta_lines(source_lines: list[str], start_line_1based: int, max_lookback: int = 4) -> dict[str, Any]:
    """Inspect up to `max_lookback` lines directly above a definition for `# @meta ...` comments."""
    idx = start_line_1based - 2  # 0-based line immediately above
    found: dict[str, Any] = {}
    steps = 0
    while idx >= 0 and steps < max_lookback:
        line = source_lines[idx]
        stripped = line.strip()
        if not stripped:
            break
        m = _COMMENT_META_RE.match(line)
        if m:
            payload = m.group(2)
            for pm in _INLINE_PAIR_RE.finditer(payload):
                key = pm.group(1).lower()
                found[key] = _parse_value(key, pm.group(2))
            idx -= 1
            steps += 1
            continue
        if stripped.startswith("@") or stripped.startswith("#"):
            # Skip decorators or normal comments right above
            idx -= 1
            steps += 1
            continue
        break
    return found


def parse_file_comment_meta(source_lines: list[str]) -> dict[str, Any]:
    """Scan top 15 lines and bottom 15 lines for `# @file-meta ...` or `# @meta ...`."""
    found: dict[str, Any] = {}
    window_indices: list[int] = list(range(0, min(15, len(source_lines))))
    tail_start = max(15, len(source_lines) - 15)
    window_indices.extend(range(tail_start, len(source_lines)))
    for i in window_indices:
        line = source_lines[i]
        m = _COMMENT_META_RE.match(line)
        if m:
            # At bottom of file, only accept explicit @file-meta to avoid picking up a function's comment
            is_file_tag = bool(m.group(1))
            if i >= tail_start and not is_file_tag:
                continue
            if i < 15 and not is_file_tag:
                # Only treat top-of-file @meta as file meta if no def/class preceded it
                if any(l.strip().startswith(("def ", "async def ", "class ")) for l in source_lines[:i]):
                    continue
            for pm in _INLINE_PAIR_RE.finditer(m.group(2)):
                key = pm.group(1).lower()
                found[key] = _parse_value(key, pm.group(2))
    return found


def match_layer_rule(rel_posix: str, layer_rules: list[dict[str, str]]) -> str | None:
    """Return the first matching layer from config `layer_rules`."""
    for rule in layer_rules:
        pattern = rule.get("pattern", "")
        layer = rule.get("layer")
        if pattern and layer and re.search(pattern, rel_posix):
            return layer
    return None


def resolve_metadata(
    parsed: ParsedMeta,
    rel_posix: str,
    defaults: dict[str, Any],
    layer_rules: list[dict[str, str]],
    inferred_role: str | None = None,
    inferred_priority: str | None = None,
) -> dict[str, dict[str, Any]]:
    """Merge explicit @meta, config path rules, and defaults with per-field provenance."""
    rule_layer = match_layer_rule(rel_posix, layer_rules)

    def pick(key: str, default_val: Any, rule_val: Any = None, rule_label: str = "rule") -> dict[str, Any]:
        if key in parsed.raw_fields:
            return {"value": parsed.raw_fields[key], "source": "explicit"}
        if rule_val is not None:
            return {"value": rule_val, "source": rule_label}
        return {"value": default_val, "source": "default"}

    resolved: dict[str, dict[str, Any]] = {
        "priority": pick("priority", defaults.get("priority", "normal"), inferred_priority, "rule"),
        "role": pick("role", defaults.get("role", "helper"), inferred_role, "rule"),
        "layer": pick("layer", defaults.get("layer", "unassigned"), rule_layer, "rule"),
        "tags": pick("tags", list(defaults.get("tags", []))),
        "skip_children": pick("skip_children", bool(defaults.get("skip_children", False))),
    }
    if "owner" in parsed.raw_fields:
        resolved["owner"] = {"value": parsed.raw_fields["owner"], "source": "explicit"}
    if "notes" in parsed.raw_fields:
        resolved["notes"] = {"value": parsed.raw_fields["notes"], "source": "explicit"}
    return resolved
