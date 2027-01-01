from __future__ import annotations

import base64
import json
import re
import shutil
import zlib
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from app import storage
from app.colors import color_name
from app.config import is_public_host
from app.pdf_export import build_printable_pdf, make_qr_png
from app.pipeline import run_pipeline

ORDER = {
    "name": "Ana Pérez",
    "email": "ana@example.com",
    "whatsapp": "+57 300 000 0000",
    "city": "Medellín",
    "address": "Calle 10 # 20-30",
    "paper_format": "40x50",
    "finish": "enrollado",
    "orientation": "portrait",
    "num_colors": "24",
    "data_consent": "true",
}


@pytest.fixture
def isolated_storage(tmp_path, monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    monkeypatch.setattr(storage, "DATA_DIR", tmp_path / "projects")
    monkeypatch.setattr(storage, "ORDERS_DIR", tmp_path / "orders")
    storage.DATA_DIR.mkdir()
    storage.ORDERS_DIR.mkdir()
    yield
    shutil.rmtree(tmp_path, ignore_errors=True)


def _generate(client: TestClient, image: bytes, paper_format: str = "A4") -> dict:
    response = client.post(
        "/api/generate",
        files={"file": ("foto.png", image, "image/png")},
        data={"paper_format": paper_format, "num_colors": "8", "enhance_faces": "false"},
    )
    assert response.status_code == 200, response.text
    return response.json()


def _pdf_streams(pdf: bytes) -> bytes:
    chunks: list[bytes] = []
    for raw in re.findall(rb"stream\r?\n(.*?)endstream", pdf, flags=re.S):
        data = raw.strip()
        try:
            if data.endswith(b"~>"):
                data = base64.a85decode(data[:-2])
            chunks.append(zlib.decompress(data))
        except (ValueError, zlib.error):
            continue
    return b"\n".join(chunks)


def _pdf_text(pdf: bytes) -> str:
    streams = _pdf_streams(pdf)
    texts = re.findall(rb"\((.*?)(?<!\\)\) Tj", streams)
    decoded = []
    for text in texts:
        raw = re.sub(rb"\\([0-7]{3})", lambda m: bytes([int(m.group(1), 8)]), text)
        decoded.append(raw.decode("cp1252"))
    return "\n".join(decoded)


def test_delete_project_removes_only_that_project(
    client: TestClient, sample_png_bytes: bytes, isolated_storage: None
) -> None:
    created = _generate(client, sample_png_bytes)
    target = created["project_id"]
    token = created["owner_token"]
    other = _generate(client, sample_png_bytes)["project_id"]
    headers = {"X-Owner-Token": token}

    assert client.delete(f"/api/projects/{target}!").status_code == 404
    assert client.delete(f"/api/projects/{target}", headers=headers).status_code == 204
    assert not storage.project_dir(target).exists()
    assert client.get(f"/api/projects/{target}").status_code == 404
    assert client.get(f"/api/projects/{target}/pdf").status_code == 404
    assert client.delete(f"/api/projects/{target}", headers=headers).status_code == 404
    assert client.get(f"/api/projects/{other}").status_code == 200
    assert storage.delete_project("") is False


@pytest.mark.parametrize("paper_format", ["A4", "40x50"])
def test_pdf_guide_has_names_without_hex_or_percentages(
    client: TestClient, sample_png_bytes: bytes, isolated_storage: None, paper_format: str
) -> None:
    body = _generate(client, sample_png_bytes, paper_format)
    text = _pdf_text(client.get(body["pdf_url"]).content)

    assert "Guía de color" in text
    assert not re.search(r"#[0-9A-Fa-f]{6}", text)
    assert "%" not in text
    for color in body["palette"]:
        assert color_name(color["rgb"]) in text
    assert body["assistant_url"] in text

    layout = body["pdf_layout"]
    assert layout["sections"] == ["template", "color_guide"]
    assert layout["page_count"] == 2
    stats = body["stats"]
    if paper_format == "40x50":
        assert layout["printed_width_mm"] == stats["width_mm"]
    else:
        assert layout["printed_width_mm"] < stats["width_mm"]
    assert body["created_at"]


def test_color_names_are_spanish() -> None:
    assert color_name([250, 250, 250]) == "Blanco"
    assert color_name([248, 212, 216]) == "Rosa claro"
    assert color_name([15, 15, 15]) == "Negro"


def test_public_host_detection() -> None:
    assert is_public_host("https://paintbynumbers.co/p/abc")
    for url in ("http://192.168.1.20:5173", "http://localhost:5173", "http://[::1]:5173", "http://8.8.8.8"):
        assert not is_public_host(url)


def test_pdf_never_prints_local_url(sample_png_bytes: bytes) -> None:
    result = run_pipeline(sample_png_bytes, num_colors=6, enhance_face_details=False)
    url = "http://192.168.1.20:5173/p/abc"
    text = _pdf_text(build_printable_pdf(result, "A4", url, make_qr_png(url)))
    assert "Escanea el código QR" in text
    assert "192.168" not in text


@pytest.mark.parametrize("paper_format", ["A4", "40x50"])
@pytest.mark.parametrize("base", ["http://192.168.1.20:5173", "http://localhost:5173"])
def test_production_omits_qr_for_private_urls(
    client: TestClient,
    sample_png_bytes: bytes,
    isolated_storage: None,
    monkeypatch: pytest.MonkeyPatch,
    paper_format: str,
    base: str,
) -> None:
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("PUBLIC_APP_URL", base)
    body = _generate(client, sample_png_bytes, paper_format)
    pdf = client.get(body["pdf_url"]).content
    text = _pdf_text(pdf)
    assert "código QR" not in text
    assert base not in text
    assert "Disfruta pintar" in text
    assert len(re.findall(rb"/Subtype /Image", pdf)) == 1


def test_order_saves_gift_and_consent_fields(
    client: TestClient, sample_png_bytes: bytes, isolated_storage: None
) -> None:
    response = client.post(
        "/api/orders",
        files={"file": ("foto.png", sample_png_bytes, "image/png")},
        data={
            **ORDER,
            "intention": "gift",
            "packaging": "neutral",
            "gift_message": "¡Feliz cumpleaños!",
            "recipient_name": "Luisa Gómez",
            "recipient_city": "Bogotá",
            "recipient_address": "Cra 7 # 80-10",
            "recipient_whatsapp": "+57 310 000 0000",
            "data_consent": "true",
        },
    )
    assert response.status_code == 200, response.text
    folder = storage.ORDERS_DIR / response.json()["order_id"]
    saved = json.loads((folder / "order.json").read_text(encoding="utf-8"))
    assert saved["intention"] == "gift"
    assert saved["packaging"] == "neutral"
    assert saved["gift_message"] == "¡Feliz cumpleaños!"
    assert saved["recipient"] == {
        "name": "Luisa Gómez",
        "city": "Bogotá",
        "address": "Cra 7 # 80-10",
        "whatsapp": "+57 310 000 0000",
    }
    assert saved["data_consent"] is True
    assert saved["data_consent_at"] == saved["created_at"]
    assert saved["privacy_policy_version"] == "borrador-1"
    assert (folder / "original.jpg").exists()
    assert (folder / "cropped.jpg").exists()


def test_order_without_new_fields_still_works(
    client: TestClient, sample_png_bytes: bytes, isolated_storage: None
) -> None:
    response = client.post(
        "/api/orders", files={"file": ("foto.png", sample_png_bytes, "image/png")}, data=ORDER
    )
    assert response.status_code == 200, response.text
    folder = storage.ORDERS_DIR / response.json()["order_id"]
    saved = json.loads((folder / "order.json").read_text(encoding="utf-8"))
    assert saved["intention"] is None
    assert saved["recipient"] is None
    assert saved["data_consent"] is True
    assert saved["privacy_policy_version"] == "borrador-1"


@pytest.mark.parametrize(
    "extra",
    [
        {"data_consent": "false"},
        {"gift_message": "a" * 301},
        {"recipient_name": "Luisa"},
    ],
)
def test_order_rejects_invalid_optional_fields(
    client: TestClient, sample_png_bytes: bytes, isolated_storage: None, extra: dict[str, str]
) -> None:
    response = client.post(
        "/api/orders",
        files={"file": ("foto.png", sample_png_bytes, "image/png")},
        data={**ORDER, **extra},
    )
    assert response.status_code == 400, response.text
    assert not any(storage.ORDERS_DIR.iterdir())


@pytest.mark.parametrize("app_env", ["production", "prod"])
def test_production_rejects_orders(
    client: TestClient,
    sample_png_bytes: bytes,
    isolated_storage: None,
    monkeypatch: pytest.MonkeyPatch,
    app_env: str,
) -> None:
    monkeypatch.setenv("APP_ENV", app_env)
    response = client.post(
        "/api/orders",
        files={"file": ("foto.png", sample_png_bytes, "image/png")},
        data=ORDER,
    )
    assert response.status_code == 403, response.text
    detail = response.json()["detail"]
    assert isinstance(detail, str)
    assert "kit" in detail.lower()
    assert "todavía no está disponible" in detail.lower()
    assert not any(storage.ORDERS_DIR.iterdir())
