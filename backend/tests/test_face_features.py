from __future__ import annotations

from pathlib import Path

import cv2
import numpy as np
import pytest

from app import pipeline
from app.colors import to_real_lab
from app.face_features import (
    MAX_FACE_REGION_GROWTH,
    build_face_features,
    extract_feature_cores,
    reserve_face_colors,
    stamp_features,
)
from app.faces import Face, detect_faces, transform_faces
from app.pipeline import PipelineResult, run_pipeline
from app.regions import count_regions

PORTRAIT = (Path(__file__).parent / "fixtures" / "portrait.jpg").read_bytes()


def _face(x: float = 50, y: float = 40, scale: float = 1.0) -> Face:
    points = np.array([[30, 45], [70, 45], [50, 70], [35, 95], [65, 95]], dtype=np.float32)
    return Face(x, y, 100 * scale, 130 * scale, 0.95, points * scale + np.array([x, y], np.float32))


def _draw(image: np.ndarray, face: Face) -> None:
    pts = face.landmarks.astype(int)
    cv2.ellipse(image, (int(face.x + face.w / 2), int(face.y + face.h / 2)), (int(face.w / 2), int(face.h / 2)), 0, 0, 360, (140, 170, 220), -1)
    for x, y in pts[:2]:
        cv2.ellipse(image, (int(x), int(y)), (9, 5), 0, 0, 360, (30, 35, 45), -1)
    mx, my = ((pts[3] + pts[4]) / 2).astype(int)
    cv2.ellipse(image, (int(mx), int(my)), (15, 6), 0, 0, 360, (70, 70, 170), -1)


@pytest.fixture(scope="module")
def runs() -> dict[str, tuple[PipelineResult, PipelineResult]]:
    return {
        level: (
            run_pipeline(PORTRAIT, num_colors=18, detail_level=level),
            run_pipeline(PORTRAIT, num_colors=18, detail_level=level, enhance_face_details=False),
        )
        for level in ("amplio", "medio", "fino")
    }


def test_masks_follow_landmarks() -> None:
    face = _face()
    features = build_face_features((220, 200), [face])
    eyes = [f for f in features.features if f.kind == "eye"]
    mouth = [f for f in features.features if f.kind == "mouth"]
    assert len(eyes) == 2 and len(mouth) == 1
    for eye, (x, y) in zip(eyes, face.landmarks[:2].astype(int)):
        assert eye.window[y, x]
    mx, my = ((face.landmarks[3] + face.landmarks[4]) / 2).astype(int)
    assert mouth[0].window[my, mx]
    assert not features.mask[0, 0]


def test_masks_follow_crop_and_resize() -> None:
    moved, _ = transform_faces([_face()], 40, 20, 160, 200, 320, 400)
    eyes = [f for f in build_face_features((400, 320), moved).features if f.kind == "eye"]
    assert eyes[0].center == pytest.approx(((80 - 40) * 2, (85 - 20) * 2))


def test_each_face_gets_its_own_features() -> None:
    image = np.full((240, 400, 3), (90, 120, 90), np.uint8)
    faces = [_face(30, 40), _face(230, 40)]
    for face in faces:
        _draw(image, face)
    features = build_face_features(image.shape[:2], faces)
    extract_feature_cores(image, features, faces, 2.0)
    for index in (0, 1):
        kinds = sorted(f.kind for f in features.features if f.face == index and f.core is not None)
        assert kinds.count("eye") == 2 and kinds.count("mouth") == 1


def test_dark_tone_is_reserved_for_eyes() -> None:
    image = np.full((240, 200, 3), (90, 120, 90), np.uint8)
    face = _face()
    _draw(image, face)
    features = build_face_features(image.shape[:2], [face])
    extract_feature_cores(image, features, [face], 2.0)
    lab = cv2.cvtColor(image, cv2.COLOR_BGR2LAB).astype(np.float32)
    centers = np.array([lab[0, 0], lab[110, 100]], dtype=np.float32)
    labels = np.zeros(image.shape[:2], np.int32)
    labels, centers = reserve_face_colors(image, labels, centers, features, 8)
    assert to_real_lab(centers)[:, 0].min() < 30
    stamped, protected = stamp_features(labels, centers, features)
    assert protected[85, 80] and protected[85, 120]
    assert count_regions(stamped) >= 4


def test_photo_without_faces_is_unchanged(sample_png_bytes: bytes) -> None:
    on = run_pipeline(sample_png_bytes, num_colors=8)
    off = run_pipeline(sample_png_bytes, num_colors=8, enhance_face_details=False)
    assert on.protected_features is None
    assert on.palette == off.palette
    assert np.array_equal(on.template_bgr, off.template_bgr)


def test_disabled_enhancement_skips_features(monkeypatch: pytest.MonkeyPatch) -> None:
    def fail(*_args, **_kwargs):
        raise AssertionError("No debía construir máscaras de rasgos.")

    monkeypatch.setattr(pipeline, "build_face_features", fail)
    result = run_pipeline(PORTRAIT, num_colors=8, enhance_face_details=False)
    assert result.analysis.faces and result.protected_features is None


@pytest.mark.parametrize("level", ["amplio", "medio", "fino"])
def test_face_protection_stays_within_budget(runs, level: str) -> None:
    on, off = runs[level]
    assert on.stats.region_count <= off.stats.region_count * MAX_FACE_REGION_GROWTH
    assert on.stats.readable_labels_pct == 100.0


def test_eyes_and_mouth_keep_their_own_region(runs) -> None:
    on, _ = runs["medio"]
    image = cv2.imdecode(np.frombuffer(PORTRAIT, np.uint8), cv2.IMREAD_COLOR)
    h, w = image.shape[:2]
    crop = on.analysis.crop
    x, y = round(crop.x * w), round(crop.y * h)
    out_h, out_w = on.protected_features.shape
    faces, _ = transform_faces(
        detect_faces(image)[0], x, y, round(crop.width * w), round(crop.height * h), out_w, out_h
    )
    for feature in build_face_features((out_h, out_w), faces).features:
        if not feature.essential:
            continue
        assert (on.protected_features & feature.window).any(), feature.kind
        inside = [
            r for r in on.regions
            if on.protected_features[int(r.label_y / on.height_mm * out_h), int(r.label_x / on.width_mm * out_w)]
            and feature.window[int(r.label_y / on.height_mm * out_h), int(r.label_x / on.width_mm * out_w)]
        ]
        assert inside and all(r.readable for r in inside), feature.kind
