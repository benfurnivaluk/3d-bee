# PDF data check

A single-page tool that checks a batch of PDFs against a spreadsheet.

1. **Spreadsheet** (.xlsx, .xls, .csv, .ods): one row per document, with a column holding the PDF's file name (the `.pdf` extension is optional; case, spaces and punctuation in names are forgiven).
2. **PDFs**: drop the files, or **choose (or drag in) one folder** that holds the PDFs and the spreadsheet: subfolders are searched, the spreadsheet is picked up automatically (the newest one if there are several; Excel `~$` lock files and earlier reports are skipped), and duplicate PDF names across subfolders are flagged. Hundreds at a time are fine: they are read in parallel background workers (3 or so), with progress, time left and a Stop button. Tested at 300 PDFs / 1,290 pages in about 4 seconds.
3. **Data points**: tick the columns to look for in each PDF and pick how each is matched:
   - *Auto*: decides per cell (dates, numbers, else text)
   - *Text*: ignores case, accents and punctuation; reports "partly found" when most words are there
   - *Number*: format-independent (£1,240.00 = 1240), with a tolerance; shows the closest number when it misses
   - *Date*: any common layout (03/11/2026, 3 November 2026, 2026-11-03, 3-Nov-26)
   - *Exact text*: case-sensitive
4. **Report**: a files × data-points matrix, a detail table with page numbers and quoted evidence, and an Excel report (Summary, Detail, PDFs not in sheet, About) or CSV.

Everything runs in the browser; no file is uploaded.

## Running it

- **Offline (recommended for local use):** open `pdf-data-check-offline.html` in Chrome, Edge or Firefox; double-clicking works. It is one 2.3 MB file with SheetJS and pdf.js built in, so it needs no internet and no install. Copy it anywhere, including a shared drive or a machine with no network.
- **Online:** `index.html` is the same app but loads SheetJS 0.18.5 and pdf.js 3.11.174 from cdnjs.

To rebuild the offline file after changing `index.html`: `python3 build_offline.py` (uses the copies in `vendor/`; both libraries are Apache-2.0, licences included).

Limits: scanned PDFs with no text layer are flagged, not OCR'd. Number matching ignores sign.

## Artwork proof mode (campaign distribution sheets)

Switches on automatically when the workbook has a sheet with a `SWA FILE NAME` label (e.g. `MAIN DISTRO`), where each artwork asset is a **column**. One record is made per file name (cells holding two names, e.g. `CA-40` and `US-55`, become two records).

Each proof PDF is matched by its file number (`MX-1`, `US-55`, also `372_SW26_VD27_NAM_USA_…` → `US-372`) and its info box is read by position (the labels there are graphics, the values are text). Checks:

| Check | Proof | Sheet |
|---|---|---|
| File name on proof | `File Name :` line, first part | `SWA FILE NAME` |
| UID on proof | `File Name :` line, second part | `UID` |
| Size on proof (in) | `36.34 x 47.36` box (±0.01 in; swapped W/H and disagreeing dimension arrows flagged) | `Width INCHES` × `Height INCHES` |
| Substrate | info box (and file name line) | `Material` |
| Country | info box (and file name line) | from the file number prefix |
| QTY | info box | `Allocation Total`, or the per-country sum of store rows for two-name columns |
| PDF file name | the PDF's own name | contains `SWA FILE NAME` |
