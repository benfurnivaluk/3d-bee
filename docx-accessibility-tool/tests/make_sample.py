"""Build a sample Word document full of typical accessibility problems.

    python tests/make_sample.py samples/sample-inaccessible.docx
"""
import io
import os
import sys

from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.opc.constants import RELATIONSHIP_TYPE as RT
from docx.opc.packuri import PackURI
from docx.opc.part import Part
from docx.oxml import parse_xml
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor
from PIL import Image, ImageDraw

W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'


def png(color, label, size=(480, 280)):
    im = Image.new("RGB", size, color)
    d = ImageDraw.Draw(im)
    d.rectangle([10, 10, size[0] - 10, size[1] - 10], outline="white", width=4)
    d.text((30, size[1] // 2), label, fill="white")
    buf = io.BytesIO()
    im.save(buf, "PNG")
    buf.seek(0)
    return buf


CHART_XML = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"
 xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
 xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
 <c:chart>
  <c:title><c:tx><c:rich><a:bodyPr/><a:p><a:r><a:t>Honey yield by region (kg per hive)</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>
  <c:plotArea>
   <c:barChart><c:barDir val="col"/><c:grouping val="clustered"/>
    {series}
    <c:axId val="1"/><c:axId val="2"/>
   </c:barChart>
   <c:catAx><c:axId val="1"/><c:title><c:tx><c:rich><a:bodyPr/><a:p><a:r><a:t>Region</a:t></a:r></a:p></c:rich></c:tx></c:title><c:crossAx val="2"/></c:catAx>
   <c:valAx><c:axId val="2"/><c:title><c:tx><c:rich><a:bodyPr/><a:p><a:r><a:t>Kilograms per hive</a:t></a:r></a:p></c:rich></c:tx></c:title><c:crossAx val="1"/></c:valAx>
  </c:plotArea>
 </c:chart>
</c:chartSpace>"""


def series_xml(idx, name, cats, vals):
    cat_pts = "".join(f'<c:pt idx="{i}"><c:v>{c}</c:v></c:pt>' for i, c in enumerate(cats))
    val_pts = "".join(f'<c:pt idx="{i}"><c:v>{v}</c:v></c:pt>' for i, v in enumerate(vals))
    return (f'<c:ser><c:idx val="{idx}"/><c:order val="{idx}"/>'
            f'<c:tx><c:strRef><c:f>Sheet1!$B$1</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>{name}</c:v></c:pt></c:strCache></c:strRef></c:tx>'
            f'<c:cat><c:strRef><c:f>Sheet1!$A$2:$A$5</c:f><c:strCache><c:ptCount val="{len(cats)}"/>{cat_pts}</c:strCache></c:strRef></c:cat>'
            f'<c:val><c:numRef><c:f>Sheet1!$B$2:$B$5</c:f><c:numCache><c:ptCount val="{len(vals)}"/>{val_pts}</c:numCache></c:numRef></c:val></c:ser>')


def add_chart(doc, paragraph):
    cats = ["Highlands", "Lothian", "Fife", "Borders"]
    xml = CHART_XML.format(series=series_xml(0, "2024", cats, [18, 24, 21, 15]) +
                           series_xml(1, "2025", cats, [20, 26, 19, 17]))
    part = Part(PackURI("/word/charts/chart1.xml"),
                "application/vnd.openxmlformats-officedocument.drawingml.chart+xml",
                xml.encode("utf-8"), doc.part.package)
    rid = doc.part.relate_to(part, RT.CHART)
    drawing = f"""<w:drawing {W}
      xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
      xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
      xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"
      xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
      <wp:inline><wp:extent cx="5486400" cy="3200400"/><wp:docPr id="900" name="Chart 1"/>
        <a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart">
          <c:chart r:id="{rid}"/></a:graphicData></a:graphic></wp:inline></w:drawing>"""
    paragraph.add_run()._r.append(parse_xml(drawing))


def add_footnotes(doc, paragraph, text):
    xml = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:footnotes {W}>
 <w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>
 <w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>
 <w:footnote w:id="1"><w:p><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> {text}</w:t></w:r></w:p></w:footnote>
</w:footnotes>"""
    part = Part(PackURI("/word/footnotes.xml"),
                "application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml",
                xml.encode("utf-8"), doc.part.package)
    doc.part.relate_to(part, RT.FOOTNOTES)
    paragraph._p.append(parse_xml(f'<w:r {W}><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="1"/></w:r>'))


def add_hyperlink(paragraph, url, text):
    part = paragraph.part
    rid = part.relate_to(url, RT.HYPERLINK, is_external=True)
    h = parse_xml(f'<w:hyperlink {W} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="{rid}">'
                  f'<w:r><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr><w:t>{text}</w:t></w:r></w:hyperlink>')
    paragraph._p.append(h)


def build(path):
    doc = Document()
    # deliberately no title property and no language

    doc.add_paragraph("Beekeeping in Scotland: annual report 2025", style="Title")
    doc.add_paragraph("This report summarises the work of the regional beekeeping associations during 2025. "
                      "It covers hive numbers, honey yields, disease monitoring and training.")

    doc.add_heading("Summary", level=1)
    p = doc.add_paragraph("Colony numbers grew for the third year in a row. For the full data ")
    add_hyperlink(p, "https://www.gov.scot/", "click here")
    p.add_run(".")
    add_footnotes(doc, p, "Figures are provisional and may be revised in the 2026 report.")

    # Fake heading: bold normal paragraph
    fake = doc.add_paragraph()
    fake.add_run("Key findings").bold = True
    # Fake list typed by hand
    doc.add_paragraph("• Colony numbers rose by 6%")
    doc.add_paragraph("• Varroa levels fell in three of four regions")
    doc.add_paragraph("• Training places were fully booked")

    # Heading skip: H1 -> H3
    doc.add_heading("Hive numbers", level=3)
    doc.add_paragraph("The table below shows registered hives by region.")
    doc.add_paragraph("", style="Normal")
    doc.add_paragraph("", style="Normal")

    t = doc.add_table(rows=5, cols=3)
    t.style = "Table Grid"
    data = [["Region", "2024", "2025"], ["Highlands", "1,240", "1,310"], ["Lothian", "980", "1,050"],
            ["Fife", "610", "655"], ["Borders", "420", "448"]]
    for r, row in enumerate(data):
        for c, val in enumerate(row):
            t.cell(r, c).text = val
    doc.add_paragraph("Table 1: Registered hives by region", style="Caption")

    doc.add_heading("Honey yield", level=2)
    para = doc.add_paragraph()
    add_chart(doc, para)
    doc.add_paragraph("Figure 1: Honey yield by region", style="Caption")

    doc.add_heading("Photographs", level=2)
    doc.add_paragraph("Images from the apiary visits are shown below.")
    doc.add_picture(png((40, 90, 40), "Apiary"), width=Inches(4))           # no alt text
    pic_para = doc.add_paragraph()
    pic_para.add_run().add_picture(png((120, 70, 10), "Frame"), width=Inches(3))
    pic_para.runs[0]._r.xpath(".//wp:docPr")[0].set("descr", "IMG_2041.png")   # useless alt text
    doc.add_paragraph("Figure 2: A frame of capped honey", style="Caption")

    doc.add_heading("Disease monitoring", level=2)
    low = doc.add_paragraph().add_run("Inspectors checked 2,104 colonies. Results are summarised in the merged table.")
    low.font.color.rgb = RGBColor(0xAA, 0xAA, 0xAA)  # poor contrast
    m = doc.add_table(rows=3, cols=3)
    m.style = "Table Grid"
    m.cell(0, 0).text = "Disease"
    m.cell(0, 1).merge(m.cell(0, 2)).text = "Cases"
    m.cell(1, 0).text = "Varroa"
    m.cell(1, 1).text = "312"
    m.cell(1, 2).text = "down"
    m.cell(2, 0).text = "Foulbrood"
    m.cell(2, 1).text = "4"
    m.cell(2, 2).text = "level"

    doc.add_heading("Training", level=2)
    j = doc.add_paragraph("WE RAN 48 COURSES FOR NEW BEEKEEPERS ACROSS ALL FOUR REGIONS THIS YEAR.")
    j.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    u = doc.add_paragraph().add_run("Courses for 2026 open for booking in January.")
    u.underline = True
    doc.add_paragraph("Book early", style="List Bullet")
    doc.add_paragraph("Bring a veil", style="List Bullet")
    doc.add_paragraph("Register your hives", style="List Number")
    doc.add_paragraph("Inspect fortnightly in summer", style="List Number")
    small = doc.add_paragraph().add_run("Course fees are non-refundable within 14 days of the start date.")
    small.font.size = Pt(8)
    doc.add_paragraph(
        "The association would like to thank all of the volunteers, inspectors, trainers and members who gave "
        "their time throughout the year to support the work of the association and to make sure that bees across "
        "the country were kept healthy and well managed in a difficult season.")
    p = doc.add_paragraph("More information: ")
    add_hyperlink(p, "https://www.gov.uk/guidance/beekeeping", "https://www.gov.uk/guidance/beekeeping")

    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    doc.save(path)
    return path


if __name__ == "__main__":
    print(build(sys.argv[1] if len(sys.argv) > 1 else "samples/sample-inaccessible.docx"))
