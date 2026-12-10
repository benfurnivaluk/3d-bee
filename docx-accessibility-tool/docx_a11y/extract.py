"""Extract a structured, content-complete model from a .docx file.

Covers: headings, paragraphs, lists, hyperlinks (relationship and field based),
footnotes/endnotes, images (DrawingML and legacy VML), charts (with their data),
SmartArt (text), text boxes, tables (with merged cells and header rows), equations
and content controls.
"""
from __future__ import annotations

import io
import os
import re
import shutil
import subprocess
import tempfile

import docx
from docx.opc.constants import RELATIONSHIP_TYPE as RT
from lxml import etree

from .model import (Cell, Chart, DocModel, Heading, Image, ListItem, Paragraph,
                    Series, SmartArt, Span, Table, TextBox)
from .ooxml import (DECORATIVE_URI, NS, URI_CHART, URI_DIAGRAM, URI_PIC, Numbering,
                    Styles, is_, local, on_off, q, wval)

WEB_MIMES = {"image/png": "png", "image/jpeg": "jpg", "image/gif": "gif"}


class Ctx:
    def __init__(self, doc, model):
        self.doc = doc
        self.model = model
        self.styles = Styles(doc)
        self.numbering = Numbering(doc)
        self.part = doc.part
        self.counters = {"image": 0, "chart": 0, "smartart": 0, "table": 0}
        self.image_cache = {}

    def next_id(self, kind):
        self.counters[kind] += 1
        return f"{kind}-{self.counters[kind]}"


# --------------------------------------------------------------------------- runs

def _hex(val):
    if not val or val.lower() == "auto" or not re.fullmatch(r"[0-9A-Fa-f]{6}", val):
        return None
    return val.upper()


HIGHLIGHT = {"yellow": "FFFF00", "green": "00FF00", "cyan": "00FFFF", "magenta": "FF00FF",
             "blue": "0000FF", "red": "FF0000", "darkBlue": "000080", "darkCyan": "008080",
             "darkGreen": "008000", "darkMagenta": "800080", "darkRed": "800000",
             "darkYellow": "808000", "darkGray": "808080", "lightGray": "C0C0C0", "black": "000000"}


def _run_prop(ctx, r_el, p_style, prop):
    rpr = r_el.find(q("w:rPr"))
    if rpr is not None:
        el = rpr.find(q(prop))
        if el is not None:
            return el
        rstyle = wval(rpr.find(q("w:rStyle")))
        if rstyle:
            el = ctx.styles.rpr_prop(rstyle, prop)
            if el is not None:
                return el
    el = ctx.styles.rpr_prop(p_style or ctx.styles.default_para, prop)
    if el is not None:
        return el
    if ctx.styles.defaults_rpr is not None:
        return ctx.styles.defaults_rpr.find(q(prop))
    return None


def _make_span(ctx, r_el, p_style, text, link, link_el):
    u = _run_prop(ctx, r_el, p_style, "w:u")
    color = _hex(wval(_run_prop(ctx, r_el, p_style, "w:color")))
    shd = _run_prop(ctx, r_el, p_style, "w:shd")
    bg = _hex(shd.get(q("w:fill"))) if shd is not None else None
    hl = _run_prop(ctx, r_el, p_style, "w:highlight")
    if hl is not None and wval(hl) in HIGHLIGHT:
        bg = HIGHLIGHT[wval(hl)]
    sz = _run_prop(ctx, r_el, p_style, "w:sz")
    try:
        size = int(wval(sz)) / 2 if sz is not None else None
    except (TypeError, ValueError):
        size = None
    return Span(
        text=text,
        bold=bool(on_off(_run_prop(ctx, r_el, p_style, "w:b"))),
        italic=bool(on_off(_run_prop(ctx, r_el, p_style, "w:i"))),
        underline=u is not None and (wval(u, "single") not in ("none", "0")),
        strike=bool(on_off(_run_prop(ctx, r_el, p_style, "w:strike"))),
        caps=bool(on_off(_run_prop(ctx, r_el, p_style, "w:caps"))),
        color=color, background=bg, size_pt=size, link=link, link_el=link_el, run_el=r_el,
    )


