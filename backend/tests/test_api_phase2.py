from __future__ import annotations

import pytest
from fastapi.testclient import TestClient


def _generate(client: TestClient, image: bytes) -> object:
    return client.post(
        "/api/generate",
        files={"file": ("foto.png", image, "image/png")},
        data={
            "paper_format": "A4",
            "orientation": "portrait",
            "num_colors": "12",
            "detail_level": "medio",
            "palette_style": "fiel",
            "enhance_faces": "false",
        },
    )


def test_generate_requires_public_app_url(
    client: TestClient, sample_png_bytes: bytes, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("PUBLIC_APP_URL", raising=False)
    response = _generate(client, sample_png_bytes)
    assert response.status_code == 500
    detail = response.json()["detail"]
    assert isinstance(detail, str)
    assert "PUBLIC_APP_URL" in detail


def test_generate_rejects_localhost_public_app_url(
    client: TestClient, sample_png_bytes: bytes, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("PUBLIC_APP_URL", "http://localhost:5173")
    response = _generate(client, sample_png_bytes)
    assert response.status_code == 500
    detail = response.json()["detail"]
    assert isinstance(detail, str)
    assert "localhost" in detail.lower()


def test_generate_uses_public_app_url_and_ignores_form_base(
    client: TestClient, sample_png_bytes: bytes
) -> None:
    response = client.post(
        "/api/generate",
        files={"file": ("foto.png", sample_png_bytes, "image/png")},
        data={
            "paper_format": "A4",
            "orientation": "portrait",
            "num_colors": "12",
            "detail_level": "medio",
            "palette_style": "fiel",
            "enhance_faces": "false",
            "assistant_base_url": "http://localhost:5173",
        },
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assistant_url = body["assistant_url"]
    assert assistant_url.startswith("http://pbn.test:5173/p/")
    assert "localhost" not in assistant_url
    assert "127.0.0.1" not in assistant_url
    assert isinstance(body["owner_token"], str) and body["owner_token"]
    loaded = client.get(f"/api/projects/{body['project_id']}")
    assert loaded.status_code == 200
    assert "owner_token" not in loaded.json()
