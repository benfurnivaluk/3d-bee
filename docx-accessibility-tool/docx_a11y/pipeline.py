"""High-level operations shared by the command line and the web app."""
from __future__ import annotations

import csv
import io
import os
import zipfile

from . import checks, export_html, export_md, export_pdf, fixes, report
from .extract import load


class ExportBlocked(Exception):
    def __init__(self, issues):
        self.issues = issues
        names = ", ".join(f"{i.image_id or i.code} ({i.title})" for i in issues)
        super().__init__(f"Export blocked until every image has meaningful alt text: {names}")


def model_from_bytes(data: bytes, name="document.docx"):
    return load(io.BytesIO(data), name)


def save_bytes(model) -> bytes:
    buf = io.BytesIO()
    model.doc.save(buf)
    return buf.getvalue()


def ensure_exportable(model):
    blockers = checks.export_blockers(checks.audit(model))
    if blockers:
        raise ExportBlocked(blockers)


def read_alt_csv(path_or_text):
    """CSV with columns id,alt_text (as written by `docx-a11y images`)."""
    text = open(path_or_text, encoding="utf-8-sig").read() if os.path.exists(path_or_text) else path_or_text
    answers = {}
    for row in csv.DictReader(io.StringIO(text)):
        iid = (row.get("id") or "").strip()
        alt = (row.get("alt_text") or "").strip()
        if iid and alt:
            answers[iid] = alt
    return answers


def alt_csv_template(model):
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["id", "type", "caption", "current_alt", "alt_text"])
    for img in model.images:
        w.writerow([img.id, img.kind, img.caption, img.alt, img.alt])
    return buf.getvalue()


def export_all(model, formats=("pdf", "govuk", "scotgov", "html", "report")):
    """Return dict name -> bytes. Raises ExportBlocked if any image lacks alt text."""
    ensure_exportable(model)
    stem = os.path.splitext(model.source_name)[0] or "document"
    out = {}
    issues = checks.audit(model)
    pdf_checks = None
    if "pdf" in formats:
        pdf = export_pdf.to_pdf(model)
        out[f"{stem}-accessible.pdf"] = pdf
        pdf_checks = export_pdf.check_pdf(pdf)
    if "govuk" in formats:
        out[f"{stem}-govuk.zip"] = export_md.build_package(model, export_md.GOVUK)[0]
    if "scotgov" in formats:
        out[f"{stem}-govscot.zip"] = export_md.build_package(model, export_md.SCOTGOV)[0]
    if "html" in formats:
        out[f"{stem}.html"] = export_html.render(model, preview=True).encode()
    if "report" in formats:
        out[f"{stem}-accessibility-report.html"] = report.to_html(model, issues, pdf_checks=pdf_checks).encode()
        out[f"{stem}-accessibility-report.json"] = report.to_json(model, issues).encode()
    if "docx" in formats:
        out[f"{stem}-accessible.docx"] = save_bytes(model)
    return out, pdf_checks


def bundle(files: dict) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in files.items():
            z.writestr(name, data)
    return buf.getvalue()