HYPERLINK_RE = re.compile(r'HYPERLINK\s+(?:"([^"]*)"|(\S+))(?:.*?\\l\s+"([^"]*)")?', re.S)


def _field_link(instr):
    m = HYPERLINK_RE.search(instr or "")
    if not m:
        m2 = re.search(r'HYPERLINK\s+\\l\s+"([^"]*)"', instr or "")
        return "#" + m2.group(1) if m2 else None
    url = m.group(1) or m.group(2) or ""
    if m.group(3):
        url += "#" + m.group(3)
    return url


class _FieldState:
    def __init__(self):
        self.stack = []  # each: {"instr": str, "phase": "instr"|"result", "link": url}

    @property
    def link(self):
        for f in reversed(self.stack):
            if f.get("link"):
                return f["link"]
        return None


def walk_inline(ctx, el, p_style, out, link=None, link_el=None, fields=None, part=None):
    """Collect Spans and drawing items (('drawing', el) / ('pict', el)) from a paragraph."""
    fields = fields or _FieldState()
    part = part or ctx.part
    for child in el:
        if not isinstance(child.tag, str):
            continue
        name = local(child)
        if name in ("pPr", "rPr", "bookmarkStart", "bookmarkEnd", "proofErr", "permStart", "permEnd",
                    "commentRangeStart", "commentRangeEnd"):
            continue
        if is_(child, "w:r"):
            _walk_run(ctx, child, p_style, out, link or fields.link, link_el, fields, part)
        elif is_(child, "w:hyperlink"):
            rid = child.get(q("r:id"))
            url = None
            if rid and rid in part.rels:
                url = part.rels[rid].target_ref
            anchor = child.get(q("w:anchor"))
            if anchor:
                url = (url or "") + "#" + anchor
            walk_inline(ctx, child, p_style, out, url, child, fields, part)
        elif is_(child, "w:fldSimple"):
            flink = _field_link(child.get(q("w:instr")))
            walk_inline(ctx, child, p_style, out, flink or link, link_el, fields, part)
        elif name in ("ins", "smartTag", "customXml", "dir", "bdo", "moveTo"):
            walk_inline(ctx, child, p_style, out, link, link_el, fields, part)
        elif is_(child, "w:sdt"):
            content = child.find(q("w:sdtContent"))
            if content is not None:
                walk_inline(ctx, content, p_style, out, link, link_el, fields, part)
        elif name in ("del", "moveFrom"):
            continue
        elif child.tag in (q("m:oMath"), q("m:oMathPara")):
            text = "".join(t.text or "" for t in child.iter(q("m:t")))
            if text:
                out.append(Span(text=text))
        elif is_(child, "mc:AlternateContent"):
            choice = child.find(q("mc:Choice"))
            if choice is not None:
                walk_inline(ctx, choice, p_style, out, link, link_el, fields, part)


