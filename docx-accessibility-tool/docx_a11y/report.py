"""Accessibility report: HTML (self-contained, accessible), JSON and Markdown."""
from __future__ import annotations

import base64
import datetime as dt
import html
import json

from . import checks
from .charts import ensure_rendered
from .extract import iter_all
from .model import Chart, Heading, Image, ListItem, Table

esc = html.escape

SEV_LABEL = {checks.ERROR: "Error", checks.WARNING: "Warning", checks.ADVICE: "Advice"}
MODE_LABEL = {checks.AUTO: "Automatic fix", checks.SUGGESTED: "Suggested fix (one click)",
              checks.INPUT: "Needs your input", checks.MANUAL: "Fix in Word"}


def inventory(model):
    blocks = list(iter_all(model.blocks))
    words = sum(len(b.plain_text().split()) for b in blocks if hasattr(b, "spans"))
    return {
        "words": words,
        "headings": sum(1 for b in blocks if isinstance(b, Heading)),
        "lists": sum(1 for b in blocks if isinstance(b, ListItem)),
        "tables": sum(1 for b in blocks if isinstance(b, Table)),
        "images": sum(1 for b in model.images if b.kind == "image"),
        "charts": sum(1 for b in model.images if b.kind == "chart"),
        "smartart": sum(1 for b in model.images if b.kind == "smartart"),
        "links": sum(1 for b in blocks if hasattr(b, "spans") for s in b.spans if s.link),
        "footnotes": len(model.footnotes),
    }


def score(issues):
    s = checks.summary(issues)
    return max(0, round(100 - s[checks.ERROR] * 6 - s[checks.WARNING] * 2 - s[checks.ADVICE] * 0.5))


def to_json(model, issues, changes=None):
    return json.dumps({
        "document": model.source_name,
        "title": model.title,
        "language": model.language,
        "generated": dt.datetime.now().isoformat(timespec="seconds"),
        "standard": "WCAG 2.2 AA, GOV.UK and gov.scot content guidance",
        "score": score(issues),
        "summary": checks.summary(issues),
        "inventory": inventory(model),
        "issues": [i.to_dict() for i in issues],
        "images": [{"id": i.id, "type": i.kind, "alt": i.alt, "caption": i.caption} for i in model.images],
        "changes": changes or [],
    }, indent=2)


def to_markdown(model, issues, changes=None):
    s = checks.summary(issues)
    lines = [f"# Accessibility report: {model.title or model.source_name}", "",
             f"Score: {score(issues)}/100 — {s['error']} errors, {s['warning']} warnings, {s['advice']} advice", ""]
    for sev in (checks.ERROR, checks.WARNING, checks.ADVICE):
        group = [i for i in issues if i.severity == sev]
        if not group:
            continue
        lines += [f"## {SEV_LABEL[sev]}s ({len(group)})", ""]
        for i in group:
            lines.append(f"- **{i.title}** — {i.location}. {i.message} _({i.wcag})_"
                         + (f" Fix: {i.fix.label}." if i.fix else ""))
        lines.append("")
    if changes:
        lines += ["## Changes made", ""] + [f"- {c}" for c in changes] + [""]
    return "\n".join(lines)


def _thumb(img):
    data = ensure_rendered(img) if isinstance(img, Chart) else img.data
    if not data or img.mime not in ("image/png", "image/jpeg", "image/gif", "image/svg+xml"):
        return ""
    return f"data:{img.mime};base64,{base64.b64encode(data).decode()}"


REPORT_CSS = """
:root{--text:#0b0c0c;--muted:#505a5f;--border:#b1b4b6;--err:#d4351c;--warn:#f47738;--adv:#1d70b8;--ok:#00703c;--focus:#ffdd00}
*{box-sizing:border-box}body{font-family:Arial,Helvetica,sans-serif;font-size:19px;line-height:1.4;color:var(--text);margin:0}
.wrap{max-width:960px;margin:0 auto;padding:24px}h1{font-size:36px;margin:0 0 8px}h2{font-size:27px;margin:40px 0 12px}h3{font-size:21px;margin:0 0 6px}
a{color:#1d70b8}a:focus{outline:3px solid transparent;background:var(--focus);box-shadow:0 -2px var(--focus),0 4px var(--text);text-decoration:none;color:var(--text)}
.meta{color:var(--muted)}.cards{display:flex;flex-wrap:wrap;gap:12px;margin:16px 0}.card{border:1px solid var(--border);border-top:6px solid var(--muted);padding:12px 16px;min-width:150px}
.card strong{display:block;font-size:36px}.card.error{border-top-color:var(--err)}.card.warning{border-top-color:var(--warn)}.card.advice{border-top-color:var(--adv)}.card.score{border-top-color:var(--ok)}
.issue{border:1px solid var(--border);border-left:6px solid var(--muted);padding:12px 16px;margin:0 0 12px}.issue.error{border-left-color:var(--err)}.issue.warning{border-left-color:var(--warn)}.issue.advice{border-left-color:var(--adv)}
.tag{display:inline-block;font-weight:700;font-size:14px;padding:2px 8px;text-transform:uppercase;letter-spacing:.5px;color:#fff;background:var(--muted)}
.tag.error{background:var(--err)}.tag.warning{background:#a64d00}.tag.advice{background:var(--adv)}
.snip{font-family:monospace;background:#f3f2f1;padding:2px 6px;font-size:16px}.small{font-size:16px;color:var(--muted)}
table{border-collapse:collapse;width:100%;font-size:16px}th,td{border-bottom:1px solid var(--border);text-align:left;padding:8px;vertical-align:top}
img.thumb{max-width:160px;max-height:110px;border:1px solid var(--border)}
"""


