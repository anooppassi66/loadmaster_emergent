# Iteration 162: measure page margins of PDFs rendered from captured invoice print HTML
import re
import pymupdf

MM = 72 / 25.4


def analyse(path):
    doc = pymupdf.open(path)
    print(f"{path}: pages={len(doc)}")
    for i, page in enumerate(doc):
        W, H = page.rect.width, page.rect.height
        boxes = [pymupdf.Rect(bl[:4]) for bl in page.get_text("blocks")]
        imgs = page.get_image_info()
        boxes += [pymupdf.Rect(im["bbox"]) for im in imgs]
        for d in page.get_drawings():
            r = d["rect"]
            if not (r.width > W * 0.99 and r.height > H * 0.99):
                boxes.append(r)
        top = min(b.y0 for b in boxes); left = min(b.x0 for b in boxes)
        right = max(b.x1 for b in boxes); bottom = max(b.y1 for b in boxes)
        print(f"  page {i+1} {W/MM:.1f}x{H/MM:.1f}mm top={top/MM:.2f}mm left={left/MM:.2f}mm right={(W-right)/MM:.2f}mm bottom={(H-bottom)/MM:.2f}mm")
        for im in imgs:
            r = pymupdf.Rect(im["bbox"])
            print(f"    image x={r.x0/MM:.2f} y={r.y0/MM:.2f} w={r.width/MM:.2f} h={r.height/MM:.2f} mm")
        txt = page.get_text()
        if "Save as PDF" in txt:
            print("    !! Save button text in PDF")
        if "20,223.00" in txt:
            print("    contains 20,223.00")
        first = sorted(page.get_text("blocks"), key=lambda b: b[1])[:2]
        print("    first text blocks:", [(round(b[1]/MM, 2), b[4][:30].replace("\n", " ")) for b in first])


for p in ["/tmp/inv012.pdf", "/tmp/inv012_many.pdf"]:
    analyse(p)