def _walk_run(ctx, r_el, p_style, out, link, link_el, fields, part, holder=None):
    holder = holder if holder is not None else r_el
    for c in holder:
        if not isinstance(c.tag, str):
            continue
        name = local(c)
        if is_(c, "w:fldChar"):
            t = c.get(q("w:fldCharType"))
            if t == "begin":
                fields.stack.append({"instr": "", "phase": "instr", "link": None})
            elif t == "separate" and fields.stack:
                f = fields.stack[-1]
                f["phase"] = "result"
                f["link"] = _field_link(f["instr"])
                link = link or f["link"]
            elif t == "end" and fields.stack:
                fields.stack.pop()
            continue
        if is_(c, "w:instrText"):
            if fields.stack:
                fields.stack[-1]["instr"] += c.text or ""
            continue
        in_instr = bool(fields.stack) and fields.stack[-1]["phase"] == "instr"
        if in_instr:
            continue
        text = None
        if is_(c, "w:t"):
            text = c.text or ""
        elif is_(c, "w:tab") or is_(c, "w:ptab"):
            text = "\t"
        elif is_(c, "w:br") or is_(c, "w:cr"):
            if c.get(q("w:type")) in ("page", "column"):
                continue
            text = "\n"
        elif is_(c, "w:noBreakHyphen"):
            text = "‑"
        elif is_(c, "w:sym"):
            ch = c.get(q("w:char"))
            try:
                text = chr(int(ch, 16)) if ch else ""
                if 0xF000 <= ord(text) <= 0xF0FF:
                    text = chr(ord(text) - 0xF000)
            except (ValueError, TypeError):
                text = ""
        elif is_(c, "w:footnoteReference") or is_(c, "w:endnoteReference"):
            key = ("fn:" if name == "footnoteReference" else "en:") + (c.get(q("w:id")) or "")
            out.append(Span(text="", footnote=key, run_el=r_el))
            continue
        elif is_(c, "w:drawing"):
            out.append(("drawing", c))
            continue
        elif is_(c, "w:pict") or is_(c, "w:object"):
            out.append(("pict", c))
            continue
        elif is_(c, "mc:AlternateContent"):
            choice = c.find(q("mc:Choice"))
            if choice is not None:
                _walk_run(ctx, r_el, p_style, out, link, link_el, fields, part, holder=choice)
            continue
        if text:
            fl = link or fields.link
            out.append(_make_span(ctx, r_el, p_style, text, fl, link_el))


def merge_spans(spans):
    merged = []
    for s in spans:
        if merged and not s.footnote and not merged[-1].footnote:
            p = merged[-1]
            same = (p.bold, p.italic, p.underline, p.strike, p.caps, p.color, p.background, p.link,
                    p.size_pt) == (s.bold, s.italic, s.underline, s.strike, s.caps, s.color,
                                   s.background, s.link, s.size_pt)
            if same:
                p.text += s.text
                continue
        merged.append(Span(**s.__dict__))
    return merged


# ------------------------------------------------------------------------ images

def _convert_image(blob, content_type, partname):
    if content_type in WEB_MIMES:
        return blob, content_type, WEB_MIMES[content_type]
    if content_type == "image/svg+xml":
        return blob, content_type, "svg"
    # Pillow handles BMP/TIFF; LibreOffice handles EMF/WMF.
    try:
        from PIL import Image as PILImage

        im = PILImage.open(io.BytesIO(blob))
        im.load()
        buf = io.BytesIO()
        if im.mode not in ("RGB", "RGBA"):
            im = im.convert("RGBA")
        im.save(buf, "PNG")
        return buf.getvalue(), "image/png", "png"
    except Exception:
        pass
    soffice = shutil.which("soffice") or shutil.which("libreoffice")
    if soffice:
        with tempfile.TemporaryDirectory() as td:
            ext = os.path.splitext(partname)[1] or ".emf"
            src = os.path.join(td, "img" + ext)
            with open(src, "wb") as f:
                f.write(blob)
            subprocess.run([soffice, "--headless", "--convert-to", "png", "--outdir", td, src],
                           capture_output=True, timeout=120)
            out = os.path.join(td, "img.png")
            if os.path.exists(out):
                with open(out, "rb") as f:
                    return f.read(), "image/png", "png"
    return blob, content_type, (os.path.splitext(partname)[1].lstrip(".") or "bin")


def _image_part(ctx, rid, part):
    if not rid or rid not in part.rels:
        return None
    rel = part.rels[rid]
    if rel.is_external:
        return None
    return rel.target_part


def _is_decorative(docpr):
    if docpr is None:
        return False
    for ext in docpr.iter(q("a:ext")):
        if ext.get("uri") == DECORATIVE_URI:
            d = ext.find(q("adec:decorative"))
            return d is not None and d.get("val") in ("1", "true")
    return False


