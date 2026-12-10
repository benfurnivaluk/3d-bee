"""Command line interface.

  python -m docx_a11y audit   report.docx [--html r.html] [--json r.json] [--md r.md]
  python -m docx_a11y fix     report.docx -o fixed.docx [--wizard | --auto] [--alt-csv alt.csv] [--answers a.json]
  python -m docx_a11y images  report.docx -o alt.csv      (template for bulk alt text)
  python -m docx_a11y export  fixed.docx -d out/ [--formats pdf,govuk,scotgov,html,report]
  python -m docx_a11y run     report.docx -d out/ [--alt-csv alt.csv] [--wizard]   (fix + export in one go)
  python -m docx_a11y serve   [--port 5000]           (web wizard)
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import textwrap

from . import checks, fixes, pipeline, report
from .extract import load

COLOURS = {checks.ERROR: "\033[31m", checks.WARNING: "\033[33m", checks.ADVICE: "\033[36m"}
RESET = "\033[0m"


def _c(sev, text):
    return f"{COLOURS[sev]}{text}{RESET}" if sys.stdout.isatty() else text


def print_issues(issues):
    s = checks.summary(issues)
    print(f"\nScore {report.score(issues)}/100 — {s['error']} errors, {s['warning']} warnings, "
          f"{s['advice']} advice ({s['auto']} automatic fixes available)\n")
    for i in issues:
        print(_c(i.severity, f"[{i.severity.upper():7}]") + f" {i.title}")
        print(f"          {i.location}" + (f" — “{i.snippet}”" if i.snippet else ""))
        if i.fix:
            print(f"          Fix: {i.fix.label} ({i.fix.mode})   id: {i.id}")


def cmd_audit(a):
    model = load(a.input)
    issues = checks.audit(model)
    print_issues(issues)
    if a.html:
        open(a.html, "w", encoding="utf-8").write(report.to_html(model, issues))
        print(f"\nHTML report: {a.html}")
    if a.json:
        open(a.json, "w", encoding="utf-8").write(report.to_json(model, issues))
        print(f"JSON report: {a.json}")
    if a.md:
        open(a.md, "w", encoding="utf-8").write(report.to_markdown(model, issues))
        print(f"Markdown report: {a.md}")
    return 1 if any(i.severity == checks.ERROR for i in issues) else 0


def _ask(prompt, default=""):
    try:
        val = input(prompt)
    except EOFError:
        return default
    return val.strip() or default


def wizard(model):
    """Step through each issue one by one in the terminal."""
    log, skipped = [], set()
    while True:
        issues = [i for i in checks.audit(model) if i.fix and i.fix.mode != checks.MANUAL and i.id not in skipped]
        if not issues:
            break
        i = issues[0]
        total = len(issues)
        print("\n" + "-" * 72)
        print(_c(i.severity, f"{i.severity.upper()}") + f"  {i.title}   ({total} left)")
        print(textwrap.fill(i.message, 72))
        print(f"Where: {i.location}" + (f"\nText:  “{i.snippet}”" if i.snippet else ""))
        if i.image_id:
            print(f"Image: {i.image_id} (see the images/ folder from `images --dump` to view it)")
        f = i.fix
        if f.suggestion:
            print(f"Suggested: {f.suggestion}")
        if f.choices:
            print("Options: " + ", ".join(f"{v}={l}" for v, l in f.choices))
        prompt = "[Enter] apply suggestion" if f.suggestion else ""
        if f.mode == checks.INPUT or f.choices:
            prompt += (" | type a value" if prompt else "Type a value")
        prompt += " | s = skip | q = finish: "
        ans = _ask(prompt)
        if ans.lower() == "q":
            break
        if ans.lower() == "s":
            skipped.add(i.id)
            continue
        value = ans or f.suggestion or None
        if f.mode == checks.INPUT and not value:
            print("A value is needed. Skipping for now.")
            skipped.add(i.id)
            continue
        try:
            msg = fixes.apply_fix(model, i, value)
            print("✔ " + msg)
            log.append(msg)
            model = fixes._reload(model)
        except fixes.FixError as e:
            print(f"✘ {e}")
            skipped.add(i.id)
    return model, log


def _answers(a):
    answers = {}
    if getattr(a, "answers", None):
        answers.update(json.load(open(a.answers, encoding="utf-8")))
    if getattr(a, "alt_csv", None):
        answers.update(pipeline.read_alt_csv(a.alt_csv))
    if getattr(a, "title", None):
        answers["title"] = a.title
    return answers


def do_fix(a):
    answers = _answers(a)
    log = []
    model, log1 = fixes.fix_all(lambda: load(a.input), answers=answers,
                                accept_suggestions=not a.no_suggestions)
    log += log1
    if a.wizard:
        model, log2 = wizard(model)
        log += log2
    return model, log


def cmd_fix(a):
    model, log = do_fix(a)
    out = a.output or os.path.splitext(a.input)[0] + "-accessible.docx"
    model.doc.save(out)
    print("\n".join("✔ " + l for l in log))
    print(f"\nSaved {out}")
    remaining = checks.audit(load(out))
    print_issues(remaining)
    return 0


def cmd_images(a):
    model = load(a.input)
    csv_text = pipeline.alt_csv_template(model)
    out = a.output or os.path.splitext(a.input)[0] + "-alt-text.csv"
    open(out, "w", encoding="utf-8").write(csv_text)
    if a.dump:
        os.makedirs(a.dump, exist_ok=True)
        from .charts import ensure_rendered

        for img in model.images:
            data = ensure_rendered(img) if img.kind == "chart" else img.data
            if data:
                open(os.path.join(a.dump, img.filename), "wb").write(data)
        print(f"Images written to {a.dump}/")
    print(f"Alt text sheet: {out} — fill in the alt_text column, then run: fix --alt-csv {out}")
    return 0


def _export(model, out_dir, formats):
    os.makedirs(out_dir, exist_ok=True)
    try:
        files, pdf_checks = pipeline.export_all(model, formats)
    except pipeline.ExportBlocked as e:
        print(f"✘ {e}")
        print("Add alt text with: fix --wizard, fix --alt-csv, or the web wizard (serve).")
        return 2
    for name, data in files.items():
        path = os.path.join(out_dir, name)
        if name.endswith(".zip") and not os.environ.get("DOCX_A11Y_KEEP_ZIPS"):
            import io
            import zipfile

            folder = os.path.join(out_dir, name[:-4])
            zipfile.ZipFile(io.BytesIO(data)).extractall(folder)
            print(f"  {folder}/")
        else:
            open(path, "wb").write(data)
            print(f"  {path}")
    if pdf_checks:
        print("\nPDF checks:")
        for ok, msg in pdf_checks:
            print(f"  {'PASS' if ok else 'FAIL'}  {msg}")
    return 0


def cmd_export(a):
    model = load(a.input)
    formats = [f.strip() for f in a.formats.split(",")]
    return _export(model, a.dir, formats)


def cmd_run(a):
    model, log = do_fix(a)
    os.makedirs(a.dir, exist_ok=True)
    stem = os.path.splitext(os.path.basename(a.input))[0]
    fixed = os.path.join(a.dir, f"{stem}-accessible.docx")
    model.doc.save(fixed)
    print("\n".join("✔ " + l for l in log))
    print(f"\nFixed document: {fixed}")
    model = load(fixed)
    model.source_name = os.path.basename(a.input)
    print_issues(checks.audit(model))
    return _export(model, a.dir, ["pdf", "govuk", "scotgov", "html", "report"])


def cmd_serve(a):
    from .web import create_app

    app = create_app()
    print(f"Open http://{a.host}:{a.port}/")
    app.run(host=a.host, port=a.port, debug=False)


def main(argv=None):
    p = argparse.ArgumentParser(prog="docx-a11y", description="Check, fix and export Word documents accessibly.")
    sub = p.add_subparsers(dest="cmd", required=True)

    s = sub.add_parser("audit", help="check a document and write a report")
    s.add_argument("input")
    s.add_argument("--html")
    s.add_argument("--json")
    s.add_argument("--md")
    s.set_defaults(func=cmd_audit)

    def fix_args(s):
        s.add_argument("--wizard", action="store_true", help="step through remaining issues one by one")
        s.add_argument("--alt-csv", help="CSV of id,alt_text (from the images command)")
        s.add_argument("--answers", help="JSON object mapping issue id or image id to a value")
        s.add_argument("--title", help="document title")
        s.add_argument("--no-suggestions", action="store_true",
                       help="only apply fully automatic fixes, not suggested ones")

    s = sub.add_parser("fix", help="fix issues (all at once, or one by one with --wizard)")
    s.add_argument("input")
    s.add_argument("-o", "--output")
    fix_args(s)
    s.set_defaults(func=cmd_fix)

    s = sub.add_parser("images", help="write an alt text spreadsheet for every image and chart")
    s.add_argument("input")
    s.add_argument("-o", "--output")
    s.add_argument("--dump", help="also save the images to this folder")
    s.set_defaults(func=cmd_images)

    s = sub.add_parser("export", help="export accessible PDF, GOV.UK and gov.scot Markdown")
    s.add_argument("input")
    s.add_argument("-d", "--dir", default="export")
    s.add_argument("--formats", default="pdf,govuk,scotgov,html,report")
    s.set_defaults(func=cmd_export)

    s = sub.add_parser("run", help="fix and export in one step")
    s.add_argument("input")
    s.add_argument("-d", "--dir", default="export")
    fix_args(s)
    s.set_defaults(func=cmd_run)

    s = sub.add_parser("serve", help="start the web wizard")
    s.add_argument("--host", default="127.0.0.1")
    s.add_argument("--port", type=int, default=5000)
    s.set_defaults(func=cmd_serve)

    a = p.parse_args(argv)
    return a.func(a) or 0


if __name__ == "__main__":
    sys.exit(main())
