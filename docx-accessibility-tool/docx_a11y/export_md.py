"""Markdown exports.

* GOV.UK  - Govspeak (the Markdown used by GOV.UK Whitehall/Mainstream publishing):
            headings start at ## (the page title is entered separately), no bold or italics,
            images referenced as [Image: file.png] (upload them as attachments with their alt
            text), charts as a data table followed by {barchart} where possible.
* gov.scot - CommonMark / GitHub-flavoured Markdown with YAML front matter, headings from ##,
            images inline with alt text, charts as image + data table.

Both include every block: headings, paragraphs, lists, tables, images, charts, SmartArt text,
text boxes and footnotes.
"""
from __future__ import annotations

import csv
import io
import os
import re
import zipfile

from .charts import data_rows, ensure_rendered
from .extract import html_level
from .model import Chart, Heading, Image, ListItem, Paragraph, SmartArt, Table, TextBox

GOVUK, SCOTGOV = "govuk", "scotgov"


class MdCtx:
    def __init__(self, model, flavour):
        self.model = model
        self.flavour = flavour
        self.notes = []
        self.images = []
        self.warnings = []

    def note(self, key):
        if key not in self.notes:
            self.notes.append(key)
        return self.notes.index(key) + 1


def _escape(text):
    text = text.replace("\\", "\\\\")
    text = re.sub(r"([*_`\[\]<>])", r"\\\1", text)
    text = re.sub(r"^(\s*)([#>+\-]|\d+\.)(\s)", r"\1\\\2\3", text)  # don't start blocks accidentally
    return text


def spans_md(spans, ctx, in_table=False, heading=False):
    out = []
    keep_bold = ctx.flavour == SCOTGOV and not heading
    for s in spans:
        if s.footnote:
            out.append(f"[^{ctx.note(s.footnote)}]")
            continue
        raw = s.text.replace("\t", " ")
        if in_table:
            raw = raw.replace("\n", " ")
        t = _escape(raw).replace("|", "\\|" if in_table else "|")
        t = t.replace("\n", "  \n") if not in_table else t
        if keep_bold and s.bold and t.strip():
            lead, core, trail = re.match(r"^(\s*)(.*?)(\s*)$", t, re.S).groups()
            t = f"{lead}**{core}**{trail}"
        if s.link and t.strip():
            lead, core, trail = re.match(r"^(\s*)(.*?)(\s*)$", t, re.S).groups()
            url = s.link.replace(" ", "%20").replace(")", "%29")
            t = f"{lead}[{core}]({url}){trail}"
        out.append(t)
    text = "".join(out)
    text = re.sub(r"\*\*\*\*", "", text)
    text = re.sub(r"\]\(([^)]+)\)\[", r"](\1) [", text)
    return text.strip()


def _cell_text(cell, ctx):
    parts = []
    for b in cell.blocks:
        if isinstance(b, Paragraph):
            t = spans_md(b.spans, ctx, in_table=True)
            if t:
                parts.append(("- " if isinstance(b, ListItem) else "") + t)
        elif isinstance(b, Image):
            _register_image(b, ctx)
            parts.append(f"[Image: {b.filename}]" if ctx.flavour == GOVUK else f"![{_alt(b)}](images/{b.filename})")
        elif isinstance(b, Table):
            ctx.warnings.append(f"{b.id}: nested table flattened into text")
            parts.append(" ; ".join(c.plain_text() for r in b.rows for c in r))
    sep = "; " if ctx.flavour == GOVUK else "<br>"
    return sep.join(parts)


def table_md(t, ctx, caption=None):
    n = t.n_cols
    if not t.rows:
        return ""
    grid = []
    pending = {}  # (row, col) -> text for rowspans
    for r_i, row in enumerate(t.rows):
        line = []
        col = 0
        cells = iter(row)
        while col < n:
            if (r_i, col) in pending:
                line.append(pending.pop((r_i, col)))
                col += 1
                continue
            cell = next(cells, None)
            if cell is None:
                line.append("")
                col += 1
                continue
            text = _cell_text(cell, ctx)
            line.append(text)
            for extra in range(1, cell.colspan):
                line.append("")
            for down in range(1, cell.rowspan):
                for c in range(cell.colspan):
                    pending[(r_i + down, col + c)] = ""
            col += cell.colspan
        grid.append(line)
    if t.has_merged:
        ctx.warnings.append(f"{t.id}: merged cells were split; check the Markdown table reads correctly")
    header = grid[0] if t.header_rows else [f"Column {i + 1}" for i in range(n)]
    body = grid[max(t.header_rows, 1):] if t.header_rows else grid
    if t.header_rows > 1:
        body = grid[1:]
    lines = []
    cap = caption if caption is not None else t.caption
    if cap:
        lines.append(_escape(cap) if ctx.flavour == GOVUK else f"**{_escape(cap)}**")
        lines.append("")
    lines.append("| " + " | ".join(h or " " for h in header) + " |")
    lines.append("|" + "|".join(["---"] * n) + "|")
    for row in body:
        lines.append("| " + " | ".join(c or " " for c in row) + " |")
    return "\n".join(lines)