def _load_image(ctx, img, img_part):
    key = str(img_part.partname)
    if key not in ctx.image_cache:
        ctx.image_cache[key] = _convert_image(img_part.blob, img_part.content_type, key)
    img.data, img.mime, img.ext = ctx.image_cache[key]
    img.source_name = os.path.basename(key)


def parse_drawing(ctx, d_el, para_el, part):
    """Return a list of blocks for a w:drawing element."""
    blocks = []
    container = d_el.find(q("wp:inline"))
    floating = False
    if container is None:
        container = d_el.find(q("wp:anchor"))
        floating = True
    if container is None:
        return blocks
    docpr = container.find(q("wp:docPr"))
    extent = container.find(q("wp:extent"))
    cx = int(extent.get("cx")) if extent is not None and extent.get("cx") else None
    cy = int(extent.get("cy")) if extent is not None and extent.get("cy") else None
    gd = container.find(".//" + q("a:graphicData"))
    uri = gd.get("uri") if gd is not None else ""

    def base(cls, kind):
        obj = cls(id=ctx.next_id(kind))
        obj.docpr = docpr
        obj.para_el = para_el
        obj.floating = floating
        obj.width_emu, obj.height_emu = cx, cy
        if docpr is not None:
            obj.name = docpr.get("name", "")
            obj.alt = (docpr.get("descr") or "").strip()
            obj.title = (docpr.get("title") or "").strip()
            obj.alt_targets.append((docpr, "descr"))
        obj.decorative = _is_decorative(docpr)
        return obj

    if uri == URI_PIC:
        pics = list(gd.iter(q("pic:pic")))
        for pic in pics:
            img = base(Image, "image")
            cnv = pic.find(".//" + q("pic:cNvPr"))
            if cnv is not None:
                img.alt_targets.append((cnv, "descr"))
                if not img.alt:
                    img.alt = (cnv.get("descr") or "").strip()
            blip = pic.find(".//" + q("a:blip"))
            rid = blip.get(q("r:embed")) if blip is not None else None
            ip = _image_part(ctx, rid, part)
            if ip is None:
                img.linked = True
            else:
                _load_image(ctx, img, ip)
            blocks.append(img)
    elif uri == URI_CHART:
        ch = base(Chart, "chart")
        cref = gd.find(q("c:chart"))
        rid = cref.get(q("r:id")) if cref is not None else None
        if rid and rid in part.rels:
            from .charts import parse_chart_xml

            parse_chart_xml(ch, part.rels[rid].target_part.blob)
        ch.ext = "png"
        ch.mime = "image/png"
        blocks.append(ch)
    elif uri == URI_DIAGRAM:
        sa = base(SmartArt, "smartart")
        rel_ids = gd.find(q("dgm:relIds"))
        rid = rel_ids.get(q("r:dm")) if rel_ids is not None else None
        if rid and rid in part.rels:
            root = etree.fromstring(part.rels[rid].target_part.blob)
            for pt in root.iter(q("dgm:pt")):
                t = "".join(x.text or "" for x in pt.iter(q("a:t"))).strip()
                if t:
                    sa.texts.append(t)
        blocks.append(sa)
    else:
        # Shapes, groups, text boxes: collect pictures and text box content inside.
        for pic in gd.iter(q("pic:pic")):
            img = base(Image, "image")
            cnv = pic.find(".//" + q("pic:cNvPr"))
            if cnv is not None:
                img.alt_targets = [(cnv, "descr")]
                img.alt = (cnv.get("descr") or "").strip() or img.alt
            blip = pic.find(".//" + q("a:blip"))
            ip = _image_part(ctx, blip.get(q("r:embed")) if blip is not None else None, part)
            if ip is None:
                img.linked = True
            else:
                _load_image(ctx, img, ip)
            blocks.append(img)
        for tx in gd.iter(q("w:txbxContent")):
            inner = extract_blocks(ctx, tx, part)
            if inner:
                blocks.append(TextBox(blocks=inner, el=tx))
    return blocks


