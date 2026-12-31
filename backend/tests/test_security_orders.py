from __future__ import annotations

import json
import shutil
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from app import storage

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


def _post_order(client: TestClient, image: bytes, extra: dict[str, str] | None = None):
    data = {**ORDER, **(extra or {})}
    return client.post(
        "/api/orders",
        files={"file": ("foto.png", image, "image/png")},
        data=data,
    )


def test_order_without_consent_is_rejected(
    client: TestClient, sample_png_bytes: bytes, isolated_storage: None
) -> None:
    data = {key: value for key, value in ORDER.items() if key != "data_consent"}
    response = client.post(
        "/api/orders",
        files={"file": ("foto.png", sample_png_bytes, "image/png")},
        data=data,
    )
    assert response.status_code == 400
    assert "autorización" in response.json()["detail"].lower()
    assert not any(storage.ORDERS_DIR.iterdir())


def test_honeypot_website_is_rejected_without_saving(
    client: TestClient, sample_png_bytes: bytes, isolated_storage: None
) -> None:
    response = _post_order(client, sample_png_bytes, {"website": "https://spam.example"})
    assert response.status_code == 400
    detail = response.json()["detail"]
    assert isinstance(detail, str)
    assert "spam" not in detail.lower()
    assert not any(storage.ORDERS_DIR.iterdir())


def test_invalid_email_and_whatsapp_are_rejected(
    client: TestClient, sample_png_bytes: bytes, isolated_storage: None
) -> None:
    bad_email = _post_order(client, sample_png_bytes, {"email": "no-es-un-correo"})
    assert bad_email.status_code == 400
    bad_whatsapp = _post_order(client, sample_png_bytes, {"whatsapp": "llamar ya"})
    assert bad_whatsapp.status_code == 400
    assert not any(storage.ORDERS_DIR.iterdir())


def test_valid_order_saves_jpeg_without_original_name(
    client: TestClient, sample_png_bytes: bytes, isolated_storage: None
) -> None:
    response = _post_order(client, sample_png_bytes, {"website": ""})
    assert response.status_code == 200, response.text
    folder = storage.ORDERS_DIR / response.json()["order_id"]
    saved = json.loads((folder / "order.json").read_text(encoding="utf-8"))
    assert saved["privacy_policy_version"] == "borrador-1"
    assert saved["original_filename"] == "original.jpg"
    assert (folder / "original.jpg").read_bytes()[:3] == b"\xff\xd8\xff"
    assert (folder / "cropped.jpg").exists()
