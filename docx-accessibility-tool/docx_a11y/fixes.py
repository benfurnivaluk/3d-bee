"""Apply fixes to the Word document. Fixes edit the original XML so nothing else is lost."""
from __future__ import annotations

import copy
import re

from docx.enum.style import WD_STYLE_TYPE
from docx.oxml import parse_xml
from docx.shared import Pt

from . import checks
from .checks import AUTO, INPUT, MANUAL, SUGGESTED, contrast_ratio
from .model import Heading, Paragraph
from .ooxml import DECORATIVE_URI, NS, is_, q, wval

W_NS = 'xmlns:w="%s"' % NS["w"]


class FixError(Exception):
    pass


# ----------------------------------------------------------------- utilities

def _rpr(r_el):
    rpr = r_el.find(q("w:rPr"))
    if rpr is None:
        rpr = parse_xml(f"<w:rPr {W_NS}/>")
        r_el.insert(0, rpr)
    return rpr


def _ppr(p_el):
    ppr = p_el.find(q("w:pPr"))
    if ppr is None:
        ppr = parse_xml(f"<w:pPr {W_NS}/>")
        p_el.insert(0, ppr)
    return ppr


# Order of elements inside w:rPr / w:pPr matters to Word, so insert in schema order.
RPR_ORDER = ["rStyle", "rFonts", "b", "bCs", "i", "iCs", "caps", "smallCaps", "strike", "dstrike", "outline",
             "shadow", "emboss", "imprint", "noProof", "snapToGrid", "vanish", "webHidden", "color", "spacing",
             "w", "kern", "position", "sz", "szCs", "highlight", "u", "effect", "bdr", "shd", "fitText",
             "vertAlign", "rtl", "cs", "em", "lang", "eastAsianLayout", "specVanish", "oMath"]
PPR_ORDER = ["pStyle", "keepNext", "keepLines", "pageBreakBefore", "framePr", "widowControl", "numPr",
             "suppressLineNumbers", "pBdr", "shd", "tabs", "suppressAutoHyphens", "kinsoku", "wordWrap",
             "overflowPunct", "topLinePunct", "autoSpaceDE", "autoSpaceDN", "bidi", "adjustRightInd",
             "snapToGrid", "spacing", "ind", "contextualSpacing", "mirrorIndents", "suppressOverlap", "jc",
             "textDirection", "textAlignment", "textboxTightWrap", "outlineLvl", "divId", "cnfStyle", "rPr",
             "sectPr", "pPrChange"]


def _set_child(parent, name, order, attrs=None):
    """Create or replace child w:<name> keeping schema order. Returns the element."""
    existing = parent.find(q("w:" + name))
    if existing is not None:
        parent.remove(existing)
    el = parse_xml(f"<w:{name} {W_NS}/>")
    for k, v in (attrs or {}).items():
        el.set(q("w:" + k), v)
    idx = order.index(name) if name in order else len(order)
    pos = len(parent)
    for i, child in enumerate(parent):
        cname = child.tag.rsplit("}", 1)[-1] if isinstance(child.tag, str) else ""
        if cname in order and order.index(cname) > idx:
            pos = i
            break
    parent.insert(pos, el)
    return el


def _remove_child(parent, name):
    for el in parent.findall(q("w:" + name)):
        parent.remove(el)


def _runs(p_el, include_links=True):
    for r in p_el.iter(q("w:r")):
        if not include_links and any(is_(a, "w:hyperlink") for a in r.iterancestors()):
            continue
        yield r


def _ensure_style(doc, name, level=None):
    """Return the style id of a paragraph style by name, creating it if needed."""
    try:
        st = doc.styles[name]
        return st.style_id
    except KeyError:
        pass
    st = doc.styles.add_style(name, WD_STYLE_TYPE.PARAGRAPH)
    try:
        st.base_style = doc.styles["Normal"]
        st.next_paragraph_style = doc.styles["Normal"]
    except KeyError:
        pass
    st.quick_style = True
    if level is not None:
        st.font.bold = True
        st.font.size = Pt({1: 20, 2: 16, 3: 14}.get(level, 12))
        st.paragraph_format.keep_with_next = True
        st.paragraph_format.space_before = Pt(18 if level <= 2 else 12)
        st.paragraph_format.space_after = Pt(6)
        ppr = st.element.get_or_add_pPr()
        _set_child(ppr, "outlineLvl", PPR_ORDER, {"val": str(level - 1)})
    elif name == "Caption":
        st.font.bold = True
        st.font.size = Pt(10)
    return st.style_id