def _alt(img):
    return (img.alt or "").replace("[", "(").replace("]", ")").replace("\n", " ").strip()


def _register_image(img, ctx):
    if isinstance(img, Chart):
        ensure_rendered(img)
    if not any(i is img for i in ctx.images) and img.data:
        ctx.images.append(img)


def image_md(img, ctx):
    _register_image(img, ctx)
    out = []
    if ctx.flavour == GOVUK:
        if isinstance(img, Chart) and img.series and img.chart_type in ("bar", "column") and len(img.series) <= 6:
            header, rows = data_rows(img)
            cap = img.chart_title or img.caption or "Chart data"
            out.append(_escape(cap))
            out.append("")
            out.append("| " + " | ".join(_escape(h) for h in header) + " |")
            out.append("|" + "|".join(["---"] * len(header)) + "|")
            for r in rows:
                out.append("| " + " | ".join(_escape(v) for v in r) + " |")
            opts = " stacked" if getattr(img, "stacked", False) else ""
            out.append("{barchart%s}" % opts)
            ctx.warnings.append(f"{img.id}: rendered with Govspeak {{barchart}}; the PNG is also provided "
                                "if you prefer to upload an image")
            return "\n".join(out)
        out.append(f"[Image: {img.filename}]")
        if img.caption:
            out += ["", _escape(img.caption)]
    else:
        out.append(f"![{_alt(img)}](images/{img.filename})")
        if img.caption:
            out += ["", f"*{_escape(img.caption)}*"]
    if isinstance(img, Chart) and img.series:
        header, rows = data_rows(img)
        out.append("")
        cap = f"Data for chart: {img.chart_title or img.caption or img.id}"
        out.append(_escape(cap) if ctx.flavour == GOVUK else f"**{_escape(cap)}**")
        out.append("")
        out.append("| " + " | ".join(_escape(h) for h in header) + " |")
        out.append("|" + "|".join(["---"] * len(header)) + "|")
        for r in rows:
            out.append("| " + " | ".join(_escape(v) for v in r) + " |")
    if isinstance(img, SmartArt) and img.texts:
        out.append("")
        out += [f"- {_escape(t)}" for t in img.texts]
    return "\n".join(out)


def blocks_md(blocks, ctx):
    out = []
    model = ctx.model
    max_level = 4 if ctx.flavour == GOVUK else 6
    prev_list = False
    prev_key = None
    list_counters = {}
    for b in blocks:
        if isinstance(b, ListItem):
            indent = ""
            # nested indentation: 2 spaces for bullets, 3 for numbers, per level
            for lvl in range(b.level):
                indent += "   " if list_counters.get(("ordered", lvl)) else "  "
            if b.ordered:
                key = (b.num_id, b.level)
                list_counters[key] = list_counters.get(key, 0) + 1 if prev_list else 1
                list_counters[("ordered", b.level)] = True
                marker = f"{list_counters[key]}."
            else:
                list_counters[("ordered", b.level)] = False
                marker = "-"
            line = f"{indent}{marker} {spans_md(b.spans, ctx)}"
            list_key = (b.ordered, b.num_id)
            if (not prev_list and out) or (prev_list and b.level == 0 and list_key != prev_key):
                out.append("")
            if b.level == 0:
                prev_key = list_key
            out.append(line)
            prev_list = True
            continue
        if prev_list:
            list_counters = {}
            prev_list = False
        if isinstance(b, Heading):
            if b is model.title_block:
                continue
            text = spans_md(b.spans, ctx, heading=True)
            if not text:
                continue
            lvl = max(2, html_level(model, b))
            if lvl > max_level:
                ctx.warnings.append(f"Heading “{text[:40]}” was level {lvl}; GOV.UK supports up to H4 so it was set to H4")
                lvl = max_level
            out += ["", "#" * lvl + " " + text]
        elif isinstance(b, Paragraph):
            text = spans_md(b.spans, ctx)
            if text:
                out += ["", text]
        elif isinstance(b, Image):
            out += ["", image_md(b, ctx)]
        elif isinstance(b, Table):
            out += ["", table_md(b, ctx)]
        elif isinstance(b, TextBox):
            inner = blocks_md(b.blocks, ctx).strip()
            if ctx.flavour == GOVUK:
                out += ["", "^" + inner.replace("\n\n", " ") + "^"] if "\n" not in inner.strip() or len(inner) < 300 else ["", inner]
            else:
                out += ["", "\n".join("> " + l if l else ">" for l in inner.splitlines())]
    return "\n".join(out)


