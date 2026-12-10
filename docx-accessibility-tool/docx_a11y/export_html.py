"""Render the document model as clean, semantic HTML (used for the PDF and the preview)."""
from __future__ import annotations

import base64
import html

from .charts import data_rows, ensure_rendered
from .extract import html_level
from .model import Chart, Heading, Image, ListItem, Paragraph, SmartArt, Table, TextBox

esc = html.escape


class NoteCounter:
    def __init__(self):
        self.order = []

    def number(self, key):
        if key not in self.order:
            self.order.append(key)
        return self.order.index(key) + 1


def spans_html(spans, notes, keep_emphasis=True):
    out = []
    for s in spans:
        if s.footnote:
            n = notes.number(s.footnote)
            out.append(f'<a class="fnref" id="fnref-{n}" href="#fn-{n}" aria-describedby="footnotes-label">'
                       f'<sup>[{n}]</sup></a>')
            continue
        t = esc(s.text).replace("\t", " ").replace("\n", "<br>")
        if keep_emphasis:
            if s.bold:
                t = f"<strong>{t}</strong>"
            if s.italic:
                t = f"<em>{t}</em>"
            if s.strike:
                t = f"<del>{t}</del>"
        if s.link:
            t = f'<a href="{esc(s.link, quote=True)}">{t}</a>'
        out.append(t)
    return "".join(out).strip()


def image_src(img):
    data = ensure_rendered(img) if isinstance(img, Chart) else img.data
    if not data:
        return ""
    return f"data:{img.mime};base64,{base64.b64encode(data).decode()}"


def _width_style(img):
    if img.width_emu:
        cm = img.width_emu / 360000
        return f' style="width:{min(cm, 16):.1f}cm"'
    return ""


def table_html(t, ctx):
    out = ['<table>']
    cap = t.caption or ""
    if cap:
        out.append(f"<caption>{esc(cap)}</caption>")
    if t.description:
        out[0] = f'<table aria-describedby="{t.id}-desc">'
    hr = t.header_rows
    for i, row in enumerate(t.rows):
        if i == 0 and hr:
            out.append("<thead>")
        if i == hr:
            out.append("<tbody>")
        out.append("<tr>")
        for cell in row:
            tag = "th" if i < hr else "td"
            attrs = ""
            if cell.colspan > 1:
                attrs += f' colspan="{cell.colspan}"'
            if cell.rowspan > 1:
                attrs += f' rowspan="{cell.rowspan}"'
            if tag == "th":
                attrs += ' scope="colgroup"' if cell.colspan > 1 else ' scope="col"'
            inner = blocks_html(cell.blocks, ctx, in_cell=True)
            out.append(f"<{tag}{attrs}>{inner}</{tag}>")
        out.append("</tr>")
        if i == hr - 1:
            out.append("</thead>")
    if len(t.rows) > hr:
        out.append("</tbody>")
    out.append("</table>")
    if t.description:
        out.append(f'<p id="{t.id}-desc" class="table-desc">{esc(t.description)}</p>')
    return "".join(out)


def chart_table_html(chart):
    header, rows = data_rows(chart)
    cap = f"Data for chart: {chart.chart_title or chart.caption or chart.id}"
    out = [f'<table class="chart-data"><caption>{esc(cap)}</caption><thead><tr>']
    out += [f'<th scope="col">{esc(h)}</th>' for h in header]
    out.append("</tr></thead><tbody>")
    for r in rows:
        out.append(f'<tr><th scope="row">{esc(r[0])}</th>' + "".join(f"<td>{esc(v)}</td>" for v in r[1:]) + "</tr>")
    out.append("</tbody></table>")
    return "".join(out)


def figure_html(img, ctx):
    src = image_src(img)
    cap = img.caption
    parts = ["<figure>"]
    if src:
        parts.append(f'<img src="{src}" alt="{esc(img.alt or "", quote=True)}"{_width_style(img)}>')
    else:
        parts.append(f'<p class="missing">[Image could not be embedded: {esc(img.alt or img.name)}]</p>')
    if cap:
        parts.append(f"<figcaption>{esc(cap)}</figcaption>")
    parts.append("</figure>")
    if isinstance(img, Chart) and img.series:
        parts.append(chart_table_html(img))
    if isinstance(img, SmartArt) and img.texts:
        parts.append("<ul>" + "".join(f"<li>{esc(t)}</li>" for t in img.texts) + "</ul>")
    return "".join(parts)


