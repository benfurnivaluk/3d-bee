import io
import os
import re
import sys
import zipfile

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "tests"))

from docx_a11y import checks, export_html, export_md, export_pdf, fixes, pipeline  # noqa: E402
from docx_a11y.extract import iter_all, load  # noqa: E402

import make_sample  # noqa: E402

ALTS = {"image-1": "Rows of hives at a heather moorland apiary",
        "image-2": "A wooden hive frame covered in capped honey cells"}


@pytest.fixture(scope="session")
def sample(tmp_path_factory):
    return make_sample.build(str(tmp_path_factory.mktemp("s") / "sample.docx"))


@pytest.fixture(scope="session")
def fixed(sample):
    model, log = fixes.fix_all(lambda: load(sample), answers=ALTS)
    return model, log


def codes(issues):
    return {i.code for i in issues}


def test_extracts_all_content(sample):
    m = load(sample)
    kinds = [b.kind for b in iter_all(m.blocks)]
    assert kinds.count("table") == 2
    assert kinds.count("image") == 2 and kinds.count("chart") == 1
    chart = next(i for i in m.images if i.kind == "chart")
    assert chart.categories == ["Highlands", "Lothian", "Fife", "Borders"]
    assert [s.name for s in chart.series] == ["2024", "2025"]
    assert "fn:1" in m.footnotes
    text = " ".join(b.plain_text() for b in iter_all(m.blocks) if hasattr(b, "spans"))
    for phrase in ("Colony numbers grew", "Varroa levels fell", "Foulbrood", "non-refundable"):
        assert phrase in text


def test_audit_finds_expected_problems(sample):
    found = codes(checks.audit(load(sample)))
    for c in ("DOC_TITLE", "ALT_MISSING", "ALT_POOR", "HEADING_SKIP", "FAKE_HEADING", "FAKE_LIST",
              "TABLE_HEADER", "TABLE_MERGED", "LINK_VAGUE", "LINK_URL", "CONTRAST", "ALL_CAPS",
              "JUSTIFIED", "UNDERLINE", "SMALL_TEXT", "EMPTY_PARAS", "LONG_SENTENCE"):
        assert c in found, c


def test_export_blocked_without_alt_text(sample):
    with pytest.raises(pipeline.ExportBlocked):
        pipeline.export_all(load(sample), ("pdf",))


def test_fix_all_resolves_issues(fixed):
    model, log = fixed
    left = codes(checks.audit(model))
    for c in ("DOC_TITLE", "ALT_MISSING", "ALT_POOR", "HEADING_SKIP", "FAKE_HEADING", "FAKE_LIST",
              "TABLE_HEADER", "CONTRAST", "ALL_CAPS", "JUSTIFIED", "UNDERLINE", "SMALL_TEXT", "EMPTY_PARAS"):
        assert c not in left, c
    assert "LINK_VAGUE" in left  # needs a person
    assert all(i.alt for i in model.images)


def test_one_by_one_fix(sample):
    m = load(sample)
    issue = next(i for i in checks.audit(m) if i.code == "LINK_VAGUE")
    with pytest.raises(fixes.FixError):
        fixes.apply_fix(m, issue, "click here")
    fixes.apply_fix(m, issue, "provisional colony data")
    m2 = fixes._reload(m)
    assert "LINK_VAGUE" not in codes(checks.audit(m2))
    assert "provisional colony data" in " ".join(b.plain_text() for b in iter_all(m2.blocks) if hasattr(b, "spans"))


def test_pdf_is_tagged_and_complete(fixed):
    model, _ = fixed
    pdf = export_pdf.to_pdf(model)
    results = export_pdf.check_pdf(pdf)
    assert all(ok for ok, _ in results), results
    import pikepdf

    with pikepdf.open(io.BytesIO(pdf)) as p:
        assert str(p.Root.Lang) == "en-GB"


def test_html_keeps_structure(fixed):
    html = export_html.render(fixed[0])
    assert '<html lang="en-GB">' in html
    assert html.count("<img") == 3 and 'alt=""' not in html
    assert '<th scope="col">Region</th>' in html
    assert "<h1>" in html and "<h2>Summary</h2>" in html
    assert 'id="fn-1"' in html


@pytest.mark.parametrize("flavour", [export_md.GOVUK, export_md.SCOTGOV])
def test_markdown_packages(fixed, flavour):
    model, _ = fixed
    data, md, ctx = export_md.build_package(model, flavour)
    z = zipfile.ZipFile(io.BytesIO(data))
    names = z.namelist()
    assert {"images/image-1.png", "images/image-2.png", "images/chart-1.png", "images/alt-text.csv"} <= set(names)
    assert not re.search(r"^# ", md, re.M), "body must start at H2"
    assert "## Summary" in md and "| Region | 2024 | 2025 |" in md
    assert "[^1]:" in md
    assert "Foulbrood" in md and "Varroa levels fell" in md
    if flavour == export_md.GOVUK:
        assert "[Image: image-1.png]" in md and "{barchart}" in md
        assert "**" not in md
    else:
        assert "![Rows of hives at a heather moorland apiary](images/image-1.png)" in md
        assert md.startswith("---\ntitle:")


def test_web_flow(sample):
    from docx_a11y.web import create_app

    app = create_app()
    c = app.test_client()
    with open(sample, "rb") as f:
        r = c.post("/upload", data={"document": (f, "sample.docx")}, content_type="multipart/form-data")
    assert r.status_code == 302
    base = r.headers["Location"]
    sid = base.rstrip("/").split("/")[-1]
    assert c.get(base).status_code == 200
    r = c.get(f"/d/{sid}/download/pdf")
    assert r.status_code == 302  # blocked: images lack alt text
    c.post(f"/d/{sid}/fix-all", data={"accept_suggestions": "yes"})
    c.post(f"/d/{sid}/alt-text", data={f"alt-{k}": v for k, v in ALTS.items()})
    page = c.get(f"/d/{sid}/wizard").get_data(as_text=True)
    assert "Fix issues one by one" in page
    r = c.get(f"/d/{sid}/download/all")
    assert r.status_code == 200 and r.mimetype == "application/zip"
    names = zipfile.ZipFile(io.BytesIO(r.data)).namelist()
    assert any(n.endswith(".pdf") for n in names) and any(n.endswith("-govuk.zip") for n in names)
