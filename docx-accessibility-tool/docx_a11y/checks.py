"""Accessibility checks against WCAG 2.2 AA and GOV.UK / Scottish Government content guidance."""
from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass, field
from typing import Any

from .charts import summarise
from .extract import iter_all
from .model import Chart, Heading, Image, ListItem, Paragraph, SmartArt, Table, TextBox

ERROR, WARNING, ADVICE = "error", "warning", "advice"
SEVERITY_ORDER = {ERROR: 0, WARNING: 1, ADVICE: 2}

# Fix modes
AUTO = "auto"            # safe, deterministic: applied by "fix all"
SUGGESTED = "suggested"  # a judgement call with a default answer: applied by "fix all" only when accepting suggestions
INPUT = "input"          # needs a person to type something (a suggestion may be pre-filled)
MANUAL = "manual"        # no automatic fix: guidance only


@dataclass
class Fix:
    action: str
    mode: str
    label: str
    input_label: str = ""
    suggestion: str = ""
    choices: list = field(default_factory=list)   # [(value, label)]
    multiline: bool = False


@dataclass
class Issue:
    code: str
    severity: str
    title: str
    message: str
    wcag: str
    location: str
    snippet: str = ""
    fix: Fix | None = None
    target: Any = None
    id: str = ""
    image_id: str = ""
    blocks_export: bool = False

    def to_dict(self):
        d = {k: getattr(self, k) for k in ("id", "code", "severity", "title", "message", "wcag",
                                            "location", "snippet", "image_id", "blocks_export")}
        if self.fix:
            d["fix"] = {k: getattr(self.fix, k) for k in ("action", "mode", "label", "input_label",
                                                         "suggestion", "choices", "multiline")}
        return d


WCAG = {
    "alt": "WCAG 1.1.1 Non-text content (A)",
    "info": "WCAG 1.3.1 Info and relationships (A)",
    "seq": "WCAG 1.3.2 Meaningful sequence (A)",
    "sensory": "WCAG 1.3.3 Sensory characteristics (A)",
    "contrast": "WCAG 1.4.3 Contrast (minimum) (AA)",
    "resize": "WCAG 1.4.4 Resize text (AA)",
    "visual": "WCAG 1.4.8 Visual presentation (AAA) / GOV.UK style",
    "title": "WCAG 2.4.2 Page titled (A)",
    "link": "WCAG 2.4.4 Link purpose (in context) (A)",
    "headings": "WCAG 2.4.6 Headings and labels (AA)",
    "lang": "WCAG 3.1.1 Language of page (A)",
    "plain": "GOV.UK / gov.scot plain English guidance",
}

GENERIC_ALT = {"image", "picture", "photo", "photograph", "graphic", "img", "chart", "graph", "figure",
               "logo", "icon", "diagram", "screenshot", "untitled", "alt text", "placeholder"}
VAGUE_LINKS = {"click here", "here", "read more", "more", "more info", "more information", "this link",
               "link", "this", "this page", "go", "find out more", "learn more", "click", "details",
               "info", "this document", "download"}
FAKE_BULLET = re.compile(r"^\s*([•●◦▪■–—\-\*·‣⁃➢>o])\s+")
FAKE_NUMBER = re.compile(r"^\s*(\(?\d{1,2}[.)]|\(?[a-z][.)]|\(?[ivx]{1,4}[.)])\s+")
FILENAME_RE = re.compile(r"^[\w\-. ]+\.(png|jpe?g|gif|bmp|tiff?|emf|wmf|svg|webp)$", re.I)


def _snippet(text, n=90):
    text = re.sub(r"\s+", " ", text or "").strip()
    return text if len(text) <= n else text[: n - 1] + "…"


def _lum(hexcol):
    def ch(c):
        c = c / 255
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = (int(hexcol[i:i + 2], 16) for i in (0, 2, 4))
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)


def contrast_ratio(fg, bg="FFFFFF"):
    l1, l2 = sorted((_lum(fg), _lum(bg)), reverse=True)
    return (l1 + 0.05) / (l2 + 0.05)


class Locator:
    """Tracks where we are in the document to give human-readable locations."""

    def __init__(self):
        self.heading = None
        self.para_no = 0

    def describe(self, extra=""):
        where = f"under “{_snippet(self.heading, 50)}”" if self.heading else "at the start of the document"
        return f"{extra + ' ' if extra else ''}{where}".strip()