def blocks_html(blocks, ctx, in_cell=False):
    out = []
    list_stack = []  # [(tag, level)]

    def close_lists(to_level=-1):
        while list_stack and list_stack[-1][1] > to_level:
            tag, _ = list_stack.pop()
            out.append(f"</li></{tag}>")

    for b in blocks:
        if isinstance(b, ListItem):
            tag = "ol" if b.ordered else "ul"
            if list_stack and list_stack[-1][1] == b.level and list_stack[-1][0] != tag:
                close_lists(b.level - 1)
            if not list_stack or list_stack[-1][1] < b.level:
                out.append(f"<{tag}><li>")
                list_stack.append((tag, b.level))
            else:
                close_lists(b.level)
                if list_stack and list_stack[-1][1] == b.level:
                    out.append("</li><li>")
                else:
                    out.append(f"<{tag}><li>")
                    list_stack.append((tag, b.level))
            out.append(spans_html(b.spans, ctx["notes"]))
            continue
        close_lists()
        if isinstance(b, Heading):
            if b is ctx["model"].title_block and ctx.get("skip_title"):
                continue
            text = spans_html(b.spans, ctx["notes"], keep_emphasis=False)
            if not text:
                continue
            if in_cell:
                out.append(f"<p><strong>{text}</strong></p>")
            else:
                lvl = html_level(ctx["model"], b)
                out.append(f"<h{lvl}>{text}</h{lvl}>")
        elif isinstance(b, Paragraph):
            if b.is_caption and not b.plain_text().strip():
                continue
            text = spans_html(b.spans, ctx["notes"])
            if text:
                cls = ' class="caption"' if b.is_caption else ""
                out.append(f"<p{cls}>{text}</p>")
        elif isinstance(b, Image):
            out.append(figure_html(b, ctx))
        elif isinstance(b, Table):
            out.append(table_html(b, ctx))
        elif isinstance(b, TextBox):
            out.append('<div class="textbox">' + blocks_html(b.blocks, ctx) + "</div>")
    close_lists()
    return "\n".join(out)


CSS = """
@page { size: A4; margin: 2.2cm 2cm 2.4cm 2cm;
  @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 10pt "Liberation Sans", Arial, sans-serif; color: #505a5f; } }
html { font-family: "Liberation Sans", Arial, Helvetica, sans-serif; font-size: 12pt; line-height: 1.5; color: #0b0c0c; }
body { margin: 0; }
h1, h2, h3, h4, h5, h6 { line-height: 1.25; margin: 1.2em 0 0.4em; break-after: avoid; font-weight: 700; }
h1 { font-size: 24pt; margin-top: 0; } h2 { font-size: 18pt; } h3 { font-size: 14pt; } h4, h5, h6 { font-size: 12pt; }
p { margin: 0 0 0.75em; text-align: left; orphans: 3; widows: 3; }
a { color: #1d70b8; text-decoration: underline; }
ul, ol { margin: 0 0 0.75em; padding-left: 1.5em; } li { margin-bottom: 0.25em; }
figure { margin: 1em 0; break-inside: avoid; }
img { max-width: 100%; height: auto; }
figcaption, caption, .caption { font-weight: 700; text-align: left; margin: 0.3em 0; caption-side: top; }
table { border-collapse: collapse; width: 100%; margin: 0.5em 0 1.25em; font-size: 11pt; break-inside: auto; }
th, td { border: 1px solid #b1b4b6; padding: 4pt 6pt; text-align: left; vertical-align: top; }
th { background: #f3f2f1; font-weight: 700; }
td p, th p { margin: 0; }
thead { display: table-header-group; }
tr { break-inside: avoid; }
.textbox { border-left: 4px solid #b1b4b6; padding-left: 0.75em; margin: 1em 0; }
.footnotes { border-top: 1px solid #b1b4b6; margin-top: 2em; font-size: 11pt; }
.fnref { text-decoration: none; }
.table-desc { font-size: 11pt; color: #505a5f; }
.meta { color: #505a5f; font-size: 11pt; }
"""


def render(model, embed_css=True, skip_title=False, preview=False):
    notes = NoteCounter()
    ctx = {"model": model, "notes": notes, "skip_title": skip_title}
    title = model.title or (model.title_block.plain_text().strip() if model.title_block is not None else "") \
        or model.source_name.rsplit(".", 1)[0]
    lang = model.language or "en-GB"
    body = []
    if model.title_mode == "injected" and not skip_title:
        body.append(f"<h1>{esc(title)}</h1>")
    body.append(blocks_html(model.blocks, ctx))
    if notes.order:
        body.append('<section class="footnotes" aria-labelledby="footnotes-label">'
                    '<h2 id="footnotes-label">Notes</h2><ol>')
        i = 0
        while i < len(notes.order):  # notes may reference further notes
            key = notes.order[i]
            n = i + 1
            content = blocks_html(model.footnotes.get(key, []), ctx, in_cell=True)
            body.append(f'<li id="fn-{n}">{content} <a href="#fnref-{n}">Back to text for note {n}</a></li>')
            i += 1
        body.append("</ol></section>")
    meta = [f'<meta charset="utf-8">', f"<title>{esc(title)}</title>"]
    if model.author:
        meta.append(f'<meta name="author" content="{esc(model.author, quote=True)}">')
    if model.subject:
        meta.append(f'<meta name="description" content="{esc(model.subject, quote=True)}">')
    meta.append(f'<meta name="generator" content="docx-a11y">')
    style = f"<style>{CSS}</style>" if embed_css else ""
    if preview:
        style += "<style>body{max-width:42em;margin:2em auto;padding:0 1em}</style>"
    return (f'<!DOCTYPE html>\n<html lang="{esc(lang)}">\n<head>{"".join(meta)}{style}</head>\n'
            f"<body>\n<main>\n" + "\n".join(body) + "\n</main>\n</body>\n</html>\n")
