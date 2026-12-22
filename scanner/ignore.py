"""Regex-based .docignore and scan-profile path matcher.

Matches POSIX-normalized relative paths against ordered rules:
- Lines starting with '#' are comments.
- Lines starting with '!' negate (re-include) a previously ignored path.
- All other non-empty lines are treated as Python regular expressions.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
import re


@dataclass
class IgnoreRule:
    """Single compiled rule from a .docignore file."""

    raw: str
    pattern: re.Pattern[str]
    negated: bool
    line_number: int


class IgnoreMatcher:
    """Evaluates whether relative repository paths are skipped by .docignore rules."""

    def __init__(self, rules: list[IgnoreRule], source_file: str | None = None) -> None:
        self.rules = rules
        self.source_file = source_file
        self.errors: list[str] = []

    @classmethod
    def from_file(cls, path: Path) -> "IgnoreMatcher":
        rules: list[IgnoreRule] = []
        errors: list[str] = []
        if not path.exists():
            return cls(rules, source_file=str(path))
        for idx, raw_line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
            line = raw_line.strip()
            if not line or line.startswith("#"):
                continue
            negated = False
            expr = line
            if expr.startswith("!"):
                negated = True
                expr = expr[1:].strip()
                if not expr:
                    continue
            try:
                compiled = re.compile(expr)
                rules.append(IgnoreRule(raw=raw_line.strip(), pattern=compiled, negated=negated, line_number=idx))
            except re.error as exc:
                errors.append(f"Line {idx}: invalid regex '{expr}': {exc}")
        matcher = cls(rules, source_file=str(path))
        matcher.errors = errors
        return matcher

    def match_reason(self, rel_posix: str, is_dir: bool = False) -> str | None:
        """Return the matching ignore rule string if ignored, or None if kept."""
        candidate = f"{rel_posix}/" if is_dir and not rel_posix.endswith("/") else rel_posix
        ignored_by: str | None = None
        for rule in self.rules:
            if rule.pattern.search(candidate) or rule.pattern.search(rel_posix):
                ignored_by = None if rule.negated else rule.raw
        return ignored_by

    def raw_rules(self) -> list[dict[str, object]]:
        return [
            {"line": r.line_number, "pattern": r.raw, "negated": r.negated}
            for r in self.rules
        ]


def compile_profile_patterns(
    include_patterns: list[str],
    exclude_patterns: list[str],
) -> tuple[list[re.Pattern[str]], list[re.Pattern[str]]]:
    """Compile include and exclude regex lists for a scan profile."""
    includes = [re.compile(p) for p in include_patterns if p.strip()]
    excludes = [re.compile(p) for p in exclude_patterns if p.strip()]
    return includes, excludes


def matches_profile(
    rel_posix: str,
    includes: list[re.Pattern[str]],
    excludes: list[re.Pattern[str]],
) -> tuple[bool, str | None]:
    """Check if a path is included by the active scan profile.

    Returns (is_included, skip_reason).
    """
    if includes and not any(p.search(rel_posix) for p in includes):
        return False, "outside-profile"
    for p in excludes:
        if p.search(rel_posix):
            return False, f"profile-exclude:{p.pattern}"
    return True, None
