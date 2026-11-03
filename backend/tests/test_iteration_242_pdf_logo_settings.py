# PDF Logo settings (pdfBrandMode / pdfLogoSize / pdfLogoAlign) on /api/business-settings — admin Task tenant
import os
import pytest
import requests

BASE_URL = os.environ.get("EXPO_BACKEND_URL").rstrip("/")
URL = f"{BASE_URL}/api/business-settings"


@pytest.fixture(scope="module")
def s():
    sess = requests.Session()
    r = sess.post(f"{BASE_URL}/api/signin", json={"phone": "6363636363", "pin": "2288", "deviceId": "e2e-test-device-1"})
    assert r.status_code == 200, r.text
    tok = r.json().get("token") or r.json().get("sessionToken")
    sess.headers.update({"Authorization": f"Bearer {tok}"})
    orig = sess.get(URL).json()
    yield sess
    # cleanup: restore original mode/align/size
    restore = {"pdfBrandMode": orig.get("pdfBrandMode") or "name"}
    if orig.get("pdfLogoSize") is not None:
        restore["pdfLogoSize"] = orig["pdfLogoSize"]
    if orig.get("pdfLogoAlign") is not None:
        restore["pdfLogoAlign"] = orig["pdfLogoAlign"]
    sess.patch(URL, json=restore)


class TestPdfLogoSettings:
    def test_patch_all_three_persist(self, s):
        r = s.patch(URL, json={"pdfBrandMode": "both", "pdfLogoSize": 180, "pdfLogoAlign": "center"})
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["pdfBrandMode"] == "both" and d["pdfLogoSize"] == 180 and d["pdfLogoAlign"] == "center"
        assert "_id" not in d
        g = s.get(URL).json()
        assert g["pdfBrandMode"] == "both"
        assert g["pdfLogoSize"] == 180 and isinstance(g["pdfLogoSize"], int)
        assert g["pdfLogoAlign"] == "center"

    @pytest.mark.parametrize("align", ["left", "right", "center"])
    def test_align_values(self, s, align):
        r = s.patch(URL, json={"pdfLogoAlign": align})
        assert r.status_code == 200
        assert s.get(URL).json()["pdfLogoAlign"] == align

    def test_invalid_align_rejected(self, s):
        r = s.patch(URL, json={"pdfLogoAlign": "top"})
        assert r.status_code == 422

    def test_invalid_mode_rejected(self, s):
        r = s.patch(URL, json={"pdfBrandMode": "banner"})
        assert r.status_code == 422

    def test_size_non_int_rejected(self, s):
        r = s.patch(URL, json={"pdfLogoSize": "big"})
        assert r.status_code == 422

    def test_size_out_of_range(self, s):
        # Spec says 60-220; report whether backend clamps/rejects
        r = s.patch(URL, json={"pdfLogoSize": 5000})
        stored = s.get(URL).json().get("pdfLogoSize")
        s.patch(URL, json={"pdfLogoSize": 180})
        assert r.status_code == 422 or (60 <= (stored or 0) <= 220), f"status={r.status_code} stored={stored}"

    def test_partial_patch_keeps_others(self, s):
        s.patch(URL, json={"pdfBrandMode": "both", "pdfLogoSize": 150, "pdfLogoAlign": "right"})
        s.patch(URL, json={"pdfLogoSize": 90})
        g = s.get(URL).json()
        assert g["pdfLogoSize"] == 90 and g["pdfLogoAlign"] == "right" and g["pdfBrandMode"] == "both"

    def test_unauth_rejected(self):
        r = requests.patch(URL, json={"pdfLogoSize": 100})
        assert r.status_code in (401, 403)