def _darken(hexcol, bg="FFFFFF", target=4.6):
    r, g, b = (int(hexcol[i:i + 2], 16) for i in (0, 2, 4))
    for _ in range(100):
        if contrast_ratio(f"{r:02X}{g:02X}{b:02X}", bg) >= target:
            break
        r, g, b = int(r * 0.92), int(g * 0.92), int(b * 0.92)
    return f"{r:02X}{g:02X}{b:02X}"


def _sentence_case(text, first=True):
    out = []
    cap_next = first
    for ch in text.lower():
        if cap_next and ch.isalpha():
            out.append(ch.upper())
            cap_next = False
        else:
            out.append(ch)
        if ch in ".!?":
            cap_next = True
    s = "".join(out)
    # keep common acronyms and the pronoun I
    s = re.sub(r"\bi\b", "I", s)
    for acr in ("UK", "GOV.UK", "NHS", "HMRC", "PDF", "EU", "UN", "COVID", "DWP", "HM", "SG"):
        s = re.sub(r"\b%s\b" % re.escape(acr.lower()), acr, s)
    return s


# -------------------------------------------------------------------- actions

def set_title(model, issue, value):
    value = (value or "").strip()
    if not value:
        raise FixError("Enter a title.")
    model.doc.core_properties.title = value
    return f"Document title set to “{value}”"


def set_language(model, issue, value):
    value = (value or "en-GB").strip()
    if not re.fullmatch(r"[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*", value):
        raise FixError("Use a language code such as en-GB, cy-GB or gd-GB.")
    old = (model.language or "").lower()
    model.doc.core_properties.language = value
    styles = model.doc.styles.element
    dd = styles.find(q("w:docDefaults"))
    if dd is None:
        dd = parse_xml(f"<w:docDefaults {W_NS}/>")
        styles.insert(0, dd)
    rd = dd.find(q("w:rPrDefault"))
    if rd is None:
        rd = parse_xml(f"<w:rPrDefault {W_NS}/>")
        dd.insert(0, rd)
    rpr = rd.find(q("w:rPr"))
    if rpr is None:
        rpr = parse_xml(f"<w:rPr {W_NS}/>")
        rd.append(rpr)
    lang = rpr.find(q("w:lang"))
    if lang is None:
        lang = _set_child(rpr, "lang", RPR_ORDER)
    lang.set(q("w:val"), value)
    for el in list(styles.iter(q("w:lang"))) + list(model.doc.element.body.iter(q("w:lang"))):
        v = (el.get(q("w:val")) or "").lower()
        if not v or v == old or (v.startswith("en") and value.lower().startswith("en")):
            el.set(q("w:val"), value)
    model.language = value
    return f"Language set to {value}"


def set_heading(model, issue, value):
    level = int(value or 1)
    p = issue.target
    if level == 0:
        return "Kept as normal text"
    sid = _ensure_style(model.doc, f"Heading {level}", level)
    ppr = _ppr(p.el)
    _set_child(ppr, "pStyle", PPR_ORDER, {"val": sid})
    _remove_child(ppr, "outlineLvl")
    _remove_child(ppr, "numPr") if not isinstance(p, Heading) else None
    for r in _runs(p.el):
        rpr = r.find(q("w:rPr"))
        if rpr is not None:
            for n in ("b", "bCs", "sz", "szCs"):
                _remove_child(rpr, n)
    return f"“{p.plain_text().strip()[:60]}” is now Heading {level}"


def unheading(model, issue, value=None):
    p = issue.target
    ppr = _ppr(p.el)
    _remove_child(ppr, "pStyle")
    _remove_child(ppr, "outlineLvl")
    return "Changed heading to normal text"


