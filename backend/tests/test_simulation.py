from __future__ import annotations

import base64

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.pipeline import PipelineResult, run_pipeline
from app.simulation import MAX_EDGE_SHIFT, TEXTURE_AMPLITUDE, render_simulation
from app.storage import delete_project

MAX_SHIFT = MAX_EDGE_SHIFT + TEXTURE_AMPLITUDE + 1


@pytest.fixture(scope="module")
def photo() -> bytes:
    y, x = np.mgrid[0:240, 0:180].astype(np.float32)
    image = np.stack((x * 1.3, y, 255 - (x + y) / 2), axis=2)
    cv2.circle(image, (90, 120), 45, (30, 200, 240), -1)
    noise = np.random.default_rng(3).normal(0, 6, image.shape)
    return cv2.imencode(".png", np.clip(image + noise, 0, 255).astype(np.uint8))[1].tobytes()


def _palette_bgr(result: PipelineResult) -> np.ndarray:
    return np.array([c.rgb[::-1] for c in result.palette], dtype=np.int32)


def _labels(flat: np.ndarray, palette: np.ndarray) -> np.ndarray:
    labels = np.full(flat.shape[:2], -1, np.int32)
    for i, color in enumerate(palette):
        labels[(flat == color).all(axis=2)] = i
    assert (labels >= 0).all()
    return labels


@pytest.mark.parametrize("preview_mode", [True, False])
def test_simulation_stays_close_to_palette(photo: bytes, preview_mode: bool) -> None:
    result = run_pipeline(photo, num_colors=10, preview_mode=preview_mode)
    palette = _palette_bgr(result)
    pixels = result.simulated_bgr.reshape(-1, 3).astype(np.int32)
    unique = np.unique(pixels, axis=0)
    nearest = np.abs(unique[:, None, :] - palette[None, :, :]).max(axis=2).min(axis=1)
    assert nearest.max() <= MAX_SHIFT
    assert len(unique) > len(palette)
    assert np.abs(result.simulated_bgr.astype(np.int32) - result.flat_bgr).mean() < 6


def test_simulation_ignores_the_original_photo(photo: bytes) -> None:
    result = run_pipeline(photo, num_colors=10)
    palette = _palette_bgr(result)
    labels = _labels(result.flat_bgr, palette)
    again = render_simulation(labels, palette.astype(np.uint8))
    # Con solo zonas y paleta se obtiene la misma imagen: no se mezcla la foto.
    assert np.array_equal(again, result.simulated_bgr)


def test_protected_features_keep_their_shape() -> None:
    labels = np.zeros((200, 200), np.int32)
    cv2.ellipse(labels, (100, 100), (8, 2), 20, 0, 360, 1, -1)
    palette = np.array([[150, 180, 230], [30, 30, 40]], np.uint8)
    out = render_simulation(labels, palette, protected=labels == 1)
    assert (out[labels == 1].mean(axis=1) < 100).all()


def test_faces_get_less_texture() -> None:
    labels = np.zeros((300, 300), np.int32)
    palette = np.array([[120, 130, 140]], np.uint8)
    faces = np.zeros(labels.shape, bool)
    faces[100:200, 100:200] = True
    plain = render_simulation(labels, palette)[120:180, 120:180, 0].astype(float)
    soft = render_simulation(labels, palette, faces=faces)[120:180, 120:180, 0].astype(float)
    assert soft.std() < plain.std() * 0.7


def _decode(data: str) -> np.ndarray:
    return cv2.imdecode(np.frombuffer(base64.b64decode(data), np.uint8), cv2.IMREAD_COLOR)


def test_preview_and_generate_share_the_render(client: TestClient, photo: bytes) -> None:
    files = {"file": ("foto.png", photo, "image/png")}
    preview = client.post("/api/preview", files=files, data={"num_colors": "8"}).json()
    generated = client.post("/api/generate", files=files, data={"num_colors": "8"}).json()
    delete_project(generated["project_id"])
    assert np.array_equal(_decode(preview["simulated_png_b64"]), _decode(generated["simulated_png_b64"]))
    palette = np.array([c["rgb"][::-1] for c in preview["palette"]], dtype=np.int32)
    _labels(_decode(preview["flat_png_b64"]), palette)
