from __future__ import annotations

import json

from fastapi.testclient import TestClient

from app.storage import DATA_DIR, load_owner_token_hash


def _generate(client: TestClient, image: bytes) -> dict:
    response = client.post(
        "/api/generate",
        files={"file": ("foto.png", image, "image/png")},
        data={"paper_format": "A4", "num_colors": "8", "enhance_faces": "false"},
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_generate_returns_owner_token_and_long_id(
    client: TestClient, sample_png_bytes: bytes
) -> None:
    body = _generate(client, sample_png_bytes)
    assert isinstance(body["owner_token"], str) and len(body["owner_token"]) >= 16
    assert 8 <= len(body["project_id"]) <= 64
    assert body["owner_token"] not in body["assistant_url"]
    assert body["owner_token"] not in body["qr_png_b64"]

    loaded = client.get(f"/api/projects/{body['project_id']}")
    assert loaded.status_code == 200
    assert "owner_token" not in loaded.json()
    assert loaded.headers["cache-control"] == "no-store"
    assert loaded.headers["x-robots-tag"] == "noindex, nofollow"

    pdf = client.get(body["pdf_url"])
    assert pdf.status_code == 200
    assert pdf.headers["cache-control"] == "no-store"
    assert pdf.headers["x-robots-tag"] == "noindex, nofollow"
    assert body["owner_token"].encode("ascii") not in pdf.content

    stored = json.loads((DATA_DIR / body["project_id"] / "project.json").read_text(encoding="utf-8"))
    assert "owner_token" not in stored
    assert stored["owner_token_hash"] == load_owner_token_hash(body["project_id"])
    assert stored["owner_token_hash"] != body["owner_token"]


def test_delete_without_token_is_forbidden(client: TestClient, sample_png_bytes: bytes) -> None:
    body = _generate(client, sample_png_bytes)
    response = client.delete(f"/api/projects/{body['project_id']}")
    assert response.status_code == 403
    assert response.json()["detail"] == "No tienes permiso para borrar este proyecto."
    assert client.get(f"/api/projects/{body['project_id']}").status_code == 200


def test_delete_with_wrong_token_is_forbidden(client: TestClient, sample_png_bytes: bytes) -> None:
    body = _generate(client, sample_png_bytes)
    response = client.delete(
        f"/api/projects/{body['project_id']}",
        headers={"X-Owner-Token": "token-falso"},
    )
    assert response.status_code == 403
    assert response.json()["detail"] == "No tienes permiso para borrar este proyecto."


def test_delete_with_owner_token_succeeds(client: TestClient, sample_png_bytes: bytes) -> None:
    body = _generate(client, sample_png_bytes)
    response = client.delete(
        f"/api/projects/{body['project_id']}",
        headers={"X-Owner-Token": body["owner_token"]},
    )
    assert response.status_code == 204
    assert client.get(f"/api/projects/{body['project_id']}").status_code == 404


def test_invalid_project_id_is_not_found(client: TestClient) -> None:
    for project_id in ("abc", "bad_id!!", "short", "abc1234"):
        response = client.get(f"/api/projects/{project_id}")
        assert response.status_code == 404
        assert response.json()["detail"] == "Proyecto no encontrado."
        deleted = client.delete(f"/api/projects/{project_id}")
        assert deleted.status_code == 404
    traversal = client.get("/api/projects/../etc/passwd")
    assert traversal.status_code == 404


def test_legacy_short_id_still_loads(client: TestClient) -> None:
    project_id = "UcDCHfE0"
    sample = DATA_DIR / project_id / "project.json"
    if not sample.exists():
        return
    response = client.get(f"/api/projects/{project_id}")
    assert response.status_code == 200, response.text


def test_missing_project_gets_are_rate_limited(client: TestClient) -> None:
    last = None
    for _ in range(20):
        last = client.get("/api/projects/missing1")
        assert last.status_code == 404
    blocked = client.get("/api/projects/missing1")
    assert blocked.status_code == 429
    assert "Retry-After" in blocked.headers
    detail = blocked.json()["detail"]
    assert isinstance(detail, str)
    assert "solicitudes" in detail.lower() or "espera" in detail.lower()