def parse_pict(ctx, p_el, para_el, part):
    blocks = []
    for shape in p_el.iter():
        if not isinstance(shape.tag, str) or not shape.tag.startswith("{%s}" % NS["v"]):
            continue
        idata = shape.find(q("v:imagedata"))
        if idata is not None:
            img = Image(id=ctx.next_id("image"))
            img.para_el = para_el
            img.alt = (shape.get("alt") or "").strip()
            img.title = (idata.get(q("o:title")) or "").strip()
            img.alt_targets = [(shape, "alt")]
            ip = _image_part(ctx, idata.get(q("r:id")), part)
            if ip is None:
                img.linked = True
            else:
                _load_image(ctx, img, ip)
            blocks.append(img)
        tb = shape.find(q("v:textbox"))
        if tb is not None:
            tx = tb.find(q("w:txbxContent"))
            if tx is not None:
                inner = extract_blocks(ctx, tx, part)
                if inner:
                    blocks.append(TextBox(blocks=inner, el=tx))
    return blocks


# -------------------------------------------------------------------- paragraphs

def parse_paragraph(ctx, p_el, part):
    ppr = p_el.find(q("w:pPr"))
    style_id = wval(ppr.find(q("w:pStyle"))) if ppr is not None else None
    style_id = style_id or ctx.styles.default_para
    items = []
    walk_inline(ctx, p_el, style_id, items, part=part)

    align = wval(ppr.find(q("w:jc"))) if ppr is not None and ppr.find(q("w:jc")) is not None else None
    if align is None:
        jc = ctx.styles.ppr_prop(style_id, "w:jc")
        align = wval(jc) if jc is not None else None

    level = ctx.styles.heading_level(style_id)
    if ppr is not None and ppr.find(q("w:outlineLvl")) is not None and level is None:
        try:
            ol = int(wval(ppr.find(q("w:outlineLvl"))))
            level = ol + 1 if ol < 9 else None
        except (TypeError, ValueError):
            pass

    num_pr = ppr.find(q("w:numPr")) if ppr is not None else None
    if num_pr is None:
        num_pr = ctx.styles.ppr_prop(style_id, "w:numPr")
    num_id = ilvl = None
    if num_pr is not None:
        num_id = wval(num_pr.find(q("w:numId")))
        ilvl = wval(num_pr.find(q("w:ilvl")), "0")
        if num_pr is not None and num_id is not None and ilvl is None:
            ilvl = "0"

    def make_text_block(spans):
        spans = merge_spans(spans)
        common = dict(spans=spans, el=p_el, style_id=style_id,
                      style_name=ctx.styles.name(style_id), align=align)
        if level is not None:
            return Heading(level=level, **common)
        fmt = ctx.numbering.fmt(num_id, ilvl) if num_id else None
        if fmt and fmt != "none":
            list_key = ctx.numbering.num_to_abs.get(num_id, num_id)
            return ListItem(ordered=fmt != "bullet", level=int(ilvl or 0), num_id=list_key, **common)
        para = Paragraph(**common)
        para.is_caption = ctx.styles.is_caption(style_id)
        return para

    blocks, pending = [], []
    for it in items:
        if isinstance(it, tuple):
            if pending and "".join(s.text for s in pending).strip():
                blocks.append(make_text_block(pending))
            pending = []
            kind, el = it
            blocks.extend(parse_drawing(ctx, el, p_el, part) if kind == "drawing"
                          else parse_pict(ctx, el, p_el, part))
        else:
            pending.append(it)
    if pending or not blocks:
        has_text = "".join(s.text for s in pending).strip() or any(s.footnote for s in pending)
        if has_text or not blocks:
            blocks.append(make_text_block(pending))
    return blocks


# ------------------------------------------------------------------------ tables