def audit(model):
    issues: list[Issue] = []
    add = issues.append

    # ---------------------------------------------------------- document level
    title_suggestion = model.title_block.plain_text().strip() if model.title_block is not None else ""
    if not title_suggestion:
        first_h = next((b for b in model.blocks if isinstance(b, Heading) and b.plain_text().strip()), None)
        title_suggestion = first_h.plain_text().strip() if first_h else ""
    if not model.title:
        add(Issue("DOC_TITLE", ERROR, "Document title is missing",
                  "The document has no title in its properties. Screen readers and PDF viewers announce this "
                  "title, and it becomes the PDF title.", WCAG["title"], "Document properties",
                  fix=Fix("set_title", INPUT if not title_suggestion else SUGGESTED, "Set document title",
                          "Document title", title_suggestion), target=model))
    lang = (model.language or "").strip()
    if not lang:
        add(Issue("DOC_LANG", ERROR, "Document language is not set",
                  "Without a language, screen readers may pronounce the text incorrectly.", WCAG["lang"],
                  "Document properties", fix=Fix("set_language", AUTO, "Set language to English (UK)",
                                                 "Language code", "en-GB"), target=model))
    elif lang.lower() != "en-gb" and lang.lower().startswith("en"):
        add(Issue("DOC_LANG_REGION", ADVICE, f"Document language is {lang}",
                  "GOV.UK and gov.scot content is written in UK English (en-GB).", WCAG["lang"],
                  "Document properties", fix=Fix("set_language", AUTO, "Change language to en-GB",
                                                 "Language code", "en-GB"), target=model))

    headings = [b for b in model.blocks if isinstance(b, Heading)]
    if not [h for h in headings if h.level >= 1]:
        add(Issue("NO_HEADINGS", ERROR, "Document has no headings",
                  "Use Word heading styles (Heading 1, Heading 2…) so people can navigate by heading. "
                  "Check the ‘text that looks like a heading’ issues below.",
                  WCAG["info"], "Whole document", fix=Fix("none", MANUAL, "Apply heading styles in Word")))
    if model.alt_chunks:
        add(Issue("ALT_CHUNK", WARNING, "Embedded document content",
                  f"{model.alt_chunks} embedded document chunk(s) could not be read. Open the document in Word and "
                  "save it to merge them into the main text.", WCAG["info"], "Whole document",
                  fix=Fix("none", MANUAL, "Re-save in Word")))
    if model.has_header_footer_text:
        add(Issue("HEADER_FOOTER", ADVICE, "Content in headers or footers",
                  "Headers and footers are not read in order by assistive technology and are not carried into "
                  "the PDF or web exports. Make sure nothing important is only in a header or footer.",
                  WCAG["seq"], "Headers/footers", fix=Fix("none", MANUAL, "Move important text into the body")))

    # ---------------------------------------------------------- walk content
    loc = Locator()
    prev_level = None
    h1_count = 0
    empty_run = []

    def flush_empty():
        if len(empty_run) >= 2:
            add(Issue("EMPTY_PARAS", WARNING, "Blank paragraphs used for spacing",
                      f"{len(empty_run)} empty paragraphs in a row. Screen readers announce each one as ‘blank’. "
                      "Use paragraph spacing instead.", WCAG["info"], loc.describe(),
                      fix=Fix("remove_empty", AUTO, "Remove the empty paragraphs"), target=list(empty_run)))
        empty_run.clear()

    def check_block(b, in_table=False, in_note=False):
        nonlocal prev_level, h1_count
        if not isinstance(b, Paragraph) or isinstance(b, Heading):
            fake_lists.append(None)
        if isinstance(b, Paragraph) and not isinstance(b, Heading) and not b.plain_text().strip() \
                and not any(s.footnote for s in b.spans):
            if not in_table and not in_note:
                empty_run.append(b.el)
            return
        if not in_table:
            flush_empty()

        if isinstance(b, Heading):
            text = b.plain_text().strip()
            if not text:
                add(Issue("HEADING_EMPTY", WARNING, "Empty heading",
                          "A heading style is applied to an empty paragraph. Screen readers announce it as a heading with no text.",
                          WCAG["headings"], loc.describe(), fix=Fix("unheading", AUTO, "Change to normal text"), target=b))
                return
            if b.level >= 1 and not in_table:
                if b.level == 1:
                    h1_count += 1
                if prev_level is not None and b.level > prev_level + 1:
                    add(Issue("HEADING_SKIP", ERROR, f"Heading level skipped (H{prev_level} → H{b.level})",
                              "Headings must go down one level at a time so the structure makes sense.",
                              WCAG["info"], loc.describe(), snippet=_snippet(text),
                              fix=Fix("set_heading", AUTO, f"Change to Heading {prev_level + 1}",
                                      "Heading level", str(prev_level + 1),
                                      choices=[(str(i), f"Heading {i}") for i in range(1, min(prev_level + 1, 6) + 1)]),
                              target=b))
                    prev_level = prev_level + 1
                else:
                    prev_level = b.level
                if len(text) > 120:
                    add(Issue("HEADING_LONG", ADVICE, "Very long heading",
                              "Headings should be short and describe the section.", WCAG["headings"],
                              loc.describe(), snippet=_snippet(text), fix=Fix("none", MANUAL, "Shorten the heading")))
            loc.heading = text
            if in_table:
                add(Issue("HEADING_IN_TABLE", WARNING, "Heading inside a table",
                          "Headings inside table cells confuse navigation.", WCAG["info"], loc.describe(),
                          snippet=_snippet(text), fix=Fix("unheading", SUGGESTED, "Change to normal text"), target=b))
            return

        if isinstance(b, Paragraph):
            check_text(b, in_table, in_note)
            return

        if isinstance(b, Image):
            check_image(b)
            return

        if isinstance(b, Table):
            check_table(b)
            for row in b.rows:
                for cell in row:
                    for inner in cell.blocks:
                        check_block(inner, in_table=True, in_note=in_note)
            return

        if isinstance(b, TextBox):
            add(Issue("TEXT_BOX", WARNING, "Text in a text box or shape",
                      "Text boxes can be read out of order or skipped. The text is exported in place, but it is "
                      "better to move it into the body text.", WCAG["seq"], loc.describe(),
                      snippet=_snippet(" ".join(x.plain_text() for x in b.blocks if hasattr(x, "spans"))),
                      fix=Fix("unbox", SUGGESTED, "Move text out of the text box into the body"), target=b))
            for inner in b.blocks:
                check_block(inner, in_table=in_table, in_note=in_note)

    def check_text(p, in_table, in_note):
        text = p.plain_text()
        stripped = text.strip()
        # fake headings
        if not in_table and not in_note and not isinstance(p, ListItem) and not p.is_caption:
            visible = [s for s in p.spans if s.text.strip()]
            all_bold = visible and all(s.bold for s in visible)
            big = visible and all((s.size_pt or 0) >= 14 for s in visible)
            if (all_bold or big) and len(stripped) <= 100 and not stripped.endswith((".", ":", ";", ",")) \
                    and len(stripped.split()) <= 14:
                lvl = min((prev_level or 0) + 1, 6) if prev_level else 2 if model.title_mode == "style" else 1
                lvl = max(1, min(lvl, 6))
                add(Issue("FAKE_HEADING", WARNING, "Text that looks like a heading",
                          "This line is formatted to look like a heading (bold or large) but uses a normal style, "
                          "so screen reader users cannot navigate to it.", WCAG["info"], loc.describe(),
                          snippet=_snippet(stripped),
                          fix=Fix("set_heading", SUGGESTED, f"Make it Heading {lvl}", "Heading level", str(lvl),
                                  choices=[(str(i), f"Heading {i}") for i in range(1, 7)] + [("0", "Keep as normal text")]),
                          target=p))
        # fake lists
        if not isinstance(p, ListItem) and (FAKE_BULLET.match(text) or FAKE_NUMBER.match(text)):
            fake_lists.append((p, loc.describe(), bool(FAKE_NUMBER.match(text) and not FAKE_BULLET.match(text))))
        else:
            fake_lists.append(None)
        # links
        for s in p.spans:
            if s.link and s.text.strip():
                lt = re.sub(r"[^\w\s]", "", s.text.strip().lower()).strip()
                if lt in VAGUE_LINKS:
                    add(Issue("LINK_VAGUE", ERROR, f"Link text “{s.text.strip()}” does not describe the destination",
                              "Link text must make sense out of context, for example ‘beekeeping guidance’ "
                              "rather than ‘click here’.", WCAG["link"], loc.describe(),
                              snippet=_snippet(text), fix=Fix("link_text", INPUT, "Rewrite the link text",
                                                              "New link text", "", ), target=s))
                elif re.match(r"^(https?://|www\.)\S+$", s.text.strip()) and len(s.text.strip()) > 30:
                    add(Issue("LINK_URL", WARNING, "Long web address used as link text",
                              "Screen readers read the whole address aloud. Use a description of the page instead.",
                              WCAG["link"], loc.describe(), snippet=_snippet(s.text),
                              fix=Fix("link_text", INPUT, "Replace with descriptive text", "New link text", ""),
                              target=s))
        # contrast
        reported_contrast = False
        for s in p.spans:
            if s.color and s.text.strip() and not reported_contrast:
                ratio = contrast_ratio(s.color, s.background or "FFFFFF")
                large = (s.size_pt or 11) >= 18 or ((s.size_pt or 11) >= 14 and s.bold)
                need = 3.0 if large else 4.5
                if ratio < need:
                    reported_contrast = True
                    add(Issue("CONTRAST", ERROR, f"Low colour contrast ({ratio:.1f}:1)",
                              f"Text colour #{s.color} on #{s.background or 'FFFFFF'} needs at least {need}:1.",
                              WCAG["contrast"], loc.describe(), snippet=_snippet(s.text),
                              fix=Fix("fix_contrast", AUTO, "Darken the text colour to pass"), target=p))
        # formatting advice
        letters = re.sub(r"[^A-Za-z]", "", text)
        if len(letters) >= 20 and len(stripped.split()) >= 3 and (letters.isupper() or all(s.caps for s in p.spans if s.text.strip())):
            add(Issue("ALL_CAPS", WARNING, "Text in capital letters",
                      "Capitals are harder to read and some screen readers spell them out letter by letter.",
                      WCAG["plain"], loc.describe(), snippet=_snippet(text),
                      fix=Fix("sentence_case", SUGGESTED, "Convert to sentence case"), target=p))
        if any(s.underline and not s.link and s.text.strip() for s in p.spans):
            add(Issue("UNDERLINE", WARNING, "Underlined text that is not a link",
                      "Underlined text looks like a link. Use bold sparingly for emphasis instead.",
                      WCAG["plain"], loc.describe(), snippet=_snippet(text),
                      fix=Fix("remove_underline", AUTO, "Remove underline"), target=p))
        if p.align == "both" or p.align == "distribute":
            add(Issue("JUSTIFIED", WARNING, "Justified text",
                      "Justified text creates uneven gaps between words that make reading harder, especially for dyslexic readers.",
                      WCAG["visual"], loc.describe(), snippet=_snippet(text),
                      fix=Fix("align_left", AUTO, "Align left"), target=p))
        italic_chars = sum(len(s.text) for s in p.spans if s.italic)
        if italic_chars > 120:
            add(Issue("ITALIC", ADVICE, "Long passage in italics",
                      "Italics are harder to read. GOV.UK style avoids italics.", WCAG["plain"], loc.describe(),
                      snippet=_snippet(text), fix=Fix("remove_italic", SUGGESTED, "Remove italics"), target=p))
        sizes = [s.size_pt for s in p.spans if s.size_pt and s.text.strip()]
        if sizes and min(sizes) < 10 and not in_note:
            add(Issue("SMALL_TEXT", WARNING, f"Small text ({min(sizes):g}pt)",
                      "Use at least 12pt for body text in documents (11pt minimum).", WCAG["visual"], loc.describe(),
                      snippet=_snippet(text), fix=Fix("min_size", AUTO, "Increase to 12pt"), target=p))
        if not in_table:
            for sentence in re.split(r"(?<=[.!?])\s+", stripped):
                words = len(sentence.split())
                if words > 30:
                    add(Issue("LONG_SENTENCE", ADVICE, f"Long sentence ({words} words)",
                              "GOV.UK recommends sentences of 25 words or fewer for plain English.",
                              WCAG["plain"], loc.describe(), snippet=_snippet(sentence),
                              fix=Fix("none", MANUAL, "Split into shorter sentences")))
                    break
        if re.search(r"\b(see|shown|click|press)\b[^.]{0,30}\b(left|right|above|below|red|green|colou?red)\b", stripped, re.I) \
                and re.search(r"\b(red|green|blue|colou?red|left|right)\b", stripped, re.I):
            add(Issue("SENSORY", ADVICE, "Instruction relies on position or colour",
                      "Do not rely only on colour, shape or position (‘see the red box on the right’).",
                      WCAG["sensory"], loc.describe(), snippet=_snippet(stripped),
                      fix=Fix("none", MANUAL, "Describe the item by name or heading")))

    def check_image(img):
        kind = {"chart": "Chart", "smartart": "SmartArt graphic"}.get(img.kind, "Image")
        loc_txt = loc.describe(f"{kind} {img.id.split('-')[-1]}")
        alt = (img.alt or "").strip()
        if isinstance(img, Chart):
            suggestion = summarise(img)
        elif isinstance(img, SmartArt):
            suggestion = "Diagram: " + "; ".join(img.texts[:12]) if img.texts else ""
        else:
            suggestion = img.caption if img.caption and len(img.caption) > 5 else ""
        if not alt:
            msg = (f"Every {kind.lower()} must have alt text describing its content and purpose. ")
            if img.decorative:
                msg += "It is marked as decorative, but this tool requires alt text for every image."
            mode = SUGGESTED if suggestion else INPUT
            add(Issue("ALT_MISSING", ERROR, f"{kind} has no alt text", msg, WCAG["alt"], loc_txt,
                      snippet=img.caption or img.name,
                      fix=Fix("set_alt", mode, "Add alt text", "Alt text", suggestion, multiline=True),
                      target=img, image_id=img.id, blocks_export=True))
        else:
            low = alt.lower().strip(" .")
            problem = None
            if FILENAME_RE.match(alt) or low in GENERIC_ALT or re.fullmatch(r"(picture|image|chart|graphic)\s*\d*", low):
                problem = "is a file name or generic word, which tells people nothing about the image"
            elif len(alt) < 5:
                problem = "is too short to be meaningful"
            elif re.match(r"^(an? )?(image|picture|photo|graphic) of\b", low):
                problem = "starts with ‘image of’ – screen readers already announce it as an image"
            if problem:
                add(Issue("ALT_POOR", ERROR, f"{kind} alt text is not meaningful",
                          f"The alt text “{_snippet(alt, 60)}” {problem}.", WCAG["alt"], loc_txt,
                          snippet=alt, fix=Fix("set_alt", INPUT, "Rewrite alt text", "Alt text",
                                               suggestion, multiline=True),
                          target=img, image_id=img.id, blocks_export=FILENAME_RE.match(alt) is not None or low in GENERIC_ALT))
            elif len(alt) > 250 and not isinstance(img, Chart):
                add(Issue("ALT_LONG", ADVICE, f"{kind} alt text is very long ({len(alt)} characters)",
                          "Keep alt text concise (about 150 characters). Put longer descriptions in the body text.",
                          WCAG["alt"], loc_txt, snippet=_snippet(alt),
                          fix=Fix("set_alt", INPUT, "Shorten alt text", "Alt text", alt, multiline=True),
                          target=img, image_id=img.id))
        if isinstance(img, SmartArt):
            add(Issue("SMARTART", WARNING, "SmartArt graphic",
                      "SmartArt is not accessible. Its text is exported as a list, but consider replacing it with "
                      "text or an image with alt text.", WCAG["info"], loc_txt,
                      fix=Fix("none", MANUAL, "Replace SmartArt with text"), image_id=img.id))
        if img.linked:
            add(Issue("IMAGE_LINKED", WARNING, "Linked (not embedded) image",
                      "This image is linked to an outside file, so it cannot be exported. Insert the picture into "
                      "the document instead.", WCAG["alt"], loc_txt, fix=Fix("none", MANUAL, "Embed the image")))
        if img.floating:
            add(Issue("IMAGE_FLOATING", ADVICE, f"{kind} is not in line with text",
                      "Floating objects can be read out of order. Exports place it where it is anchored.",
                      WCAG["seq"], loc_txt, fix=Fix("inline", AUTO, "Set to ‘In line with text’"), target=img))

    def check_table(t):
        loc_txt = loc.describe(f"Table {t.id.split('-')[-1]}")
        first = " | ".join(c.plain_text() for c in (t.rows[0] if t.rows else []))
        if len(t.rows) <= 1 or t.n_cols <= 1:
            add(Issue("TABLE_LAYOUT", WARNING, "Table with a single row or column",
                      "Tables should only be used for data. Single-row or single-column tables are usually used "
                      "for layout and should be replaced by text.", WCAG["info"], loc_txt, snippet=_snippet(first),
                      fix=Fix("none", MANUAL, "Replace with paragraphs")))
            return
        if t.header_rows == 0:
            add(Issue("TABLE_HEADER", ERROR, "Table has no header row",
                      "Mark the first row as a header row (‘Repeat as header row’) so screen readers announce "
                      "column headings with each cell.", WCAG["info"], loc_txt, snippet=_snippet(first),
                      fix=Fix("table_header", AUTO, "Make the first row a header row"), target=t))
        if t.has_merged:
            add(Issue("TABLE_MERGED", WARNING, "Table has merged or split cells",
                      "Merged cells make tables hard to follow with a screen reader. Simplify the table if you can. "
                      "Exports keep the merges with correct row and column spans.", WCAG["info"], loc_txt,
                      snippet=_snippet(first), fix=Fix("none", MANUAL, "Simplify the table in Word")))
        if t.nested:
            add(Issue("TABLE_NESTED", WARNING, "Table inside a table",
                      "Nested tables are very hard to navigate. Split them into separate tables.", WCAG["info"],
                      loc_txt, fix=Fix("none", MANUAL, "Split into separate tables")))
        if t.header_rows and any(not c.plain_text().strip() for c in t.rows[0]):
            add(Issue("TABLE_EMPTY_HEADER", WARNING, "Empty header cell",
                      "Every column needs a heading so screen readers can announce it.", WCAG["info"], loc_txt,
                      snippet=_snippet(first), fix=Fix("none", MANUAL, "Add column headings")))
        if not t.caption:
            add(Issue("TABLE_CAPTION", ADVICE, "Table has no caption or title",
                      "A short caption helps people decide whether to read the table.", WCAG["info"], loc_txt,
                      snippet=_snippet(first),
                      fix=Fix("table_caption", INPUT, "Add a table title", "Table title", ""), target=t))

    fake_lists: list = []
    for b in model.blocks:
        check_block(b)
    flush_empty()
    for key, blocks in model.footnotes.items():
        for b in blocks:
            check_block(b, in_note=True)

    if h1_count > 1 and model.title_mode == "style":
        pass  # Title style is the H1, Heading 1s become H2 in exports
    # group consecutive fake list paragraphs
    group = []
    for item in fake_lists + [None]:
        if item is not None:
            group.append(item)
            continue
        if group:
            ordered = all(g[2] for g in group)
            add(Issue("FAKE_LIST", WARNING, f"List typed by hand ({len(group)} item{'s' if len(group) > 1 else ''})",
                      "These lines start with typed bullets or numbers. Use Word's list buttons so screen readers "
                      "announce a list and its length.", WCAG["info"], group[0][1],
                      snippet=_snippet(group[0][0].plain_text()),
                      fix=Fix("make_list", SUGGESTED, f"Convert to a {'numbered' if ordered else 'bulleted'} list",
                              "List type", "numbered" if ordered else "bullet",
                              choices=[("bullet", "Bulleted list"), ("numbered", "Numbered list"), ("none", "Leave as is")]),
                      target=[g[0] for g in group]))
        group = []

    _assign_ids(issues)
    issues.sort(key=lambda i: (SEVERITY_ORDER[i.severity]))
    return issues


def _assign_ids(issues):
    seen = {}
    for i in issues:
        base = f"{i.code}|{i.location}|{i.snippet}|{i.image_id}"
        n = seen.get(base, 0)
        seen[base] = n + 1
        i.id = i.code.lower().replace("_", "-") + "-" + hashlib.sha1(f"{base}|{n}".encode()).hexdigest()[:8]


def summary(issues):
    s = {ERROR: 0, WARNING: 0, ADVICE: 0}
    for i in issues:
        s[i.severity] += 1
    s["fixable"] = sum(1 for i in issues if i.fix and i.fix.mode in (AUTO, SUGGESTED, INPUT))
    s["auto"] = sum(1 for i in issues if i.fix and i.fix.mode == AUTO)
    s["export_blockers"] = sum(1 for i in issues if i.blocks_export)
    return s


def export_blockers(issues):
    return [i for i in issues if i.blocks_export]