def render(model, flavour):
    ctx = MdCtx(model, flavour)
    body = blocks_md(model.blocks, ctx).strip()
    notes = []
    i = 0
    while i < len(ctx.notes):
        key = ctx.notes[i]
        text = " ".join(blocks_md(model.footnotes.get(key, []), ctx).split("\n\n")).strip()
        notes.append(f"[^{i + 1}]: {text.strip()}")
        i += 1
    title = model.title or (model.title_block.plain_text().strip() if model.title_block is not None else "")
    parts = []
    if flavour == SCOTGOV:
        fm = ["---", f'title: "{title.replace(chr(34), chr(39))}"', f"language: {model.language or 'en-GB'}"]
        if model.subject:
            fm.append(f'summary: "{model.subject.replace(chr(34), chr(39))}"')
        if model.author and model.author != "python-docx":
            fm.append(f'author: "{model.author.replace(chr(34), chr(39))}"')
        fm.append("---")
        parts.append("\n".join(fm))
    parts.append(body)
    if notes:
        parts.append("\n".join(notes))
    md = "\n\n".join(p for p in parts if p).strip() + "\n"
    md = re.sub(r"\n{3,}", "\n\n", md)
    return md, ctx


def _slug(text):
    s = re.sub(r"[^a-z0-9]+", "-", (text or "document").lower()).strip("-")
    return s[:60] or "document"


def build_package(model, flavour):
    """Return (zip_bytes, markdown_text, ctx)."""
    md, ctx = render(model, flavour)
    title = model.title or (model.title_block.plain_text().strip() if model.title_block is not None else model.source_name)
    slug = _slug(title)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr(f"{slug}.md", md)
        alt_csv = io.StringIO()
        w = csv.writer(alt_csv)
        w.writerow(["file", "alt_text", "caption", "type"])
        for img in ctx.images:
            z.writestr(f"images/{img.filename}", img.data)
            w.writerow([img.filename, img.alt, img.caption, img.kind])
        z.writestr("images/alt-text.csv", alt_csv.getvalue())
        z.writestr("PUBLISHING-NOTES.md", publishing_notes(model, flavour, ctx, title, slug))
    return buf.getvalue(), md, ctx


def publishing_notes(model, flavour, ctx, title, slug):
    lines = [f"# Publishing notes: {title}", ""]
    if flavour == GOVUK:
        lines += [
            "Format: Govspeak (GOV.UK Markdown).", "",
            "1. Enter the title in the Title field. The body starts at H2 (`##`), as GOV.UK requires.",
            f"2. Paste `{slug}.md` into the Body field.",
            "3. Upload each file in `images/` and enter its alt text from `images/alt-text.csv` "
            "(every image has alt text). The `[Image: file.png]` markers show where each image goes.",
            "4. Bold and italics have been removed, in line with the GOV.UK style guide.",
            "5. Use Preview to check tables, footnotes and any `{barchart}` blocks.",
        ]
    else:
        lines += [
            "Format: CommonMark / GitHub-flavoured Markdown with YAML front matter.", "",
            "1. The title and language are in the front matter. Body headings start at H2 (`##`).",
            f"2. Copy the body of `{slug}.md` into the gov.scot publishing system, or use it as the source for "
            "an HTML publication.",
            "3. Upload the files in `images/` and keep the alt text supplied inline and in `images/alt-text.csv`.",
            "4. Charts are provided as an image plus a data table.",
        ]
    if ctx.warnings:
        lines += ["", "## Check these", ""] + [f"- {w}" for w in dict.fromkeys(ctx.warnings)]
    return "\n".join(lines) + "\n"


def write_package(model, flavour, out_dir):
    data, md, ctx = build_package(model, flavour)
    os.makedirs(out_dir, exist_ok=True)
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        z.extractall(out_dir)
    return md, ctx
