from __future__ import annotations

from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.difficulty import DETAIL_RULES, format_detail_scale, resolve_region_rules
from app.pipeline import PipelineResult, run_pipeline
from app.regions import count_regions, reduce_to_budget
from app.storage import delete_project

# Retrato oficial de Eileen Collins (NASA), dominio público.
PORTRAIT = (Path(__file__).parent / "fixtures" / "portrait.jpg").read_bytes()
LEVELS = ("amplio", "medio", "fino")
FRAGMENT_MM2 = 40.0


@pytest.fixture(scope="module")
def previews() -> dict[str, PipelineResult]:
    return {level: run_pipeline(PORTRAIT, num_colors=18, detail_level=level) for level in LEVELS}


def _face_regions(result: PipelineResult) -> int:
    face = result.analysis.faces[0]
    x0, y0 = face.x * result.width_mm, face.y * result.height_mm
    x1, y1 = x0 + face.width_mm, y0 + face.height_mm
    return sum(1 for r in result.regions if x0 <= r.label_x <= x1 and y0 <= r.label_y <= y1)


def test_easier_level_has_fewer_and_larger_regions(previews: dict[str, PipelineResult]) -> None:
    easy, medium, fine = (previews[level] for level in LEVELS)
    assert easy.stats.region_count < medium.stats.region_count < fine.stats.region_count
    assert np.median(easy.region_areas_mm2) > np.median(fine.region_areas_mm2)
    assert (easy.region_areas_mm2 < FRAGMENT_MM2).sum() < (fine.region_areas_mm2 < FRAGMENT_MM2).sum()


def test_easy_level_keeps_face_protection(previews: dict[str, PipelineResult]) -> None:
    easy = previews["amplio"]
    assert easy.analysis.faces_enhanced
    plain = run_pipeline(PORTRAIT, num_colors=18, detail_level="amplio", enhance_face_details=False)
    assert _face_regions(easy) > _face_regions(plain)


def test_every_level_has_readable_labels_within_budget(previews: dict[str, PipelineResult]) -> None:
    for level, result in previews.items():
        assert all(r.readable or r.small_feature for r in result.regions)
        assert result.stats.region_count <= resolve_region_rules(level).max_regions


def test_rules_scale_with_format_and_override() -> None:
    scale = format_detail_scale(400.0, 500.0)
    rules = resolve_region_rules("medio", scale)
    assert rules.min_area_mm2 == pytest.approx(DETAIL_RULES["medio"][0] * scale**2)
    assert rules.face_area_mm2 < rules.min_area_mm2

    custom = resolve_region_rules("medio", 1.0, 60.0)
    assert custom.min_area_mm2 == 60.0
    assert custom.min_radius_mm > DETAIL_RULES["medio"][1]


def test_reduce_to_budget_respects_limit_and_protection() -> None:
    labels = np.zeros((100, 100), dtype=np.int32)
    for i in range(5):
        labels[10 + i * 18 : 18 + i * 18, 10:18] = 1
    labels[50:54, 70:74] = 2
    centers = np.array([[200, 128, 128], [180, 128, 128], [190, 128, 128]], dtype=np.float32)
    protected = labels == 2
    reduced = reduce_to_budget(labels, centers, 3, protected=protected)
    assert count_regions(reduced) == 3
    assert (reduced[protected] == 2).all()


def _post(client: TestClient, endpoint: str, **fields: object):
    data = {"num_colors": "12", "detail_level": "medio", **{k: str(v) for k, v in fields.items()}}
    return client.post(endpoint, files={"file": ("retrato.jpg", PORTRAIT, "image/jpeg")}, data=data)


def test_larger_min_region_reduces_preview_count(client: TestClient) -> None:
    default = _post(client, "/api/preview")
    custom = _post(client, "/api/preview", min_region_mm2=100)
    assert default.status_code == custom.status_code == 200
    assert custom.json()["stats"]["region_count"] < default.json()["stats"]["region_count"]
    assert custom.json()["stats"]["readable_labels_pct"] >= 95.0


def test_generate_applies_min_region(client: TestClient) -> None:
    counts = []
    for fields in ({}, {"min_region_mm2": 100}):
        response = _post(client, "/api/generate", **fields)
        assert response.status_code == 200, response.text
        body = response.json()
        regions = client.get(f"/api/projects/{body['project_id']}").json()["regions"]
        delete_project(body["project_id"])
        assert all(r["readable"] or r["small_feature"] for r in regions)
        counts.append(body["stats"]["region_count"])
    assert counts[1] < counts[0]


@pytest.mark.parametrize("endpoint", ["/api/preview", "/api/generate"])
@pytest.mark.parametrize("value", [2, 500, "abc", "nan"])
def test_invalid_min_region_is_rejected(client: TestClient, endpoint: str, value: object) -> None:
    response = _post(client, endpoint, min_region_mm2=value)
    assert response.status_code == 422
    assert "tamaño mínimo" in response.json()["detail"]