def remove_empty(model, issue, value=None):
    n = 0
    for p_el in issue.target:
        ppr = p_el.find(q("w:pPr"))
        if ppr is not None and ppr.find(q("w:sectPr")) is not None:
            continue
        parent = p_el.getparent()
        if parent is not None:
            parent.remove(p_el)
            n += 1
    return f"Removed {n} empty paragraph(s)"


def link_text(model, issue, value):
    value = (value or "").strip()
    if not value:
        raise FixError("Enter the new link text.")
    low = re.sub(r"[^\w\s]", "", value.lower()).strip()
    if low in checks.VAGUE_LINKS:
        raise FixError("That link text is still vague. Describe where the link goes.")
    span = issue.target
    holder = span.link_el if span.link_el is not None else span.run_el
    ts = [t for t in holder.iter(q("w:t"))] if holder is not None else []
    if not ts:
        raise FixError("Could not find the link text in the document.")
    ts[0].text = value
    ts[0].set("{http://www.w3.org/XML/1998/namespace}space", "preserve")
    for t in ts[1:]:
        t.getparent().remove(t)
    return f"Link text changed to “{value}”"


def fix_contrast(model, issue, value=None):
    p = issue.target
    changed = 0
    for s in p.spans:
        if s.color and s.run_el is not None:
            bg = s.background or "FFFFFF"
            large = (s.size_pt or 11) >= 18 or ((s.size_pt or 11) >= 14 and s.bold)
            if contrast_ratio(s.color, bg) < (3.0 if large else 4.5):
                new = _darken(s.color, bg)
                _set_child(_rpr(s.run_el), "color", RPR_ORDER, {"val": new})
                changed += 1
    return f"Darkened text colour in {changed} run(s)"


def sentence_case(model, issue, value=None):
    p = issue.target
    first = True
    for r in _runs(p.el):
        rpr = r.find(q("w:rPr"))
        if rpr is not None:
            _remove_child(rpr, "caps")
        for t in r.findall(q("w:t")):
            if t.text:
                t.text = _sentence_case(t.text, first)
                if t.text.strip():
                    first = False
    return "Converted to sentence case"


def remove_underline(model, issue, value=None):
    for r in _runs(issue.target.el, include_links=False):
        _set_child(_rpr(r), "u", RPR_ORDER, {"val": "none"})
    return "Removed underline"


def align_left(model, issue, value=None):
    _set_child(_ppr(issue.target.el), "jc", PPR_ORDER, {"val": "left"})
    return "Aligned text left"


def remove_italic(model, issue, value=None):
    for r in _runs(issue.target.el):
        _set_child(_rpr(r), "i", RPR_ORDER, {"val": "0"})
    return "Removed italics"


def min_size(model, issue, value=None):
    for s in issue.target.spans:
        if s.size_pt and s.size_pt < 12 and s.run_el is not None:
            rpr = _rpr(s.run_el)
            _set_child(rpr, "sz", RPR_ORDER, {"val": "24"})
            _set_child(rpr, "szCs", RPR_ORDER, {"val": "24"})
    return "Increased text size to 12pt"


def set_alt(model, issue, value):
    value = re.sub(r"\s+", " ", (value or "")).strip()
    if not value:
        raise FixError("Alt text is required for every image.")
    if checks.FILENAME_RE.match(value) or value.lower().strip(" .") in checks.GENERIC_ALT:
        raise FixError("Describe what the image shows; a file name or a generic word is not alt text.")
    img = issue.target
    for el, attr in img.alt_targets:
        el.set(attr, value)
    if img.docpr is not None:
        for ext in list(img.docpr.iter(q("a:ext"))):
            if ext.get("uri") == DECORATIVE_URI:
                parent = ext.getparent()
                parent.remove(ext)
                if len(parent) == 0:
                    parent.getparent().remove(parent)
    img.alt = value
    img.decorative = False
    return f"Alt text added to {img.id}"