def to_html(model, issues, changes=None, pdf_checks=None):
    s = checks.summary(issues)
    inv = inventory(model)
    title = f"Accessibility report: {model.title or model.source_name}"
    out = [f'<!DOCTYPE html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
           f"<title>{esc(title)}</title><style>{REPORT_CSS}</style></head><body><main class=\"wrap\">"]
    out.append(f"<h1>{esc(title)}</h1>")
    out.append(f'<p class="meta">File: {esc(model.source_name)} · Checked {dt.datetime.now():%d %B %Y, %H:%M} '
               f"· Standard: WCAG 2.2 AA with GOV.UK and gov.scot content guidance</p>")
    out.append('<div class="cards">'
               f'<div class="card score"><strong>{score(issues)}</strong>Score out of 100</div>'
               f'<div class="card error"><strong>{s["error"]}</strong>Errors</div>'
               f'<div class="card warning"><strong>{s["warning"]}</strong>Warnings</div>'
               f'<div class="card advice"><strong>{s["advice"]}</strong>Advice</div>'
               f'<div class="card"><strong>{s["fixable"]}</strong>Can be fixed with this tool</div></div>')
    if s["export_blockers"]:
        out.append(f'<p><strong>Export blocked:</strong> {s["export_blockers"]} image or chart issue(s) must be fixed '
                   "before the PDF and Markdown can be produced. Every image must have meaningful alt text.</p>")
    out.append("<h2>Contents of the document</h2><table><caption class=\"small\">Everything below is carried into "
               "every export.</caption><thead><tr><th scope=\"col\">Item</th><th scope=\"col\">Count</th></tr></thead><tbody>")
    for k, v in inv.items():
        out.append(f"<tr><th scope=\"row\">{esc(k.capitalize())}</th><td>{v}</td></tr>")
    out.append(f"<tr><th scope=\"row\">Title</th><td>{esc(model.title or 'Not set')}</td></tr>"
               f"<tr><th scope=\"row\">Language</th><td>{esc(model.language or 'Not set')}</td></tr></tbody></table>")

    for sev in (checks.ERROR, checks.WARNING, checks.ADVICE):
        group = [i for i in issues if i.severity == sev]
        out.append(f'<h2 id="{sev}">{SEV_LABEL[sev]}s ({len(group)})</h2>')
        if not group:
            out.append("<p>None found.</p>")
        for i in group:
            out.append(f'<section class="issue {sev}" aria-labelledby="h-{i.id}"><span class="tag {sev}">{SEV_LABEL[sev]}</span>'
                       f'<h3 id="h-{i.id}">{esc(i.title)}</h3><p>{esc(i.message)}</p>'
                       f'<p class="small"><strong>Where:</strong> {esc(i.location)}'
                       + (f' · <span class="snip">{esc(i.snippet)}</span>' if i.snippet else "")
                       + f"<br><strong>Standard:</strong> {esc(i.wcag)}"
                       + (f"<br><strong>How to fix:</strong> {esc(i.fix.label)} ({MODE_LABEL[i.fix.mode]})" if i.fix else "")
                       + f"<br><strong>ID:</strong> {esc(i.id)}</p></section>")

    out.append("<h2>Images and charts</h2>")
    if not model.images:
        out.append("<p>No images.</p>")
    else:
        out.append('<table><thead><tr><th scope="col">Image</th><th scope="col">ID</th><th scope="col">Alt text</th>'
                   '<th scope="col">Caption</th></tr></thead><tbody>')
        for img in model.images:
            src = _thumb(img)
            pic = f'<img class="thumb" src="{src}" alt="">' if src else ""
            alt = esc(img.alt) if img.alt else '<strong style="color:#d4351c">Missing</strong>'
            out.append(f"<tr><td>{pic}</td><td>{esc(img.id)}</td><td>{alt}</td><td>{esc(img.caption)}</td></tr>")
        out.append("</tbody></table>")
    if changes:
        out.append("<h2>Changes made</h2><ul>" + "".join(f"<li>{esc(c)}</li>" for c in changes) + "</ul>")
    if pdf_checks:
        out.append("<h2>PDF checks</h2><ul>" + "".join(
            f"<li>{'Pass' if ok else '<strong>Fail</strong>'}: {esc(msg)}</li>" for ok, msg in pdf_checks) + "</ul>")
    out.append("<h2>What this tool cannot check</h2><ul>"
               "<li>Whether alt text accurately describes each image.</li>"
               "<li>Whether the reading order of a complex layout makes sense.</li>"
               "<li>Whether language is plain and clear for your audience.</li>"
               "<li>Colour contrast inside images and charts you did not create here.</li></ul>"
               "<p>Test the final PDF with a screen reader (NVDA, JAWS or VoiceOver) and a PDF checker such as "
               "PAC or veraPDF before publishing.</p>")
    out.append("</main></body></html>")
    return "".join(out)
