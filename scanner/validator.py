"""Docstring & @meta validator for callmark.

Audits every scanned file, class, and function/method and reports:
- Files missing module docstring, missing @meta, or having malformed @meta
- Symbols missing both docstring and @meta
- Symbols with docstring only (missing @meta)
- Symbols with @meta only (missing docstring)
- Malformed @meta values
- Per-file breakdown and overall coverage percentages

Can be invoked standalone via CLI or automatically at the end of every sync.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys
from typing import Any

if __package__ in {None, ""}:
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from scanner.adapters.base import ExtractedFile


def build_validation_report(files: list[ExtractedFile], target_file: str | None = None) -> dict[str, Any]:
    """Compute a detailed validation summary across extracted files."""
    scoped = [f for f in files if (target_file is None or f.path == target_file)]

    files_missing_doc: list[str] = []
    files_missing_meta: list[str] = []
    files_missing_both: list[str] = []
    malformed: list[dict[str, Any]] = []

    sym_missing_both: list[dict[str, Any]] = []
    sym_docstring_only: list[dict[str, Any]] = []
    sym_meta_only: list[dict[str, Any]] = []
    sym_complete: list[dict[str, Any]] = []

    per_file: list[dict[str, Any]] = []

    for ef in scoped:
        f_doc = ef.has_docstring
        f_meta = ef.has_meta
        if not f_doc and not f_meta:
            files_missing_both.append(ef.path)
        elif not f_doc:
            files_missing_doc.append(ef.path)
        elif not f_meta:
            files_missing_meta.append(ef.path)

        for err in ef.meta_errors:
            malformed.append({"file": ef.path, "symbol": None, "line": 1, "error": err})

        f_missing_both = 0
        f_doc_only = 0
        f_meta_only = 0
        f_complete = 0
        f_issues: list[dict[str, Any]] = []

        for s in ef.symbols:
            entry = {
                "id": s.id,
                "file": ef.path,
                "qualname": s.qualname,
                "kind": s.kind,
                "line": s.line,
                "is_entrypoint": s.is_entrypoint,
            }
            for err in s.meta_errors:
                malformed.append({"file": ef.path, "symbol": s.qualname, "line": s.line, "error": err})

            if s.has_docstring and s.has_meta:
                sym_complete.append(entry)
                f_complete += 1
            elif s.has_docstring and not s.has_meta:
                sym_docstring_only.append(entry)
                f_doc_only += 1
                f_issues.append({**entry, "status": "docstring_only"})
            elif not s.has_docstring and s.has_meta:
                sym_meta_only.append(entry)
                f_meta_only += 1
                f_issues.append({**entry, "status": "meta_only"})
            else:
                sym_missing_both.append(entry)
                f_missing_both += 1
                f_issues.append({**entry, "status": "missing_both"})

        sym_total = len(ef.symbols)
        per_file.append({
            "path": ef.path,
            "lines": ef.lines,
            "module_has_docstring": f_doc,
            "module_has_meta": f_meta,
            "parse_error": ef.parse_error,
            "symbols_total": sym_total,
            "complete": f_complete,
            "docstring_only": f_doc_only,
            "meta_only": f_meta_only,
            "missing_both": f_missing_both,
            "doc_coverage_pct": round(((f_complete + f_doc_only) / sym_total) * 100, 1) if sym_total else 100.0,
            "meta_coverage_pct": round(((f_complete + f_meta_only) / sym_total) * 100, 1) if sym_total else 100.0,
            "issues": f_issues,
            "malformed": [m for m in malformed if m["file"] == ef.path],
        })

    # Sort worst-coverage files first so developers know where to start
    per_file.sort(key=lambda r: (r["missing_both"] * 2 + r["docstring_only"] + r["meta_only"], r["lines"]), reverse=True)

    total_files = len(scoped)
    total_syms = len(sym_complete) + len(sym_docstring_only) + len(sym_meta_only) + len(sym_missing_both)
    files_with_doc = total_files - len(files_missing_both) - len(files_missing_doc)
    files_with_meta = total_files - len(files_missing_both) - len(files_missing_meta)
    syms_with_doc = len(sym_complete) + len(sym_docstring_only)
    syms_with_meta = len(sym_complete) + len(sym_meta_only)

    return {
        "summary": {
            "files_total": total_files,
            "files_with_docstring": files_with_doc,
            "files_with_meta": files_with_meta,
            "files_missing_both": len(files_missing_both),
            "files_missing_docstring_only": len(files_missing_doc),
            "files_missing_meta_only": len(files_missing_meta),
            "symbols_total": total_syms,
            "symbols_complete": len(sym_complete),
            "symbols_docstring_only": len(sym_docstring_only),
            "symbols_meta_only": len(sym_meta_only),
            "symbols_missing_both": len(sym_missing_both),
            "malformed_count": len(malformed),
            "file_doc_coverage_pct": round((files_with_doc / total_files) * 100, 1) if total_files else 100.0,
            "file_meta_coverage_pct": round((files_with_meta / total_files) * 100, 1) if total_files else 100.0,
            "symbol_doc_coverage_pct": round((syms_with_doc / total_syms) * 100, 1) if total_syms else 100.0,
            "symbol_meta_coverage_pct": round((syms_with_meta / total_syms) * 100, 1) if total_syms else 100.0,
        },
        "files_missing_both": files_missing_both,
        "files_missing_docstring_only": files_missing_doc,
        "files_missing_meta_only": files_missing_meta,
        "symbols_missing_both": sym_missing_both,
        "symbols_docstring_only": sym_docstring_only,
        "symbols_meta_only": sym_meta_only,
        "malformed": malformed,
        "per_file": per_file,
    }


def format_validation_summary(report: dict[str, Any], limit: int = 12) -> str:
    """Render a crisp, human-readable CLI summary of the validation report."""
    s = report["summary"]
    lines = [
        "=== callmark Validation Summary ===",
        f"Files:   {s['files_total']} total | docstring: {s['files_with_docstring']} ({s['file_doc_coverage_pct']}%) | @meta: {s['files_with_meta']} ({s['file_meta_coverage_pct']}%)",
        f"Symbols: {s['symbols_total']} total | docstring: {s['symbols_complete'] + s['symbols_docstring_only']} ({s['symbol_doc_coverage_pct']}%) | @meta: {s['symbols_complete'] + s['symbols_meta_only']} ({s['symbol_meta_coverage_pct']}%)",
        f"Gaps:    {s['symbols_missing_both']} missing both | {s['symbols_docstring_only']} docstring-only | {s['symbols_meta_only']} meta-only | {s['malformed_count']} malformed",
    ]
    if report["malformed"]:
        lines.append("\nMalformed @meta:")
        for m in report["malformed"][:limit]:
            who = f"{m['file']}:{m['line']}" + (f" ({m['symbol']})" if m["symbol"] else "")
            lines.append(f"  ! {who} -> {m['error']}")
    if report["files_missing_both"]:
        lines.append(f"\nFiles missing BOTH module docstring & @meta ({len(report['files_missing_both'])}):")
        for p in report["files_missing_both"][:limit]:
            lines.append(f"  - {p}")
    if report["files_missing_meta_only"]:
        lines.append(f"\nFiles with docstring only, missing @meta ({len(report['files_missing_meta_only'])}):")
        for p in report["files_missing_meta_only"][:limit]:
            lines.append(f"  - {p}")
    if report["symbols_missing_both"]:
        lines.append(f"\nSymbols missing BOTH docstring & @meta ({len(report['symbols_missing_both'])} — showing up to {limit}):")
        for sym in report["symbols_missing_both"][:limit]:
            lines.append(f"  - {sym['file']}:{sym['line']} {sym['kind']} {sym['qualname']}")
    if report["symbols_docstring_only"]:
        lines.append(f"\nSymbols with docstring only, missing @meta ({len(report['symbols_docstring_only'])} — showing up to {limit}):")
        for sym in report["symbols_docstring_only"][:limit]:
            lines.append(f"  - {sym['file']}:{sym['line']} {sym['kind']} {sym['qualname']}")
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate docstrings and @meta annotations.")
    parser.add_argument("--config", "-c", default="config.json", help="Path to config.json")
    parser.add_argument("--profile", "-p", default=None, help="Scan profile name from config.json")
    parser.add_argument("--file", "-f", default=None, help="Validate a single relative POSIX file path")
    parser.add_argument("--json", action="store_true", help="Output raw JSON report")
    parser.add_argument("--strict", action="store_true", help="Exit non-zero if malformed or missing docstrings exist")
    args = parser.parse_args()

    from scanner.sync import load_config, scan_repository

    cfg_path = Path(args.config).resolve()
    cfg = load_config(cfg_path)
    extracted, _, _ = scan_repository(cfg, cfg_path.parent, profile_name=args.profile)
    report = build_validation_report(extracted, target_file=args.file)

    if args.json:
        print(json.dumps(report, indent=2))
    else:
        print(format_validation_summary(report))

    if args.strict:
        s = report["summary"]
        if s["malformed_count"] > 0 or s["symbols_missing_both"] > 0 or s["files_missing_both"] > 0:
            return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