def inline(model, issue, value=None):
    img = issue.target
    anchor = img.docpr.getparent() if img.docpr is not None else None
    if anchor is None or anchor.tag != q("wp:anchor"):
        return "Already in line"
    wp = NS["wp"]
    new = parse_xml(f'<wp:inline xmlns:wp="{wp}" distT="0" distB="0" distL="0" distR="0"/>')
    for name in ("extent", "effectExtent", "docPr", "cNvGraphicFramePr"):
        el = anchor.find(q("wp:" + name))
        if el is not None:
            new.append(el)
    graphic = anchor.find(q("a:graphic"))
    if graphic is not None:
        new.append(graphic)
    anchor.getparent().replace(anchor, new)
    img.floating = False
    return f"{img.id} set to in line with text"


def table_header(model, issue, value=None):
    t = issue.target
    if not t.row_els:
        raise FixError("Table has no rows.")
    tr = t.row_els[0]
    trpr = tr.find(q("w:trPr"))
    if trpr is None:
        trpr = parse_xml(f"<w:trPr {W_NS}/>")
        idx = 1 if len(tr) and is_(tr[0], "w:tblPrEx") else 0
        tr.insert(idx, trpr)
    _remove_child(trpr, "tblHeader")
    trpr.append(parse_xml(f"<w:tblHeader {W_NS}/>"))
    t.header_rows = 1
    return f"First row of {t.id} marked as a header row"


def table_caption(model, issue, value):
    value = (value or "").strip()
    if not value:
        raise FixError("Enter a title for the table.")
    t = issue.target
    sid = _ensure_style(model.doc, "Caption")
    cap = parse_xml(f'<w:p {W_NS}><w:pPr><w:pStyle w:val="{sid}"/><w:keepNext/></w:pPr>'
                    f'<w:r><w:t xml:space="preserve"></w:t></w:r></w:p>')
    cap.find(".//" + q("w:t")).text = value
    t.el.addprevious(cap)
    tblpr = t.el.find(q("w:tblPr"))
    if tblpr is not None:
        tblpr_order = ["tblStyle", "tblpPr", "tblOverlap", "bidiVisual", "tblStyleRowBandSize",
                       "tblStyleColBandSize", "tblW", "jc", "tblCellSpacing", "tblInd", "tblBorders", "shd",
                       "tblLayout", "tblCellMar", "tblLook", "tblCaption", "tblDescription"]
        _set_child(tblpr, "tblCaption", tblpr_order, {"val": value})
    t.caption = value
    return f"Added title “{value}” to {t.id}"


def _new_list_num(doc, ordered):
    numbering = doc.part.numbering_part.element
    abs_ids = [int(a.get(q("w:abstractNumId"))) for a in numbering.findall(q("w:abstractNum"))]
    num_ids = [int(n.get(q("w:numId"))) for n in numbering.findall(q("w:num"))]
    aid, nid = max(abs_ids + [0]) + 1, max(num_ids + [0]) + 1
    lvls = []
    bullets = ["•", "◦", "▪"]
    for i in range(9):
        fmt = ("decimal", "lowerLetter", "lowerRoman")[i % 3] if ordered else "bullet"
        text = f"%{i + 1}." if ordered else bullets[i % 3]
        lvls.append(f'<w:lvl w:ilvl="{i}"><w:start w:val="1"/><w:numFmt w:val="{fmt}"/>'
                    f'<w:lvlText w:val="{text}"/><w:lvlJc w:val="left"/>'
                    f'<w:pPr><w:ind w:left="{720 * (i + 1)}" w:hanging="360"/></w:pPr></w:lvl>')
    abstract = parse_xml(f'<w:abstractNum {W_NS} w:abstractNumId="{aid}">'
                         f'<w:multiLevelType w:val="hybridMultilevel"/>{"".join(lvls)}</w:abstractNum>')
    first_num = numbering.find(q("w:num"))
    if first_num is not None:
        first_num.addprevious(abstract)
    else:
        numbering.append(abstract)
    numbering.append(parse_xml(f'<w:num {W_NS} w:numId="{nid}"><w:abstractNumId w:val="{aid}"/></w:num>'))
    return str(nid)


