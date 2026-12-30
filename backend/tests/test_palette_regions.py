from __future__ import annotations

from collections import Counter

from fastapi.testclient import TestClient

from app.pipeline import run_pipeline
from app.schemas import PaletteColor


def test_palette_color_region_count_is_optional() -> None:
    legacy = PaletteColor.model_validate(
        {"index": 1, "hex": "#FFFFFF", "rgb": [255, 255, 255], "area_pct": 100.0}
    )
    assert legacy.region_count is None


def test_pipeline_counts_regions_per_color(sample_png_bytes: bytes) -> None:
    result = run_pipeline(sample_png_bytes, num_colors=8, enhance_face_details=False)
    expected = Counter(region.color_index for region in result.regions)
    assert result.palette
    for color in result.palette:
        assert color.region_count == expected[color.index]
        assert color.region_count > 0


def test_preview_exposes_regions_per_color(client: TestClient, sample_png_bytes: bytes) -> None:
    response = client.post(
        "/api/preview",
        files={"file": ("foto.png", sample_png_bytes, "image/png")},
        data={"num_colors": "8", "enhance_faces": "false"},
    )
    assert response.status_code == 200, response.text
    body = response.json()
    total = sum(color["region_count"] for color in body["palette"])
    assert total == body["stats"]["region_count"]
