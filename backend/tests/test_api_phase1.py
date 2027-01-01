from __future__ import annotations

import json
import re
from pathlib import Path

from fastapi.testclient import TestClient

from app.storage import DATA_DIR, ORDERS_DIR, project_dir

PT_PER_MM = 72.0 / 25.4


def _preview(client: TestClient, image: bytes, **fields: str | int) -> object:
    data = {
        "paper_format": "A4",
        "orientation": "portrait",
        "num_colors": "18",
        "detail_level": "medio",
        "palette_style": "fiel",
        "enhance_faces": "false",
        **{key: str(value) for key, value in fields.items()},
    }
    return client.post(
        "/api/preview",
        files={"file": ("foto.png", image, "image/png")},
        data=data,
    )


def _pdf_first_page_size_mm(pdf_bytes: bytes) -> tuple[float, float]:
    match = re.search(
        rb"/MediaBox\s*\[\s*([0-9.+-]+)\s+([0-9.+-]+)\s+([0-9.+-]+)\s+([0-9.+-]+)\s*\]",
        pdf_bytes,
    )
    assert match is not None, "El PDF no contiene MediaBox en la primera página."
    x0, y0, x1, y1 = (float(value) for value in match.groups())
    width_mm = abs(x1 - x0) / PT_PER_MM
    height_mm = abs(y1 - y0) / PT_PER_MM
    return width_mm, height_mm


def test_preview_accepts_canvas_formats(client: TestClient, sample_png_bytes: bytes) -> None:
    for paper_format, expected in (("40x50", (400.0, 500.0)), ("60x75", (600.0, 750.0))):
        response = _preview(client, sample_png_bytes, paper_format=paper_format)
        assert response.status_code == 200, response.text
        stats = response.json()["stats"]
        assert stats["width_mm"] == expected[0]
        assert stats["height_mm"] == expected[1]


def test_num_colors_48_accepted_and_49_rejected(
    client: TestClient, sample_png_bytes: bytes
) -> None:
    accepted = _preview(client, sample_png_bytes, num_colors=48)
    assert accepted.status_code == 200, accepted.text

    rejected = _preview(client, sample_png_bytes, num_colors=49)
    assert rejected.status_code == 422
    assert "6" in rejected.json()["detail"] and "48" in rejected.json()["detail"]

    too_few = _preview(client, sample_png_bytes, num_colors=5)
    assert too_few.status_code == 422


