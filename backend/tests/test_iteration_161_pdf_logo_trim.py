# Iteration 161: server-side trimmed pdfLogo on GET /api/business-settings
import base64
import io
import os

import pytest
import requests
from PIL import Image

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL", os.environ.get("EXPO_BACKEND_URL")).rstrip("/")
DEVICE = "e2e-test-device-1"


def _login(phone, pin):
    r = requests.post(f"{BASE_URL}/api/signin", json={"phone": phone, "pin": pin, "deviceId": DEVICE}, timeout=30)
    if r.status_code != 200:
        pytest.skip(f"login failed {r.status_code} {r.text[:200]}")
    d = r.json()
    tok = d.get("token") or d.get("sessionToken") or (d.get("session") or {}).get("token")
    if not tok:
        pytest.skip(f"no token in login response keys={list(d.keys())}")
    return tok


@pytest.fixture(scope="module")
def task_headers():
    return {"Authorization": f"Bearer {_login('6363636363', '2288')}"}


def _decode(data_url):
    head, b64 = data_url.split(",", 1)
    return head, Image.open(io.BytesIO(base64.b64decode(b64)))


class TestPdfLogo:
    def test_pdf_logo_is_trimmed_png(self, task_headers):
        r = requests.get(f"{BASE_URL}/api/business-settings", headers=task_headers, timeout=30)
        assert r.status_code == 200
        s = r.json()
        assert "_id" not in s
        assert s.get("logo", "").startswith("data:image")
        assert s.get("pdfLogo", "").startswith("data:image/png;base64,")
        _, orig = _decode(s["logo"])
        _, trimmed = _decode(s["pdfLogo"])
        print("orig", orig.size, "trimmed", trimmed.size)
        assert trimmed.width <= orig.width and trimmed.height <= orig.height
        assert trimmed.size != orig.size  # margins actually removed
        assert trimmed.size == (223, 132)

    def test_logo_unchanged_and_stable(self, task_headers):
        a = requests.get(f"{BASE_URL}/api/business-settings", headers=task_headers, timeout=30).json()
        b = requests.get(f"{BASE_URL}/api/business-settings", headers=task_headers, timeout=30).json()
        assert a["logo"] == b["logo"]
        assert a["pdfLogo"] == b["pdfLogo"]
        assert a["logo"] != a["pdfLogo"]

    def test_unauth_rejected(self):
        r = requests.get(f"{BASE_URL}/api/business-settings", timeout=30)
        print("unauth status", r.status_code)
        assert r.status_code in (401, 403)

    def test_trim_helper_edge_cases(self):
        import sys
        sys.path.insert(0, "/app/backend")
        try:
            from server import _trimmed_logo
        except Exception as e:
            pytest.skip(f"cannot import server: {e}")
        assert _trimmed_logo(None) is None
        assert _trimmed_logo("https://x/y.png") is None
        # all-white image -> returned as is
        buf = io.BytesIO(); Image.new("RGB", (50, 50), "white").save(buf, "PNG")
        w = "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()
        assert _trimmed_logo(w) == w
        # garbage -> returned as is, no exception
        g = "data:image/png;base64,AAAA"
        assert _trimmed_logo(g) == g
        # letterboxed red square in white 256 -> cropped
        im = Image.new("RGB", (256, 256), "white")
        im.paste((200, 0, 0), (100, 50, 150, 200))
        buf = io.BytesIO(); im.save(buf, "JPEG", quality=90)
        res = _trimmed_logo("data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode())
        _, out = _decode(res)
        print("cropped", out.size)
        assert 50 <= out.width <= 58 and 150 <= out.height <= 158
