"""Python AST adapter for callmark.

Extracts module docstrings, classes, functions, methods, decorators, import aliases,
local variable constructor hints, and call sites with await/loop/try/branch context.
Resolves intra-file and cross-file call edges into a clean directed graph.
"""

from __future__ import annotations

import ast
from pathlib import Path
from typing import Any

from scanner.adapters.base import ExtractedCall, ExtractedFile, ExtractedSymbol, LanguageAdapter
from scanner.metadata import (
    parse_comment_meta_lines,
    parse_docstring_and_meta,
    parse_file_comment_meta,
    resolve_metadata,
)

_BUILTIN_NOISE = {
    "len", "str", "int", "float", "bool", "dict", "list", "set", "tuple",
    "enumerate", "range", "zip", "sorted", "reversed", "min", "max", "sum",
    "any", "all", "isinstance", "issubclass", "hasattr", "getattr", "setattr",
    "repr", "print", "type", "super", "object", "next", "iter", "map", "filter",
    "abs", "round", "open", "id", "hash", "callable", "format", "vars", "dir",
}


def _dotted_name(node: ast.AST) -> str:
    if isinstance(node, ast.Name):
        return node.id
    if isinstance(node, ast.Attribute):
        parent = _dotted_name(node.value)
        return f"{parent}.{node.attr}" if parent else node.attr
    if isinstance(node, ast.Call):
        return _dotted_name(node.func)
    return ""


def _decorator_label(dec: ast.AST) -> str:
    if isinstance(dec, ast.Call):
        base = _dotted_name(dec.func)
        if dec.args and isinstance(dec.args[0], ast.Constant) and isinstance(dec.args[0].value, str):
            return f"{base}('{dec.args[0].value}')"
        return base
    return _dotted_name(dec)


def _format_signature(node: ast.FunctionDef | ast.AsyncFunctionDef) -> str:
    prefix = "async def " if isinstance(node, ast.AsyncFunctionDef) else "def "
    args: list[str] = []
    pos_args = node.args.posonlyargs + node.args.args
    for a in pos_args:
        ann = f": {ast.unparse(a.annotation)}" if a.annotation else ""
        args.append(f"{a.arg}{ann}")
    if node.args.vararg:
        args.append(f"*{node.args.vararg.arg}")
    for a in node.args.kwonlyargs:
        ann = f": {ast.unparse(a.annotation)}" if a.annotation else ""
        args.append(f"{a.arg}{ann}")
    if node.args.kwarg:
        args.append(f"**{node.args.kwarg.arg}")
    ret = f" -> {ast.unparse(node.returns)}" if node.returns else ""
    sig = f"{prefix}{node.name}({', '.join(args)}){ret}"
    if len(sig) > 220:
        sig = sig[:217] + "..."
    return sig


def _module_name_from_path(rel_posix: str) -> str:
    p = rel_posix[:-3] if rel_posix.endswith(".py") else rel_posix
    if p.endswith("/__init__"):
        p = p[: -len("/__init__")]
    elif p == "__init__":
        return ""
    return p.replace("/", ".")


def _resolve_relative_import(current_module: str, is_pkg_init: bool, level: int, module: str | None) -> str:
    parts = current_module.split(".") if current_module else []
    if not is_pkg_init and parts:
        parts = parts[:-1]
    up = max(0, level - 1)
    if up > 0:
        parts = parts[:-up] if up <= len(parts) else []
    if module:
        parts.extend(module.split("."))
    return ".".join(p for p in parts if p)


