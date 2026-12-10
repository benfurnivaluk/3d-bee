"""Document model produced by the extractor and consumed by checks and exporters.

Every block keeps a reference to the XML element(s) it came from, so fixes can be
written back into the Word document.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass
class Span:
    text: str
    bold: bool = False
    italic: bool = False
    underline: bool = False
    strike: bool = False
    caps: bool = False
    color: str | None = None          # hex RRGGBB or None
    background: str | None = None     # hex RRGGBB or None
    size_pt: float | None = None
    link: str | None = None
    link_el: Any = None               # w:hyperlink element (for fixes)
    footnote: str | None = None       # "fn:3" / "en:2"
    run_el: Any = None                # w:r element


@dataclass
class Block:
    kind: str = "block"

    def plain_text(self) -> str:
        return ""


@dataclass
class Paragraph(Block):
    spans: list = field(default_factory=list)
    el: Any = None
    style_id: str | None = None
    style_name: str = ""
    align: str | None = None
    is_caption: bool = False
    kind: str = "paragraph"

    def plain_text(self) -> str:
        return "".join(s.text for s in self.spans if not s.footnote)


@dataclass
class Heading(Paragraph):
    level: int = 1                # Word level: 0 = Title style, 1..9 = Heading N
    kind: str = "heading"


@dataclass
class ListItem(Paragraph):
    ordered: bool = False
    level: int = 0
    num_id: str | None = None
    kind: str = "listitem"


@dataclass
class Image(Block):
    id: str = ""
    name: str = ""
    alt: str = ""
    title: str = ""
    decorative: bool = False
    data: bytes = b""
    mime: str = "image/png"
    ext: str = "png"
    source_name: str = ""
    width_emu: int | None = None
    height_emu: int | None = None
    floating: bool = False
    linked: bool = False
    caption: str = ""
    alt_targets: list = field(default_factory=list)   # [(element, attribute-name)]
    docpr: Any = None
    para_el: Any = None
    kind: str = "image"

    @property
    def filename(self) -> str:
        return f"{self.id}.{self.ext}"


@dataclass
class Series:
    name: str
    values: list


@dataclass
class Chart(Image):
    chart_type: str = "bar"         # bar | column | line | pie | doughnut | area | scatter | other
    chart_title: str = ""
    categories: list = field(default_factory=list)
    series: list = field(default_factory=list)
    x_title: str = ""
    y_title: str = ""
    kind: str = "chart"


@dataclass
class SmartArt(Image):
    texts: list = field(default_factory=list)
    kind: str = "smartart"


@dataclass
class TextBox(Block):
    blocks: list = field(default_factory=list)
    el: Any = None
    kind: str = "textbox"


@dataclass
class Cell:
    blocks: list
    colspan: int = 1
    rowspan: int = 1
    el: Any = None

    def plain_text(self) -> str:
        return " ".join(b.plain_text() for b in self.blocks if hasattr(b, "plain_text")).strip()


@dataclass
class Table(Block):
    id: str = ""
    rows: list = field(default_factory=list)    # list[list[Cell]]
    row_els: list = field(default_factory=list)
    header_rows: int = 0
    caption: str = ""
    description: str = ""
    el: Any = None
    has_merged: bool = False
    nested: bool = False
    kind: str = "table"

    @property
    def n_cols(self) -> int:
        return max((sum(c.colspan for c in r) for r in self.rows), default=0)


@dataclass
class DocModel:
    blocks: list
    doc: Any
    title: str = ""
    language: str = ""
    author: str = ""
    subject: str = ""
    footnotes: dict = field(default_factory=dict)   # "fn:1" -> list[Block]
    images: list = field(default_factory=list)
    tables: list = field(default_factory=list)
    title_mode: str = "none"                        # style | first-h1 | injected
    title_block: Any = None
    source_name: str = "document.docx"
    has_header_footer_text: bool = False
    alt_chunks: int = 0
