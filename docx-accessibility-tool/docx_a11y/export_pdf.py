"""Accessible (tagged, PDF/UA-1) PDF export via WeasyPrint, plus a structural checker."""
from __future__ import annotations

import io

from . import export_html


def to_pdf(model, path=None):
    from weasyprint import HTML

    html = export_html.render(model)
    pdf = HTML(string=html, base_url=".").write_pdf(
        target=None, pdf_variant="pdf/ua-1", pdf_tags=True, custom_metadata=True)
    pdf = _post_process(pdf, model)
    if path:
        with open(path, "wb") as f:
            f.write(pdf)
    return pdf


def _post_process(pdf_bytes, model):
    """Make sure the document-level accessibility flags are present."""
    import pikepdf

    with pikepdf.open(io.BytesIO(pdf_bytes)) as pdf:
        root = pdf.Root
        lang = model.language or "en-GB"
        root.Lang = pikepdf.String(lang)
        vp = root.get("/ViewerPreferences") or pikepdf.Dictionary()
        vp.DisplayDocTitle = True
        root.ViewerPreferences = vp
        mi = root.get("/MarkInfo") or pikepdf.Dictionary()
        mi.Marked = True
        root.MarkInfo = mi
        title = model.title or (model.title_block.plain_text().strip() if model.title_block is not None else "")
        with pdf.open_metadata(set_pikepdf_as_editor=False) as meta:
            if title:
                meta["dc:title"] = title
        if title:
            pdf.docinfo["/Title"] = title
        if model.author:
            pdf.docinfo["/Author"] = model.author
        out = io.BytesIO()
        pdf.save(out)
        return out.getvalue()


def check_pdf(pdf_bytes):
    """Inspect the PDF and report on the accessibility essentials. Returns list of (ok, message)."""
    import pikepdf

    results = []
    with pikepdf.open(io.BytesIO(pdf_bytes)) as pdf:
        root = pdf.Root
        marked = bool(root.get("/MarkInfo", {}).get("/Marked", False))
        results.append((marked, "Tagged PDF (MarkInfo /Marked true)"))
        has_tree = "/StructTreeRoot" in root
        results.append((has_tree, "Structure tree present"))
        lang = str(root.get("/Lang", ""))
        results.append((bool(lang), f"Document language set ({lang or 'missing'})"))
        title = str(pdf.docinfo.get("/Title", "")) if pdf.docinfo else ""
        results.append((bool(title), f"Document title set ({title or 'missing'})"))
        ddt = bool(root.get("/ViewerPreferences", {}).get("/DisplayDocTitle", False))
        results.append((ddt, "Viewer shows title instead of file name (DisplayDocTitle)"))
        with pdf.open_metadata() as meta:
            pdfua = meta.get("pdfuaid:part")
        results.append((pdfua == "1", f"PDF/UA identifier in metadata ({pdfua or 'missing'})"))
        counts = {}
        figures_without_alt = 0
        if has_tree:
            stack = [root.StructTreeRoot]
            seen = set()
            while stack:
                node = stack.pop()
                try:
                    objgen = node.objgen
                    if objgen != (0, 0):
                        if objgen in seen:
                            continue
                        seen.add(objgen)
                except Exception:
                    pass
                if isinstance(node, pikepdf.Dictionary):
                    s = node.get("/S")
                    if s is not None:
                        name = str(s).lstrip("/")
                        counts[name] = counts.get(name, 0) + 1
                        if name == "Figure" and not str(node.get("/Alt", "")).strip() \
                                and not str(node.get("/ActualText", "")).strip():
                            figures_without_alt += 1
                    k = node.get("/K")
                    if k is not None:
                        if isinstance(k, pikepdf.Array):
                            stack.extend(x for x in k if isinstance(x, (pikepdf.Dictionary, pikepdf.Array)))
                        elif isinstance(k, pikepdf.Dictionary):
                            stack.append(k)
                elif isinstance(node, pikepdf.Array):
                    stack.extend(x for x in node if isinstance(x, (pikepdf.Dictionary, pikepdf.Array)))
        heads = sum(v for k, v in counts.items() if k.startswith("H") and k[1:].isdigit())
        results.append((heads > 0, f"Heading tags: {heads}"))
        results.append((figures_without_alt == 0,
                        f"Figures tagged: {counts.get('Figure', 0)}, without alt text: {figures_without_alt}"))
        results.append((True, f"Tables tagged: {counts.get('Table', 0)}, header cells (TH): {counts.get('TH', 0)}"))
        results.append((True, f"Lists tagged: {counts.get('L', 0)}, links tagged: {counts.get('Link', 0)}"))
        fonts_ok = True
        for page in pdf.pages:
            res = page.get("/Resources", {})
            for _, font in (res.get("/Font", {}) or {}).items():
                desc = font.get("/FontDescriptor")
                if desc is None and "/DescendantFonts" in font:
                    desc = font.DescendantFonts[0].get("/FontDescriptor")
                if desc is not None and not any(k in desc for k in ("/FontFile", "/FontFile2", "/FontFile3")):
                    fonts_ok = False
        results.append((fonts_ok, "All fonts embedded"))
        results.append((True, f"Pages: {len(pdf.pages)}"))
    return results