class _CallCollector(ast.NodeVisitor):
    """Collects call sites inside a single function/method without descending into nested defs."""

    def __init__(self, current_class: str | None) -> None:
        self.calls: list[ExtractedCall] = []
        self.var_types: dict[str, str] = {}
        self.current_class = current_class
        self._awaited_depth = 0
        self._loop_depth = 0
        self._try_depth = 0
        self._branch_depth = 0
        self._is_root = True

    def visit_FunctionDef(self, node: ast.FunctionDef) -> None:
        if self._is_root:
            self._is_root = False
            for stmt in node.body:
                self.visit(stmt)
        # Do not walk into nested function definitions; they are extracted separately.

    def visit_AsyncFunctionDef(self, node: ast.AsyncFunctionDef) -> None:
        if self._is_root:
            self._is_root = False
            for stmt in node.body:
                self.visit(stmt)

    def visit_ClassDef(self, node: ast.ClassDef) -> None:
        return  # Skip nested class bodies

    def visit_Assign(self, node: ast.Assign) -> None:
        if isinstance(node.value, ast.Call):
            ctor = _dotted_name(node.value.func)
            if ctor:
                for target in node.targets:
                    if isinstance(target, ast.Name):
                        self.var_types[target.id] = ctor
                    elif isinstance(target, ast.Attribute) and isinstance(target.value, ast.Name) and target.value.id == "self":
                        self.var_types[f"self.{target.attr}"] = ctor
        self.generic_visit(node)

    def visit_AnnAssign(self, node: ast.AnnAssign) -> None:
        if node.value and isinstance(node.value, ast.Call):
            ctor = _dotted_name(node.value.func)
            if ctor:
                if isinstance(node.target, ast.Name):
                    self.var_types[node.target.id] = ctor
        elif node.annotation:
            ann_name = _dotted_name(node.annotation)
            if ann_name and isinstance(node.target, ast.Name):
                self.var_types[node.target.id] = ann_name
        self.generic_visit(node)

    def visit_Await(self, node: ast.Await) -> None:
        self._awaited_depth += 1
        self.generic_visit(node)
        self._awaited_depth -= 1

    def visit_For(self, node: ast.For) -> None:
        self._loop_depth += 1
        self.generic_visit(node)
        self._loop_depth -= 1

    def visit_AsyncFor(self, node: ast.AsyncFor) -> None:
        self._loop_depth += 1
        self.generic_visit(node)
        self._loop_depth -= 1

    def visit_While(self, node: ast.While) -> None:
        self._loop_depth += 1
        self.generic_visit(node)
        self._loop_depth -= 1

    def visit_Try(self, node: ast.Try) -> None:
        self._try_depth += 1
        self.generic_visit(node)
        self._try_depth -= 1

    def visit_If(self, node: ast.If) -> None:
        self._branch_depth += 1
        self.generic_visit(node)
        self._branch_depth -= 1

    def visit_Call(self, node: ast.Call) -> None:
        raw = _dotted_name(node.func)
        if raw and raw not in _BUILTIN_NOISE:
            hint: str | None = None
            parts = raw.split(".")
            if len(parts) == 2 and parts[0] in self.var_types:
                hint = self.var_types[parts[0]]
            elif len(parts) == 3 and f"{parts[0]}.{parts[1]}" in self.var_types:
                hint = self.var_types[f"{parts[0]}.{parts[1]}"]
            # Avoid recording pure attribute method noise like d.get / s.strip on builtins?
            # We filter well-known trivial container/string methods in resolver instead.
            self.calls.append(
                ExtractedCall(
                    raw_callee=raw,
                    line=getattr(node, "lineno", 0),
                    awaited=self._awaited_depth > 0,
                    in_loop=self._loop_depth > 0,
                    in_try=self._try_depth > 0,
                    in_branch=self._branch_depth > 0,
                    receiver_type_hint=hint,
                )
            )
        # Walk arguments and chained calls too
        self.generic_visit(node)


_TRIVIAL_METHODS = {
    "append", "extend", "pop", "get", "items", "keys", "values", "update", "setdefault",
    "strip", "lstrip", "rstrip", "lower", "upper", "split", "splitlines", "join", "replace",
    "startswith", "endswith", "encode", "decode", "format", "add", "discard", "clear", "copy",
    "sort", "reverse", "count", "index", "find", "rfind", "isdigit", "isalpha", "isalnum",
    "model_dump", "model_dump_json", "model_validate", "dict", "json", "parse",
    "debug", "info", "warning", "warn", "error", "exception", "critical", "log",
    "match", "search", "sub", "findall", "finditer", "group", "groups",
    "exists", "is_file", "is_dir", "mkdir", "resolve", "relative_to", "read_text", "write_text",
}