def parse_table(ctx, tbl_el, part):
    t = Table(id=ctx.next_id("table"), el=tbl_el)
    tblpr = tbl_el.find(q("w:tblPr"))
    if tblpr is not None:
        cap = tblpr.find(q("w:tblCaption"))
        desc = tblpr.find(q("w:tblDescription"))
        t.caption = (wval(cap) or "").strip()
        t.description = (wval(desc) or "").strip()
    open_cells = {}  # grid column -> Cell being vertically merged
    header_done = False
    rows_xpath = "./w:tr | ./w:sdt/w:sdtContent/w:tr | ./w:customXml/w:tr"
    for tr in etree._Element.xpath(tbl_el, rows_xpath, namespaces=NS):
        row = []
        trpr = tr.find(q("w:trPr"))
        col = 0
        if trpr is not None and trpr.find(q("w:gridBefore")) is not None:
            col = int(wval(trpr.find(q("w:gridBefore")), "0") or 0)
        is_header = trpr is not None and on_off(trpr.find(q("w:tblHeader"))) is True
        if is_header and not header_done:
            t.header_rows += 1
        else:
            header_done = True
        for tc in etree._Element.xpath(tr, "./w:tc | ./w:sdt/w:sdtContent/w:tc | ./w:customXml/w:tc", namespaces=NS):
            tcpr = tc.find(q("w:tcPr"))
            span = 1
            vmerge = None
            if tcpr is not None:
                gs = tcpr.find(q("w:gridSpan"))
                if gs is not None:
                    span = int(wval(gs, "1") or 1)
                vm = tcpr.find(q("w:vMerge"))
                if vm is not None:
                    vmerge = wval(vm, "continue")
            if vmerge == "continue" and col in open_cells:
                open_cells[col].rowspan += 1
                t.has_merged = True
                col += span
                continue
            cell = Cell(blocks=extract_blocks(ctx, tc, part), colspan=span, el=tc)
            if span > 1:
                t.has_merged = True
            if any(isinstance(b, Table) for b in cell.blocks):
                t.nested = True
            if vmerge == "restart":
                open_cells[col] = cell
                t.has_merged = True
            else:
                open_cells.pop(col, None)
            row.append(cell)
            col += span
        t.rows.append(row)
        t.row_els.append(tr)
    return t


# ------------------------------------------------------------------------- body

def extract_blocks(ctx, container, part):
    blocks = []
    for child in container:
        if not isinstance(child.tag, str):
            continue
        if is_(child, "w:p"):
            blocks.extend(parse_paragraph(ctx, child, part))
        elif is_(child, "w:tbl"):
            tbl = parse_table(ctx, child, part)
            ctx.model.tables.append(tbl)
            blocks.append(tbl)
        elif is_(child, "w:sdt"):
            content = child.find(q("w:sdtContent"))
            if content is not None:
                blocks.extend(extract_blocks(ctx, content, part))
        elif local(child) in ("customXml", "ins", "moveTo"):
            blocks.extend(extract_blocks(ctx, child, part))
        elif is_(child, "w:altChunk"):
            ctx.model.alt_chunks += 1
        elif is_(child, "mc:AlternateContent"):
            choice = child.find(q("mc:Choice"))
            if choice is not None:
                blocks.extend(extract_blocks(ctx, choice, part))
    return blocks


def _attach_captions(blocks):
    """Attach Caption-style paragraphs to the neighbouring image, chart or table."""
    out = []
    i = 0
    while i < len(blocks):
        b = blocks[i]
        if isinstance(b, (Image, Table)):
            nxt = blocks[i + 1] if i + 1 < len(blocks) else None
            prev = out[-1] if out else None
            if isinstance(nxt, Paragraph) and nxt.is_caption and not b.caption:
                b.caption = nxt.plain_text().strip()
                b.caption_el = nxt.el
                out.append(b)
                i += 2
                continue
            if isinstance(prev, Paragraph) and prev.is_caption and not b.caption:
                b.caption = prev.plain_text().strip()
                b.caption_el = prev.el
                out[-1] = b
                i += 1
                continue
        if isinstance(b, Table):
            for row in b.rows:
                for cell in row:
                    cell.blocks = _attach_captions(cell.blocks)
        if isinstance(b, TextBox):
            b.blocks = _attach_captions(b.blocks)
        out.append(b)
        i += 1
    return out


