# Word document accessibility checker and exporter

Upload a Word document (.docx). The tool:

1. **Extracts everything**: headings, paragraphs, lists, tables (including merged cells and header rows), images, charts (with their data), SmartArt text, text boxes, hyperlinks, footnotes and endnotes, and equations.
2. **Checks it** against WCAG 2.2 AA and the GOV.UK and gov.scot content guidance, and writes a report (HTML, JSON or Markdown).
3. **Fixes issues** all at once, one by one in a wizard, or in bulk from a spreadsheet. Fixes are written back into the Word file, so you also get a corrected .docx.
4. **Exports**:
   * an **accessible PDF**: tagged, PDF/UA-1, with language, title, bookmarks, alt text on every figure, table headers and an automatic structure check
   * **GOV.UK Markdown** (Govspeak), with images and an alt text sheet
   * **gov.scot Markdown** (CommonMark/GFM with front matter), with images and alt text

**Every image must have alt text.** Exports are refused until every image and chart has meaningful alt text. Missing alt text, file names (`IMG_2041.png`) and generic words ("image", "chart") all block the export. Images marked "decorative" in Word still need alt text.

## Install

Python 3.10 or later.

```bash
cd docx-accessibility-tool
pip install -r requirements.txt
```

WeasyPrint needs Pango; see the [WeasyPrint install guide](https://doc.courtbouillon.org/weasyprint/stable/first_steps.html) for Windows and macOS. LibreOffice is optional. It is only used to convert EMF/WMF pictures to PNG.

## Use it in the browser (wizard)

```bash
python -m docx_a11y serve            # then open http://127.0.0.1:5000
```

* **Report**: score, errors, warnings and advice, each with the location, the WCAG criterion and the fix.
* **Fix all automatically**: applies every safe fix. You can also accept suggested fixes, such as turning bold lines into headings, typed bullets into real lists, chart summaries into alt text and the first heading into the document title.
* **Step-by-step wizard**: shows one issue at a time with a preview, a pre-filled suggestion, and *Apply*, *Skip* and *Undo*.
* **Alt text for all images**: one page with every image and chart and a text box for each.
* **Download**: the fixed .docx, the PDF, the GOV.UK .zip, the gov.scot .zip, the report, or everything in one .zip. There is also a *Check the PDF* page.

Documents are held in memory only and nothing is stored on disk.

## Use it from the command line

```bash
# 1. Report
python -m docx_a11y audit report.docx --html report.html --json report.json

# 2a. Fix everything automatically, then step through what's left
python -m docx_a11y fix report.docx -o report-fixed.docx --wizard

# 2b. Or bulk alt text through a spreadsheet
python -m docx_a11y images report.docx -o alt.csv --dump images/   # fill in the alt_text column
python -m docx_a11y fix report.docx --alt-csv alt.csv --title "Annual report 2025"

# 3. Export (refused if any image lacks alt text)
python -m docx_a11y export report-fixed.docx -d out/

# Or do it all in one go
python -m docx_a11y run report.docx --alt-csv alt.csv -d out/
```

`--answers answers.json` takes `{"<issue id or image id>": "value"}` for unattended runs. `--no-suggestions` applies only the fully automatic fixes.

## What it checks

| Check | Severity | Fix |
|---|---|---|
| Image or chart with no alt text, a file name, or a generic word | Error (blocks export) | Type alt text. Chart summaries and captions are suggested |
| Alt text over 250 characters, or starting "image of" | Advice/Error | Rewrite |
| No document title | Error | Suggested from the Title or first heading |
| No language, or a non-UK English language | Error/Advice | Automatic (en-GB) |
| No headings, skipped heading levels, empty headings, headings in tables | Error/Warning | Automatic or one click |
| Bold or large text used as a heading | Warning | One click (choose the level) |
| Bullets or numbers typed by hand | Warning | One click: converts to a real Word list |
| Table without a header row | Error | Automatic: marks the row "Repeat as header row" |
| Merged cells, nested tables, single-row or single-column layout tables, empty header cells, no caption | Warning/Advice | Caption by input. The others need a manual fix |
| Vague link text ("click here") or a long raw URL as link text | Error/Warning | Type new text |
| Text colour contrast below 4.5:1 (3:1 for large text) | Error | Automatic: darkens the colour |
| Text in capitals, underlined non-links, justified text, long italics, text under 10pt | Warning/Advice | Automatic or one click |
| Text boxes, floating images, SmartArt, linked images, content in headers and footers | Warning/Advice | Text boxes are moved inline and floating images set in line with text |
| Sentences over 30 words, instructions that rely on colour or position | Advice | Manual (plain English) |

## Exports in detail

### Accessible PDF

The PDF is built from semantic HTML with WeasyPrint as PDF/UA-1:

* a full tag tree (H1 to H6, P, L/LI, Table/TH/TD, Figure with Alt, Link)
* `/Lang`, the title with DisplayDocTitle, and the PDF/UA identifier in the XMP metadata
* embedded fonts (Liberation Sans, which has the same metrics as Arial), bookmarks from the headings, and page numbers
* charts redrawn from their data in colour-blind-safe colours and patterns, followed by a data table
* footnotes as a numbered Notes section, with links back to the text

`python -m docx_a11y export` and the *Check the PDF* page re-open the PDF and verify the essentials. Before publishing, also run [PAC](https://pac.pdf-accessibility.org/) or veraPDF and test with a screen reader.

### GOV.UK (Govspeak)

* Headings start at `##`, because the title goes in the publisher's Title field. Levels deeper than H4 are capped at H4.
* Bold and italics are removed, in line with the GOV.UK style guide.
* Images become `[Image: image-1.png]` markers. Upload each file from `images/` with its alt text from `images/alt-text.csv`.
* Bar and column charts become a data table followed by `{barchart}`. Other charts become an image plus a data table.
* Footnotes use `[^1]`. Text boxes become `^callouts^`.
* `PUBLISHING-NOTES.md` lists anything to check by hand, such as merged table cells.

### gov.scot

* YAML front matter holds the title, language and summary. Headings start at `##`.
* Images are inline: `![alt text](images/image-1.png)`. Captions are kept in italics.
* Charts become an image plus a data table. Bold is kept and italics are removed.

## Layout

```
docx_a11y/
  extract.py      .docx -> model (keeps XML references so fixes can be written back)
  checks.py       the accessibility rules, each with its fix
  fixes.py        fixes applied to the Word XML, plus "fix all"
  charts.py       chart XML parsing, alt text summaries, redrawing
  export_html.py  semantic HTML (the source for the PDF and the preview)
  export_pdf.py   PDF/UA export and PDF structure checker
  export_md.py    GOV.UK Govspeak and gov.scot Markdown packages
  report.py       HTML, JSON and Markdown reports
  web.py          Flask wizard (templates/)
  __main__.py     command line
tests/
  make_sample.py  builds samples/sample-inaccessible.docx, a document with many problems
  test_pipeline.py
```

Run the tests with `python -m pytest tests`.

## Limits

* The tool cannot judge whether alt text is accurate, or whether your writing is clear. A person still needs to review both.
* .doc (Word 97 to 2003) files must be saved as .docx first.
* Equations are exported as plain text.
* Headers and footers are flagged but not exported, because in PDF and HTML they are decoration.
* Contrast is checked against the text's own background or a white page. Text inside images is not checked.
