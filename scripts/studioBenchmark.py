"""Offline Arabic extraction benchmark. Run with the same Python as the PDF bridge."""
from pathlib import Path
import json
import os
import subprocess
import sys
import tempfile
import time
import fitz

ROOT = Path(__file__).resolve().parent.parent
DATA = os.environ.get("PDF_OCR_DATA", ROOT / ".venv-pdf/tessdata")
cases = [
    ("school", "تحتوي المكتبة على أربعة رفوف في كل رف عشرة كتب. المجموع أربعون كتابا.", "المكتبة"),
    ("history", "تأسست إمارة شرق الأردن سنة 1921. تقع مدينة عمان وسط المملكة الأردنية.", "1921"),
    ("science", "تحتاج النباتات إلى الضوء والماء. تستخدم الأوراق ضوء الشمس لصنع الغذاء.", "النباتات"),
    ("values", "من آداب طلب العلم حسن الاستماع واحترام المعلم وأداء الأمانة والصدق في الحديث.", "الاستماع"),
    ("mixed", "يرمز إلى الماء بالصيغة H2O. في المثال الحسابي 3 × 4 = 12.", "H2O"),
    ("table", "<table><tr><td>الصف</td><td>الطلاب</td></tr><tr><td>الأول</td><td>35</td></tr></table>", "35"),
]


def run(*args):
    raw = subprocess.check_output(
        [sys.executable, ROOT / "server/pymupdfService.py", *args], timeout=90
    )
    return json.loads(raw)


def main():
    start = time.monotonic()
    with tempfile.TemporaryDirectory() as tmp:
        pdf = Path(tmp) / "lesson.pdf"
        scan = Path(tmp) / "page.png"
        with fitz.open() as doc:
            for name, text, _ in cases:
                page = doc.new_page(width=620, height=220)
                page.insert_htmlbox(
                    page.rect + (20, 20, -20, -20),
                    '<div dir="rtl" style="font-size:24px;line-height:1.6">' + text + "</div>",
                )
                if name == "science":
                    page.get_pixmap(matrix=fitz.Matrix(2, 2)).save(scan)
            doc.new_page()
            doc.new_page(width=620, height=220).insert_image(page_rect(), filename=str(scan))
            doc.save(pdf)
        result = run("studio-inspect", pdf, "0", "0")
        assert result["totalPages"] == len(cases) + 2
        for i, (name, _, marker) in enumerate(cases):
            info = result["pages"][i]
            value = info["text"]
            if info["brokenMap"]:
                candidate = Path(tmp) / "retry.png"
                with fitz.open(pdf) as read:
                    read[i].get_pixmap(matrix=fitz.Matrix(2, 2)).save(candidate)
                value = run("studio-ocr", candidate, DATA)["text"]
            direct, retry = marker in info["text"], marker in value
            print(name, "native", direct, "OCR", retry)
            assert direct or retry, name
        assert not result["pages"][-2]["text"]
        assert result["pages"][-1]["isScanned"]
        ocr = run("studio-ocr", scan, DATA)
        print("scan", "النباتات" in ocr["text"], "confidence", ocr["confidence"])
        assert "النباتات" in ocr["text"]
        print("seconds", round(time.monotonic() - start, 2))


def page_rect():
    return fitz.Rect(0, 0, 620, 220)


if __name__ == "__main__":
    main()
