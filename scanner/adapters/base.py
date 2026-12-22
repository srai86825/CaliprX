"""Base language adapter interface for callmark (extensible beyond Python)."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any


@dataclass
class ExtractedCall:
    """Raw call site discovered inside a function/method body."""

    raw_callee: str
    line: int
    awaited: bool = False
    in_loop: bool = False
    in_try: bool = False
    in_branch: bool = False
    receiver_type_hint: str | None = None


@dataclass
class ExtractedSymbol:
    """Normalized representation of a class, function, or method."""

    id: str
    name: str
    qualname: str
    kind: str  # "function" | "async_function" | "class" | "method" | "async_method"
    file_path: str  # POSIX relative path
    line: int
    end_line: int
    signature: str
    parent_class: str | None
    decorators: list[str] = field(default_factory=list)
    docstring: str = ""
    has_docstring: bool = False
    has_meta: bool = False
    meta_location: str | None = None
    meta: dict[str, dict[str, Any]] = field(default_factory=dict)
    meta_errors: list[str] = field(default_factory=list)
    is_entrypoint: bool = False
    entrypoint_label: str | None = None
    calls: list[ExtractedCall] = field(default_factory=list)


@dataclass
class ExtractedFile:
    """Normalized representation of a scanned source file."""

    path: str  # POSIX relative path
    language: str
    lines: int
    docstring: str = ""
    has_docstring: bool = False
    has_meta: bool = False
    meta_location: str | None = None
    meta: dict[str, dict[str, Any]] = field(default_factory=dict)
    meta_errors: list[str] = field(default_factory=list)
    imports: dict[str, str] = field(default_factory=dict)  # local_name -> target module/symbol
    exports: list[str] = field(default_factory=list)
    symbols: list[ExtractedSymbol] = field(default_factory=list)
    parse_error: str | None = None


class LanguageAdapter(ABC):
    """Interface every language scanner implements."""

    language: str = ""
    extensions: tuple[str, ...] = ()

    @abstractmethod
    def parse_file(
        self,
        abs_path: Path,
        rel_posix: str,
        defaults: dict[str, Any],
        layer_rules: list[dict[str, str]],
        entry_point_decorators: list[str],
    ) -> ExtractedFile:
        """Parse a single source file into normalized ExtractedFile + symbols + raw calls."""

    @abstractmethod
    def resolve_graph(
        self,
        files: list[ExtractedFile],
    ) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
        """Resolve cross-file call edges. Returns (edges, external_nodes)."""
