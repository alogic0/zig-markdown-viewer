"""Inspect the actual Word package downloaded from the editable Markdown fixture."""
import sys
from urllib.parse import urljoin
from xml.etree import ElementTree as ET
from zipfile import ZipFile

if sys.argv[2] == "--large":
    with ZipFile(sys.argv[1]) as package:
        assert package.testzip() is None
        document = package.read("word/document.xml")
        assert len(document) > 8 * 1024 * 1024
        assert document.count(b"<w:tab/>") == 5 * 42000 and b"EndOfReadings" in document
    sys.exit(0)

ns = {
    "w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    "p": "http://schemas.openxmlformats.org/package/2006/relationships",
    "c": "http://schemas.openxmlformats.org/package/2006/content-types",
}


def attr(node, name="val", prefix="w"):
    return node.get("{" + ns[prefix] + "}" + name)


def text(node):
    values = {"{" + ns["w"] + "}tab": "\t", "{" + ns["w"] + "}br": "\n"}
    return "".join((el.text or "") if el.tag == "{" + ns["w"] + "}t" else values.get(el.tag, "") for el in node.iter())


with ZipFile(sys.argv[1]) as package:
    assert package.testzip() is None
    parts = {name: ET.fromstring(package.read(name)) for name in package.namelist()}

types = parts["[Content_Types].xml"]
assert types.find("c:Default[@Extension='rels']", ns) is not None
for part in ("document", "styles", "numbering"):
    override = types.find(f"c:Override[@PartName='/word/{part}.xml']", ns)
    assert override.get("ContentType").endswith(("document.main+xml" if part == "document" else part + "+xml"))
root_rel = parts["_rels/.rels"].find("p:Relationship", ns)
assert root_rel.get("Target") == "word/document.xml" and root_rel.get("Type").endswith("/officeDocument")
doc = parts["word/document.xml"]
rels = {el.get("Id"): el for el in parts["word/_rels/document.xml.rels"]}
targets = {el.get("Target") for el in rels.values() if el.get("TargetMode") == "External"}
assert targets == {urljoin(sys.argv[2], "guide.md?q=a&v=b"), "mailto:reader@example.org"}
assert all(attr(el, "id", "r") in rels or attr(el, "anchor") for el in doc.findall(".//w:hyperlink", ns))
style_ids = {attr(style, "styleId") for style in parts["word/styles.xml"].findall("w:style", ns)}
assert {"Heading1", "Heading2", "Heading3", "CodeBlock"} <= style_ids
paragraphs = doc.findall(".//w:p", ns)


def paragraph(label):
    return next(p for p in paragraphs if text(p) == label)


assert attr(paragraph("Café & notes").find("w:pPr/w:pStyle", ns)) == "Heading1"
assert [attr(p.find("w:pPr/w:pStyle", ns)) for p in paragraphs if text(p) == "Repeat me"] == ["Heading2", "Heading3"]
anchor = next(el for el in doc.findall(".//w:hyperlink", ns) if text(el) == "the second heading")
bookmark = next(
    p.find("w:bookmarkStart", ns) for p in paragraphs if text(p) == "Repeat me" and attr(p.find("w:pPr/w:pStyle", ns)) == "Heading3"
)
assert attr(anchor, "anchor") == attr(bookmark, "name")
note = next(el for el in doc.findall(".//w:hyperlink", ns) if text(el) == "1")
assert attr(note, "anchor") == attr(paragraph("Local footnote text.").find("w:bookmarkStart", ns), "name")
runs = doc.findall(".//w:r", ns)
assert any("italic" in text(r) and r.find("w:rPr/w:b", ns) is not None and r.find("w:rPr/w:i", ns) is not None for r in runs)
assert any(text(r) == "code <a>" and r.find("w:rPr/w:rFonts", ns) is not None for r in runs)
guide = next(el for el in doc.findall(".//w:hyperlink", ns) if text(el) == "a guide")
assert any(text(r) == "guide" and r.find("w:rPr/w:b", ns) is not None for r in guide.findall("w:r", ns))
assert attr(paragraph("First entry").find("w:pPr/w:numPr/w:ilvl", ns)) == "0"
num_id = attr(paragraph("First entry").find("w:pPr/w:numPr/w:numId", ns))
numbering = parts["word/numbering.xml"]
instance = next(n for n in numbering.findall("w:num", ns) if attr(n, "numId") == num_id)
assert attr(instance.find("w:lvlOverride/w:startOverride", ns)) == "7"
assert attr(paragraph("Second entry").find("w:pPr/w:numPr/w:numId", ns)) == num_id
assert attr(paragraph("☑ Done").find("w:pPr/w:numPr/w:ilvl", ns)) == "1"
table = doc.find(".//w:tbl", ns)
assert [[text(c) for c in row.findall("w:tc", ns)] for row in table.findall("w:tr", ns)] == [
    ["Name", "Value"], ["Item & part", "42"], ["Unicode", "雪 🌱"]]
assert attr(paragraph("42").find("w:pPr/w:jc", ns)) == "right"
merged = doc.findall(".//w:tbl", ns)[1]
assert len(merged.findall("w:tblGrid/w:gridCol", ns)) == 3
merged_rows = [r.findall("w:tc", ns) for r in merged.findall("w:tr", ns)]
assert [[text(c) for c in row] for row in merged_rows] == [["Combined", "Q1"], ["", "Q2"], ["A", "B", "C"]]
for row, merge in zip(merged_rows, ["restart", "continue"]):
    assert attr(row[0].find("w:tcPr/w:gridSpan", ns)) == "2"
    assert attr(row[0].find("w:tcPr/w:vMerge", ns)) == merge
paragraph("Raw prose\ncontinued.")
assert "Hidden content" not in text(doc)
paragraph("Inline math x_1 + y^2 stays editable.")
blocks = [text(p) for p in paragraphs if p.find("w:pPr/w:pStyle", ns) is not None and attr(p.find("w:pPr/w:pStyle", ns)) == "CodeBlock"]
assert blocks == ["\\frac{a}{b}", "flowchart LR\n  A --> B", "  <raw> & text\n\tindented\n\n  last line"], blocks
