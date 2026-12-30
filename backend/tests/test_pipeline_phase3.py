from __future__ import annotations

import io

import cv2
import numpy as np
from fastapi.testclient import TestClient
from PIL import Image

from app.colors import (
    MIN_FINAL_COLOR_DELTA,
    centers_to_bgr,
    merge_similar_centers,
    palette_distances,
    rounded_centers_lab,
)
from app.storage import project_dir


def _synthetic_png() -> bytes:
    rng = np.random.default_rng(11)
    pixels = rng.integers(20, 235, size=(160, 120, 3), dtype=np.uint8)
    pixels[:40, :60] = (32, 48, 196)
    pixels[:40, 60:] = (40, 170, 70)
    pixels[40:90, :] = (210, 180, 50)
    pixels[90:130, :40] = (180, 60, 160)
    pixels[90:130, 40:] = (50, 50, 50)
    pixels[130:, :] = (230, 230, 230)
    pixels[18:22, 18:22] = (250, 40, 40)
    pixels[70:73, 90:94] = (20, 20, 220)
    image = Image.fromarray(pixels, mode="RGB")
    buf = io.BytesIO()
    image.save(buf, format="PNG")
    return buf.getvalue()


def test_generate_keeps_readable_labels_and_saves_boundary_paths(
    client: TestClient,
) -> None:
    image = _synthetic_png()
    response = client.post(
        "/api/generate",
        files={"file": ("sintetica.png", image, "image/png")},
        data={
            "paper_format": "A4",
            "orientation": "portrait",
            "num_colors": "18",
            "detail_level": "fino",
            "palette_style": "fiel",
            "enhance_faces": "false",
        },
    )
    assert response.status_code == 200, response.text
    project_id = response.json()["project_id"]
    folder = project_dir(project_id)
    try:
        loaded = client.get(f"/api/projects/{project_id}")
        assert loaded.status_code == 200, loaded.text
        payload = loaded.json()
        regions = payload["regions"]
        assert regions, "El proyecto generado no tiene regiones."
        unread = [
            region
            for region in regions
            if (not region["readable"] and not region.get("small_feature")) or region["color_index"] < 1
        ]
        assert unread == [], f"Quedaron regiones sin número legible: {unread[:5]}"
        assert payload["stats"]["readable_labels_pct"] == 100.0

        boundary_paths = payload.get("boundary_paths")
        assert isinstance(boundary_paths, list)
        assert boundary_paths, "El proyecto no guardó boundary_paths."
        assert all(
            isinstance(path, str) and path.startswith("M ") for path in boundary_paths
        )

        palette = payload["palette"]
        hexes = [color["hex"] for color in palette]
        assert len(hexes) == len(set(hexes))
        if len(palette) > 1:
            bgr = np.array(
                [[color["rgb"][2], color["rgb"][1], color["rgb"][0]] for color in palette],
                dtype=np.uint8,
            )
            lab_u8 = cv2.cvtColor(bgr.reshape(1, -1, 3), cv2.COLOR_BGR2LAB).reshape(-1, 3)
            dist = palette_distances(lab_u8.astype(np.float32))
            np.fill_diagonal(dist, np.inf)
            assert float(dist.min()) >= MIN_FINAL_COLOR_DELTA - 0.35
    finally:
        if folder.exists():
            for child in folder.iterdir():
                child.unlink()
            folder.rmdir()


def test_merge_similar_centers_uses_rounded_rgb() -> None:
    centers = np.array(
        [
            [180.2, 128.1, 128.1],
            [180.6, 128.4, 127.8],
            [40.0, 160.0, 90.0],
        ],
        dtype=np.float32,
    )
    counts = np.array([100.0, 80.0, 120.0], dtype=np.float64)
    merged, mapping = merge_similar_centers(centers, counts)
    assert len(merged) <= 2
    assert mapping[0] == mapping[1]
    bgr = centers_to_bgr(merged)
    assert len({tuple(int(v) for v in row) for row in bgr}) == len(merged)
    if len(merged) > 1:
        dist = palette_distances(rounded_centers_lab(merged))
        np.fill_diagonal(dist, np.inf)
        assert float(dist.min()) >= MIN_FINAL_COLOR_DELTA