class PythonASTAdapter(LanguageAdapter):
    """Static Python AST parser and cross-file call graph resolver."""

    language = "python"
    extensions = (".py",)

    def parse_file(
        self,
        abs_path: Path,
        rel_posix: str,
        defaults: dict[str, Any],
        layer_rules: list[dict[str, str]],
        entry_point_decorators: list[str],
    ) -> ExtractedFile:
        source = abs_path.read_text(encoding="utf-8", errors="replace")
        source_lines = source.splitlines()
        line_count = len(source_lines)
        ef = ExtractedFile(path=rel_posix, language=self.language, lines=line_count)

        try:
            tree = ast.parse(source, filename=rel_posix)
        except SyntaxError as exc:
            ef.parse_error = f"SyntaxError at line {exc.lineno}: {exc.msg}"
            return ef

        # File-level docstring & metadata
        raw_mod_doc = ast.get_docstring(tree, clean=True)
        file_comment_meta = parse_file_comment_meta(source_lines)
        parsed_mod = parse_docstring_and_meta(raw_mod_doc, file_comment_meta)
        ef.docstring = parsed_mod.clean_doc
        ef.has_docstring = bool(parsed_mod.clean_doc)
        ef.has_meta = parsed_mod.has_meta
        ef.meta_location = parsed_mod.meta_location
        ef.meta_errors = parsed_mod.errors
        ef.meta = resolve_metadata(parsed_mod, rel_posix, defaults, layer_rules)

        # Imports map
        current_module = _module_name_from_path(rel_posix)
        is_pkg_init = rel_posix.endswith("/__init__.py") or rel_posix == "__init__.py"
        for node in tree.body:
            if isinstance(node, ast.Import):
                for alias in node.names:
                    local = alias.asname or alias.name.split(".")[0]
                    target = alias.name if alias.asname else alias.name.split(".")[0]
                    ef.imports[local] = target
            elif isinstance(node, ast.ImportFrom):
                base_mod = (
                    _resolve_relative_import(current_module, is_pkg_init, node.level, node.module)
                    if node.level > 0
                    else (node.module or "")
                )
                for alias in node.names:
                    if alias.name == "*":
                        continue
                    local = alias.asname or alias.name
                    ef.imports[local] = f"{base_mod}.{alias.name}" if base_mod else alias.name
            elif isinstance(node, ast.Assign):
                for target in node.targets:
                    if isinstance(target, ast.Name) and target.id == "__all__":
                        if isinstance(node.value, (ast.List, ast.Tuple)):
                            for elt in node.value.elts:
                                if isinstance(elt, ast.Constant) and isinstance(elt.value, str):
                                    ef.exports.append(elt.value)

        entry_dec_set = {d.strip() for d in entry_point_decorators}

        def extract_fn(
            node: ast.FunctionDef | ast.AsyncFunctionDef,
            parent_class: str | None,
            qual_prefix: str,
        ) -> ExtractedSymbol:
            decorators = [_decorator_label(d) for d in node.decorator_list]
            # Distinguish @prop.setter / @prop.deleter so they never collide with the @property getter ID
            suffix = ""
            for d in decorators:
                base = d.split("(", 1)[0]
                if base.endswith(".setter"):
                    suffix = ".setter"
                    break
                if base.endswith(".deleter"):
                    suffix = ".deleter"
                    break
            qualname = f"{qual_prefix}.{node.name}{suffix}" if qual_prefix else f"{node.name}{suffix}"
            sym_id = f"{rel_posix}::{qualname}"
            kind = (
                ("async_method" if isinstance(node, ast.AsyncFunctionDef) else "method")
                if parent_class
                else ("async_function" if isinstance(node, ast.AsyncFunctionDef) else "function")
            )
            is_ep = False
            ep_label: str | None = None
            for d in decorators:
                base = d.split("(", 1)[0]
                if base in entry_dec_set:
                    is_ep = True
                    ep_label = d
                    break

            raw_doc = ast.get_docstring(node, clean=True)
            comment_meta = parse_comment_meta_lines(source_lines, node.lineno)
            parsed = parse_docstring_and_meta(raw_doc, comment_meta)

            inferred_role = "entrypoint" if is_ep else None
            inferred_priority = "critical" if is_ep else None

            collector = _CallCollector(parent_class)
            collector.visit(node)

            # Deduplicate identical callee+line inside same symbol
            seen_calls: set[tuple[str, int]] = set()
            deduped_calls: list[ExtractedCall] = []
            for c in collector.calls:
                key = (c.raw_callee, c.line)
                if key not in seen_calls:
                    seen_calls.add(key)
                    deduped_calls.append(c)

            return ExtractedSymbol(
                id=sym_id,
                name=node.name,
                qualname=qualname,
                kind=kind,
                file_path=rel_posix,
                line=node.lineno,
                end_line=getattr(node, "end_lineno", node.lineno) or node.lineno,
                signature=_format_signature(node),
                parent_class=parent_class,
                decorators=decorators,
                docstring=parsed.clean_doc,
                has_docstring=bool(parsed.clean_doc),
                has_meta=parsed.has_meta,
                meta_location=parsed.meta_location,
                meta=resolve_metadata(
                    parsed,
                    rel_posix,
                    defaults,
                    layer_rules,
                    inferred_role=inferred_role,
                    inferred_priority=inferred_priority,
                ),
                meta_errors=parsed.errors,
                is_entrypoint=is_ep,
                entrypoint_label=ep_label,
                calls=deduped_calls,
            )

        def walk_body(body: list[ast.stmt], parent_class: str | None = None, qual_prefix: str = "") -> None:
            for node in body:
                if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                    # Skip typing @overload stub declarations — only index the real implementation
                    dec_names = {_decorator_label(d).split("(", 1)[0] for d in node.decorator_list}
                    if "overload" in dec_names or "typing.overload" in dec_names:
                        continue
                    sym = extract_fn(node, parent_class, qual_prefix)
                    ef.symbols.append(sym)
                elif isinstance(node, ast.ClassDef):
                    qualname = f"{qual_prefix}.{node.name}" if qual_prefix else node.name
                    sym_id = f"{rel_posix}::{qualname}"
                    bases = [ast.unparse(b) for b in node.bases]
                    base_str = f"({', '.join(bases)})" if bases else ""
                    decorators = [_decorator_label(d) for d in node.decorator_list]
                    raw_doc = ast.get_docstring(node, clean=True)
                    comment_meta = parse_comment_meta_lines(source_lines, node.lineno)
                    parsed = parse_docstring_and_meta(raw_doc, comment_meta)
                    is_model = any(b in {"BaseModel", "TypedDict", "NamedTuple"} for b in bases) or any(
                        "dataclass" in d for d in decorators
                    )
                    inferred_role = "model" if is_model else None

                    ef.symbols.append(
                        ExtractedSymbol(
                            id=sym_id,
                            name=node.name,
                            qualname=qualname,
                            kind="class",
                            file_path=rel_posix,
                            line=node.lineno,
                            end_line=getattr(node, "end_lineno", node.lineno) or node.lineno,
                            signature=f"class {node.name}{base_str}",
                            parent_class=parent_class,
                            decorators=decorators,
                            docstring=parsed.clean_doc,
                            has_docstring=bool(parsed.clean_doc),
                            has_meta=parsed.has_meta,
                            meta_location=parsed.meta_location,
                            meta=resolve_metadata(
                                parsed,
                                rel_posix,
                                defaults,
                                layer_rules,
                                inferred_role=inferred_role,
                            ),
                            meta_errors=parsed.errors,
                        )
                    )
                    walk_body(node.body, parent_class=node.name, qual_prefix=qualname)

        walk_body(tree.body)

        # Fallback exports list when __all__ is absent
        if not ef.exports:
            ef.exports = [
                s.name
                for s in ef.symbols
                if s.parent_class is None and not s.name.startswith("_")
            ]

        return ef

    def resolve_graph(
        self,
        files: list[ExtractedFile],
    ) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
        """Resolve call edges across scanned files and collect external boundary nodes."""
        mod_to_file: dict[str, ExtractedFile] = {}
        file_sym_by_qual: dict[str, dict[str, ExtractedSymbol]] = {}
        fq_to_sym_id: dict[str, str] = {}

        for ef in files:
            mod_name = _module_name_from_path(ef.path)
            if mod_name:
                mod_to_file[mod_name] = ef
            sym_map: dict[str, ExtractedSymbol] = {}
            for s in ef.symbols:
                sym_map[s.qualname] = s
                if mod_name:
                    fq_to_sym_id[f"{mod_name}.{s.qualname}"] = s.id
            file_sym_by_qual[ef.path] = sym_map

        # Resolve package re-exports (e.g. from browser_use.chat_engine import ChatProfiler)
        def resolve_reexport(target_fq: str, depth: int = 0) -> str | None:
            if depth > 4:
                return None
            if target_fq in fq_to_sym_id:
                return fq_to_sym_id[target_fq]
            parts = target_fq.split(".")
            for cut in range(len(parts) - 1, 0, -1):
                mod_candidate = ".".join(parts[:cut])
                attr = ".".join(parts[cut:])
                ef = mod_to_file.get(mod_candidate)
                if ef:
                    if attr in file_sym_by_qual[ef.path]:
                        return file_sym_by_qual[ef.path][attr].id
                    imp_target = ef.imports.get(attr.split(".")[0])
                    if imp_target:
                        rest = attr.split(".")[1:]
                        next_fq = f"{imp_target}.{'.'.join(rest)}" if rest else imp_target
                        return resolve_reexport(next_fq, depth + 1)
            return None

        edges: list[dict[str, Any]] = []
        external_nodes: dict[str, dict[str, Any]] = {}
        seen_edges: set[tuple[str, str, int]] = set()

        def ensure_external(ext_name: str, module_hint: str | None = None) -> str:
            ext_id = f"ext::{ext_name}"
            if ext_id not in external_nodes:
                external_nodes[ext_id] = {
                    "id": ext_id,
                    "name": ext_name,
                    "module": module_hint or ext_name.split(".")[0],
                    "is_external": True,
                }
            return ext_id

        for ef in files:
            local_syms = file_sym_by_qual[ef.path]
            for sym in ef.symbols:
                for call in sym.calls:
                    raw = call.raw_callee
                    parts = raw.split(".")
                    leaf = parts[-1]
                    target_id: str | None = None
                    resolution = "external"

                    # 1. Skip obvious trivial stdlib/container/logger calls when dotted
                    if len(parts) >= 2 and leaf in _TRIVIAL_METHODS and parts[0] not in ef.imports:
                        continue
                    if parts[0] in {"logger", "logging", "log"}:
                        continue

                    # 2. Same-class method: self.foo() / cls.foo()
                    if len(parts) >= 2 and parts[0] in {"self", "cls"} and sym.parent_class:
                        cand = f"{sym.parent_class}.{parts[1]}"
                        if cand in local_syms:
                            target_id = local_syms[cand].id
                            resolution = "self"
                        elif call.receiver_type_hint and len(parts) == 3:
                            hint_base = call.receiver_type_hint.split(".")[-1]
                            if f"{hint_base}.{parts[2]}" in local_syms:
                                target_id = local_syms[f"{hint_base}.{parts[2]}"].id
                                resolution = "hint"

                    # 3. Same-file direct symbol (function, class, or Class.method)
                    if not target_id:
                        if raw in local_syms:
                            target_id = local_syms[raw].id
                            resolution = "local"
                        elif len(parts) >= 2 and f"{parts[0]}.{parts[1]}" in local_syms:
                            target_id = local_syms[f"{parts[0]}.{parts[1]}"].id
                            resolution = "local"

                    # 4. Imported symbol or aliased module call
                    if not target_id and parts[0] in ef.imports:
                        imp_fq = ef.imports[parts[0]]
                        candidate_fq = f"{imp_fq}.{'.'.join(parts[1:])}" if len(parts) > 1 else imp_fq
                        resolved = resolve_reexport(candidate_fq)
                        if resolved:
                            target_id = resolved
                            resolution = "import"
                        else:
                            # Skip noisy external stdlib/pydantic/fastapi helper calls? Keep meaningful external calls!
                            if leaf in _TRIVIAL_METHODS:
                                continue
                            target_id = ensure_external(candidate_fq, imp_fq.split(".")[0])
                            resolution = "external"

                    # 5. Constructor/variable type hint (e.g. profiler = ChatProfiler(); profiler.run())
                    if not target_id and call.receiver_type_hint and len(parts) == 2:
                        hint_name = call.receiver_type_hint
                        if f"{hint_name}.{parts[1]}" in local_syms:
                            target_id = local_syms[f"{hint_name}.{parts[1]}"].id
                            resolution = "hint"
                        elif hint_name.split(".")[0] in ef.imports:
                            imp_fq = ef.imports[hint_name.split(".")[0]]
                            rest = hint_name.split(".")[1:] + [parts[1]]
                            candidate_fq = f"{imp_fq}.{'.'.join(rest)}"
                            resolved = resolve_reexport(candidate_fq)
                            if resolved:
                                target_id = resolved
                                resolution = "hint"
                            else:
                                if leaf in _TRIVIAL_METHODS:
                                    continue
                                target_id = ensure_external(candidate_fq, imp_fq.split(".")[0])
                                resolution = "external"

                    # 6. Drop unresolved local variable method noise (e.g., foo.bar() where foo is unknown param)
                    if not target_id:
                        continue

                    edge_key = (sym.id, target_id, call.line)
                    if edge_key in seen_edges:
                        continue
                    seen_edges.add(edge_key)
                    edges.append(
                        {
                            "from": sym.id,
                            "to": target_id,
                            "line": call.line,
                            "awaited": call.awaited,
                            "in_loop": call.in_loop,
                            "in_try": call.in_try,
                            "in_branch": call.in_branch,
                            "resolution": resolution,
                        }
                    )

        return edges, list(external_nodes.values())
