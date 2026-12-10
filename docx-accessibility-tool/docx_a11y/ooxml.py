"""Small OOXML helpers: namespaces, qualified names, style and numbering lookups."""
from __future__ import annotations

import re

NS = {
    "w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
    "a": "http://schemas.openxmlformats.org/drawingml/2006/main",
    "wp": "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    "pic": "http://schemas.openxmlformats.org/drawingml/2006/picture",
    "c": "http://schemas.openxmlformats.org/drawingml/2006/chart",
    "dgm": "http://schemas.openxmlformats.org/drawingml/2006/diagram",
    "wps": "http://schemas.microsoft.com/office/word/2010/wordprocessingShape",
    "wpg": "http://schemas.microsoft.com/office/word/2010/wordprocessingGroup",
    "mc": "http://schemas.openxmlformats.org/markup-compatibility/2006",
    "v": "urn:schemas-microsoft-com:vml",
    "o": "urn:schemas-microsoft-com:office:office",
    "m": "http://schemas.openxmlformats.org/officeDocument/2006/math",
    "adec": "http://schemas.microsoft.com/office/drawing/2017/decorative",
    "w14": "http://schemas.microsoft.com/office/word/2010/wordml",
}

DECORATIVE_URI = "{C183D7F6-B498-43B3-948B-1728B52AA6E4}"
URI_PIC = "http://schemas.openxmlformats.org/drawingml/2006/picture"
URI_CHART = "http://schemas.openxmlformats.org/drawingml/2006/chart"
URI_DIAGRAM = "http://schemas.openxmlformats.org/drawingml/2006/diagram"


def q(tag: str) -> str:
    """'w:p' -> '{namespace}p'."""
    prefix, local = tag.split(":")
    return "{%s}%s" % (NS[prefix], local)


def local(el) -> str:
    tag = el.tag if isinstance(el.tag, str) else ""
    return tag.rsplit("}", 1)[-1]


def ns_of(el) -> str:
    tag = el.tag if isinstance(el.tag, str) else ""
    return tag[1:].split("}")[0] if tag.startswith("{") else ""


def is_(el, tag: str) -> bool:
    return isinstance(el.tag, str) and el.tag == q(tag)


def wval(el, default=None):
    if el is None:
        return default
    return el.get(q("w:val"), default)


def on_off(el):
    """Interpret a WordprocessingML toggle property. None if not present."""
    if el is None:
        return None
    val = el.get(q("w:val"))
    if val is None:
        return True
    return val.lower() not in ("0", "false", "off", "none")


class Styles:
    """Resolves style inheritance (basedOn chains) from styles.xml."""

    def __init__(self, doc):
        try:
            self.root = doc.styles.element
        except Exception:  # pragma: no cover - document without styles part
            self.root = None
        self.by_id = {}
        self.default_para = None
        self.default_char = None
        if self.root is None:
            self.defaults_rpr = None
            return
        for s in self.root.findall(q("w:style")):
            sid = s.get(q("w:styleId"))
            self.by_id[sid] = s
            if s.get(q("w:default")) in ("1", "true"):
                if s.get(q("w:type")) == "paragraph":
                    self.default_para = sid
                elif s.get(q("w:type")) == "character":
                    self.default_char = sid
        self.defaults_rpr = self.root.find("%s/%s/%s" % (q("w:docDefaults"), q("w:rPrDefault"), q("w:rPr")))

    def chain(self, sid):
        seen = set()
        while sid and sid in self.by_id and sid not in seen:
            seen.add(sid)
            st = self.by_id[sid]
            yield st
            sid = wval(st.find(q("w:basedOn")))

    def name(self, sid) -> str:
        st = self.by_id.get(sid)
        if st is None:
            return sid or ""
        return wval(st.find(q("w:name")), sid) or ""

    def find_by_name(self, name: str):
        name = name.lower()
        for sid, st in self.by_id.items():
            if (wval(st.find(q("w:name")), "") or "").lower() == name:
                return sid
        return None

    def rpr_prop(self, sid, prop: str):
        for st in self.chain(sid):
            rpr = st.find(q("w:rPr"))
            if rpr is not None:
                el = rpr.find(q(prop))
                if el is not None:
                    return el
        return None

    def ppr_prop(self, sid, prop: str):
        for st in self.chain(sid):
            ppr = st.find(q("w:pPr"))
            if ppr is not None:
                el = ppr.find(q(prop))
                if el is not None:
                    return el
        return None

    def heading_level(self, sid):
        """0 for Title, 1-9 for headings, None otherwise."""
        if not sid:
            return None
        for st in self.chain(sid):
            nm = (wval(st.find(q("w:name")), "") or "").strip().lower()
            if nm == "title":
                return 0
            m = re.fullmatch(r"heading\s*([1-9])", nm)
            if m:
                return int(m.group(1))
        ol = self.ppr_prop(sid, "w:outlineLvl")
        if ol is not None:
            try:
                lvl = int(wval(ol))
                if 0 <= lvl <= 8:
                    return lvl + 1
            except (TypeError, ValueError):
                pass
        return None

    def is_caption(self, sid) -> bool:
        for st in self.chain(sid):
            if (wval(st.find(q("w:name")), "") or "").strip().lower() == "caption":
                return True
        return False


class Numbering:
    """Looks up list formats (bullet vs numbered) from numbering.xml."""

    def __init__(self, doc):
        from docx.opc.constants import RELATIONSHIP_TYPE as RT

        self.root = None
        try:
            part = doc.part.part_related_by(RT.NUMBERING)
            self.root = part.element
        except (KeyError, Exception):
            self.root = None
        self.num_to_abs = {}
        self.abstract = {}
        if self.root is None:
            return
        for an in self.root.findall(q("w:abstractNum")):
            self.abstract[an.get(q("w:abstractNumId"))] = an
        for num in self.root.findall(q("w:num")):
            self.num_to_abs[num.get(q("w:numId"))] = wval(num.find(q("w:abstractNumId")))

    def fmt(self, num_id, ilvl) -> str | None:
        if self.root is None or num_id in (None, "0"):
            return None
        an = self.abstract.get(self.num_to_abs.get(num_id))
        if an is None:
            return None
        link = an.find(q("w:numStyleLink"))
        for lvl in an.findall(q("w:lvl")):
            if lvl.get(q("w:ilvl")) == str(ilvl or 0):
                return wval(lvl.find(q("w:numFmt")), "decimal")
        if link is not None:
            return "bullet"
        return "decimal"
