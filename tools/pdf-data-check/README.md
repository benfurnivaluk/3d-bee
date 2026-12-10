# PDF data check

A single-page tool that checks a batch of PDFs against a spreadsheet.

1. **Spreadsheet** (.xlsx, .xls, .csv, .ods): one row per document, with a column holding the PDF's file name (the `.pdf` extension is optional; case, spaces and punctuation in names are forgiven).
2. **PDFs**: drop the files or choose a folder. Hundreds at a time are fine: they are read in parallel background workers (3 or so), with progress, time left and a Stop button. Tested at 300 PDFs / 1,290 pages in about 4 seconds.
3. **Data points**: tick the columns to look for in each PDF and pick how each is matched:
   - *Auto*: decides per cell (dates, numbers, else text)
   - *Text*: ignores case, accents and punctuation; reports "partly found" when most words are there
   - *Number*: format-independent (£1,240.00 = 1240), with a tolerance; shows the closest number when it misses
   - *Date*: any common layout (03/11/2026, 3 November 2026, 2026-11-03, 3-Nov-26)
   - *Exact text*: case-sensitive
4. **Report**: a files × data-points matrix, a detail table with page numbers and quoted evidence, and an Excel report (Summary, Detail, PDFs not in sheet, About) or CSV.

Everything runs in the browser; no file is uploaded. Open `index.html` in a browser (it loads SheetJS 0.18.5 and pdf.js 3.11.174 from cdnjs).

Limits: scanned PDFs with no text layer are flagged, not OCR'd. Number matching ignores sign.