def test_generate_canvas_pdf_is_exact_size(
    client: TestClient, sample_png_bytes: bytes
) -> None:
    response = client.post(
        "/api/generate",
        files={"file": ("foto.png", sample_png_bytes, "image/png")},
        data={
            "paper_format": "40x50",
            "orientation": "portrait",
            "num_colors": "18",
            "detail_level": "medio",
            "palette_style": "fiel",
            "enhance_faces": "false",
        },
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["assistant_url"].startswith("http://pbn.test:5173/p/")
    assert "localhost" not in body["assistant_url"]
    project_id = body["project_id"]
    try:
        pdf = client.get(f"/api/projects/{project_id}/pdf")
        assert pdf.status_code == 200
        width_mm, height_mm = _pdf_first_page_size_mm(pdf.content)
        sizes = {(round(width_mm, 1), round(height_mm, 1))}
        assert sizes <= {(400.0, 500.0), (500.0, 400.0)}
        assert abs(width_mm - 400.0) < 0.2
        assert abs(height_mm - 500.0) < 0.2
    finally:
        folder = project_dir(project_id)
        if folder.exists():
            for child in folder.iterdir():
                child.unlink()
            folder.rmdir()


def test_create_order_saves_json_and_rejects_bastidor_60x75(
    client: TestClient, sample_png_bytes: bytes
) -> None:
    payload = {
        "name": "Ana Pérez",
        "email": "ana@example.com",
        "whatsapp": "+57 300 000 0000",
        "city": "Medellín",
        "address": "Calle 10 # 20-30",
        "paper_format": "40x50",
        "finish": "bastidor",
        "orientation": "portrait",
        "num_colors": "24",
        "crop": json.dumps({"x": 0.1, "y": 0.1, "width": 0.8, "height": 0.8}),
        "data_consent": "true",
    }
    created = client.post(
        "/api/orders",
        files={"file": ("foto.png", sample_png_bytes, "image/png")},
        data=payload,
    )
    assert created.status_code == 200, created.text
    body = created.json()
    assert set(body) == {"order_id", "created_at"}
    order_id = body["order_id"]
    order_folder = ORDERS_DIR / order_id
    try:
        order_json = json.loads((order_folder / "order.json").read_text(encoding="utf-8"))
        assert order_json["name"] == "Ana Pérez"
        assert order_json["paper_format"] == "40x50"
        assert order_json["finish"] == "bastidor"
        assert order_json["price"] == "por definir"
        crop = order_json["crop"]
        assert crop["x"] >= 0 and crop["y"] >= 0
        assert crop["width"] > 0 and crop["height"] > 0
        # 96×120 con recorte 0.8 y proporción 40×50 queda cerca de 4:5 en píxeles.
        crop_w = crop["width"] * 96
        crop_h = crop["height"] * 120
        assert abs((crop_w / crop_h) - 0.8) < 0.03
        assert (order_folder / "original.jpg").exists()
        assert (order_folder / "cropped.jpg").exists()
        assert order_json["data_consent"] is True
        assert order_json["privacy_policy_version"] == "borrador-1"
    finally:
        if order_folder.exists():
            for child in order_folder.iterdir():
                child.unlink()
            order_folder.rmdir()

    rejected = client.post(
        "/api/orders",
        files={"file": ("foto.png", sample_png_bytes, "image/png")},
        data={
            **payload,
            "paper_format": "60x75",
            "finish": "bastidor",
        },
    )
    assert rejected.status_code == 400
    detail = rejected.json()["detail"]
    assert isinstance(detail, str)
    assert "60x75" in detail
    assert "bastidor" in detail.lower() or "enrollado" in detail.lower()


def test_generate_a4_pdf_keeps_paper_layout(
    client: TestClient, sample_png_bytes: bytes
) -> None:
    response = client.post(
        "/api/generate",
        files={"file": ("foto.png", sample_png_bytes, "image/png")},
        data={
            "paper_format": "A4",
            "orientation": "portrait",
            "num_colors": "18",
            "detail_level": "medio",
            "palette_style": "fiel",
            "enhance_faces": "false",
        },
    )
    assert response.status_code == 200, response.text
    project_id = response.json()["project_id"]
    try:
        loaded = client.get(f"/api/projects/{project_id}")
        assert loaded.status_code == 200
        assert loaded.json()["paper_format"] == "A4"
        pdf = client.get(f"/api/projects/{project_id}/pdf")
        assert pdf.status_code == 200
        width_mm, height_mm = _pdf_first_page_size_mm(pdf.content)
        assert abs(width_mm - 210.0) < 0.2
        assert abs(height_mm - 297.0) < 0.2
    finally:
        folder = project_dir(project_id)
        if folder.exists():
            for child in folder.iterdir():
                child.unlink()
            folder.rmdir()


def test_existing_a4_project_still_loads(client: TestClient) -> None:
    project_id = "legacyA4"
    folder = DATA_DIR / project_id
    folder.mkdir(parents=True, exist_ok=True)
    payload = {
        "project_id": project_id,
        "paper_format": "A4",
        "width_mm": 210.0,
        "height_mm": 297.0,
        "palette": [
            {
                "index": 1,
                "hex": "#FFFFFF",
                "rgb": [255, 255, 255],
                "area_pct": 100.0,
            }
        ],
        "regions": [],
        "stats": {
            "width_mm": 210.0,
            "height_mm": 297.0,
            "region_count": 0,
            "readable_labels_pct": 100.0,
            "processing_ms": 1,
        },
        "created_at": "2024-01-01T00:00:00+00:00",
    }
    try:
        (folder / "project.json").write_text(json.dumps(payload), encoding="utf-8")
        response = client.get(f"/api/projects/{project_id}")
        assert response.status_code == 200, response.text
        body = response.json()
        assert body["paper_format"] == "A4"
        assert body["project_id"] == project_id
    finally:
        json_path = folder / "project.json"
        if json_path.exists():
            json_path.unlink()
        if folder.exists() and not any(folder.iterdir()):
            folder.rmdir()


def test_existing_disk_project_ucdc_loads_if_present(client: TestClient) -> None:
    sample = Path(DATA_DIR / "UcDCHfE0" / "project.json")
    if not sample.exists():
        return
    response = client.get("/api/projects/UcDCHfE0")
    assert response.status_code == 200, response.text
    assert response.json()["paper_format"] in {"A4", "Carta", "A3", "40x50", "60x75"}