def make_list(model, issue, value):
    value = value or "bullet"
    if value == "none":
        return "Left as typed"
    ordered = value == "numbered"
    num_id = _new_list_num(model.doc, ordered)
    sid = _ensure_style(model.doc, "List Paragraph")
    for p in issue.target:
        ppr = _ppr(p.el)
        _set_child(ppr, "pStyle", PPR_ORDER, {"val": sid})
        num = _set_child(ppr, "numPr", PPR_ORDER)
        num.append(parse_xml(f'<w:ilvl {W_NS} w:val="0"/>'))
        num.append(parse_xml(f'<w:numId {W_NS} w:val="{num_id}"/>'))
        _remove_child(ppr, "ind")
        # strip the typed marker from the start of the text
        pattern = checks.FAKE_BULLET if checks.FAKE_BULLET.match(p.plain_text()) else checks.FAKE_NUMBER
        for t in p.el.iter(q("w:t")):
            if t.text is None:
                continue
            if not t.text.strip():
                t.text = ""
                continue
            t.text = pattern.sub("", t.text, count=1).lstrip("\t ")
            break
    return f"Converted {len(issue.target)} line(s) to a {'numbered' if ordered else 'bulleted'} list"


def unbox(model, issue, value=None):
    tb = issue.target
    holder = None
    for anc in tb.el.iterancestors():
        if anc.tag in (q("w:drawing"), q("w:pict"), q("mc:AlternateContent")):
            holder = anc
    if holder is None:
        raise FixError("Could not locate the text box.")
    para = next((a for a in holder.iterancestors() if a.tag == q("w:p")), None)
    if para is None:
        raise FixError("Could not locate the paragraph holding the text box.")
    anchor = para
    for child in list(tb.el):
        if child.tag in (q("w:p"), q("w:tbl")):
            new = copy.deepcopy(child)
            anchor.addnext(new)
            anchor = new
    holder.getparent().remove(holder)
    return "Moved text box content into the body text"


ACTIONS = {
    "set_title": set_title, "set_language": set_language, "set_heading": set_heading, "unheading": unheading,
    "remove_empty": remove_empty, "link_text": link_text, "fix_contrast": fix_contrast,
    "sentence_case": sentence_case, "remove_underline": remove_underline, "align_left": align_left,
    "remove_italic": remove_italic, "min_size": min_size, "set_alt": set_alt, "inline": inline,
    "table_header": table_header, "table_caption": table_caption, "make_list": make_list, "unbox": unbox,
}


def apply_fix(model, issue, value=None):
    if not issue.fix or issue.fix.mode == MANUAL or issue.fix.action not in ACTIONS:
        raise FixError("This issue has to be fixed by hand in Word.")
    if value is None:
        value = issue.fix.suggestion
    return ACTIONS[issue.fix.action](model, issue, value)


def fix_all(load_model, answers=None, accept_suggestions=True, max_passes=4):
    """Apply every automatic fix, plus answers keyed by issue id (or image id for alt text).

    load_model: callable returning a fresh model (so fixes can be re-audited between passes).
    Returns (model, log) where log is a list of messages.
    """
    answers = answers or {}
    log, done = [], set()
    model = load_model()
    for _ in range(max_passes):
        issues = checks.audit(model)
        applied = 0
        for issue in issues:
            if issue.id in done or not issue.fix or issue.fix.mode == MANUAL:
                continue
            value = None
            key = issue.id if issue.id in answers else (issue.image_id if issue.image_id in answers else None)
            if issue.code in ("DOC_TITLE",) and "title" in answers:
                key = "title"
            if key is not None:
                value = answers[key]
            elif issue.fix.mode == AUTO or (issue.fix.mode == SUGGESTED and accept_suggestions):
                value = issue.fix.suggestion or None
            else:
                continue
            if issue.fix.mode in (INPUT, SUGGESTED) and issue.fix.action in ("set_alt", "link_text", "set_title",
                                                                           "table_caption") and not value:
                continue
            try:
                log.append(apply_fix(model, issue, value))
                applied += 1
            except FixError as e:
                log.append(f"Skipped {issue.id}: {e}")
            done.add(issue.id)
        if not applied:
            break
        model = _reload(model)
    return model, log


def _reload(model):
    """Re-extract the model from the edited document (in memory)."""
    import io

    from .extract import load

    buf = io.BytesIO()
    model.doc.save(buf)
    buf.seek(0)
    return load(buf, model.source_name)
