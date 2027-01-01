from __future__ import annotations

import io
import os
from collections.abc import Iterator

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

os.environ["PUBLIC_APP_URL"] = "http://pbn.test:5173"

from app.limits import reset_limits
from app.main import app


@pytest.fixture(autouse=True)
def _reset_security_limits() -> Iterator[None]:
    reset_limits()
    yield
    reset_limits()


@pytest.fixture(autouse=True)
def _disk_storage_by_default(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in (
        "R2_BUCKET",
        "R2_ENDPOINT",
        "R2_ACCESS_KEY_ID",
        "R2_SECRET_ACCESS_KEY",
    ):
        monkeypatch.delenv(name, raising=False)


@pytest.fixture
def client() -> TestClient:
    return TestClient(app)


@pytest.fixture
def sample_png_bytes() -> bytes:
    rng = np.random.default_rng(7)
    pixels = rng.integers(30, 230, size=(120, 96, 3), dtype=np.uint8)
    pixels[:40, :] = (210, 80, 70)
    pixels[40:80, :] = (70, 140, 210)
    pixels[80:, :] = (90, 180, 90)
    image = Image.fromarray(pixels, mode="RGB")
    buf = io.BytesIO()
    image.save(buf, format="PNG")
    return buf.getvalue()