def iter_all(blocks):
    """Depth-first iteration over every block, including table cells and text boxes."""
    for b in blocks:
        yield b
        if isinstance(b, Table):
            for row in b.rows:
                for cell in row:
                    yield from iter_all(cell.blocks)
        elif isinstance(b, TextBox):
            yield from iter_all(b.blocks)


def _notes(ctx, reltype, prefix):
    notes = {}
    try:
        part = ctx.doc.part.part_related_by(reltype)
    except KeyError:
        return notes
    root = etree.fromstring(part.blob) if not hasattr(part, "element") else part.element
    tag = "w:footnote" if prefix == "fn" else "w:endnote"
    for note in root.findall(q(tag)):
        if note.get(q("w:type")) in ("separator", "continuationSeparator", "continuationNotice"):
            continue
        blocks = extract_blocks(ctx, note, part)
        for b in blocks:  # drop the self-reference mark
            if isinstance(b, Paragraph):
                b.spans = [s for s in b.spans if not s.footnote]
                if b.spans:
                    b.spans[0].text = b.spans[0].text.lstrip()
        notes[f"{prefix}:{note.get(q('w:id'))}"] = [b for b in blocks
                                                       if not (isinstance(b, Paragraph) and not b.plain_text().strip())]
    return notes


def _language(doc, styles):
    cp = doc.core_properties
    if cp.language:
        return cp.language
    for src in (styles.defaults_rpr,):
        if src is not None:
            lang = src.find(q("w:lang"))
            if lang is not None and wval(lang):
                return wval(lang)
    lang = styles.rpr_prop(styles.default_para, "w:lang")
    return wval(lang) if lang is not None else ""


def _header_footer_text(doc):
    for sec in doc.sections:
        for hf in (sec.header, sec.footer):
            try:
                if not hf.is_linked_to_previous or True:
                    if any(p.text.strip() for p in hf.paragraphs):
                        return True
            except Exception:
                continue
    return False


def load(path_or_file, source_name=None):
    doc = docx.Document(path_or_file)
    return build_model(doc, source_name or (os.path.basename(path_or_file)
                                            if isinstance(path_or_file, str) else "document.docx"))


def build_model(doc, source_name="document.docx"):
    model = DocModel(blocks=[], doc=doc, source_name=source_name)
    ctx = Ctx(doc, model)
    body = doc.element.body
    model.blocks = _attach_captions(extract_blocks(ctx, body, doc.part))
    model.footnotes.update(_notes(ctx, RT.FOOTNOTES, "fn"))
    model.footnotes.update(_notes(ctx, RT.ENDNOTES, "en"))
    cp = doc.core_properties
    model.title = (cp.title or "").strip()
    model.author = (cp.author or "").strip()
    model.subject = (cp.subject or "").strip()
    model.language = _language(doc, ctx.styles)
    try:
        model.has_header_footer_text = _header_footer_text(doc)
    except Exception:
        model.has_header_footer_text = False

    everything = list(iter_all(model.blocks))
    for blocks in model.footnotes.values():
        everything.extend(iter_all(blocks))
    model.images = [b for b in everything if isinstance(b, Image)]

    headings = [b for b in model.blocks if isinstance(b, Heading)]
    titles = [h for h in headings if h.level == 0]
    h1s = [h for h in headings if h.level == 1]
    first_content = next((b for b in model.blocks if not (isinstance(b, Paragraph) and not b.plain_text().strip())), None)
    if titles:
        model.title_mode, model.title_block = "style", titles[0]
    elif len(h1s) == 1 and first_content is h1s[0]:
        model.title_mode, model.title_block = "first-h1", h1s[0]
    else:
        model.title_mode, model.title_block = "injected", None
    return model


def html_level(model, heading):
    """Map a Word heading level to an HTML heading level (1-6)."""
    if heading.level == 0:
        return 1
    if model.title_mode == "first-h1":
        return min(6, max(1, heading.level))
    return min(6, heading.level + 1)
