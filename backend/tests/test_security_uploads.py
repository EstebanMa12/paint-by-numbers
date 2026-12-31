from __future__ import annotations

import io
import struct
import zlib

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.uploads import MAX_UPLOAD_BYTES, TOO_HEAVY_MESSAGE


def _png_with_size(width: int, height: int) -> bytes:
    def chunk(tag: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IEND", b"")


def _preview(client: TestClient, payload: bytes, filename: str = "foto.png", content_type: str = "image/png"):
    return client.post(
        "/api/preview",
        files={"file": (filename, payload, content_type)},
        data={"num_colors": "8", "enhance_faces": "false"},
    )


def test_upload_limit_constant_is_25_mib() -> None:
    assert MAX_UPLOAD_BYTES == 25 * 1024 * 1024


def test_oversized_file_is_rejected(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("app.uploads.MAX_UPLOAD_BYTES", 64)
    response = _preview(client, b"\x89PNG" + b"x" * 80)
    assert response.status_code == 413
    assert response.json()["detail"] == TOO_HEAVY_MESSAGE


def test_oversized_request_content_length_is_rejected(client: TestClient) -> None:
    huge = b"\x89PNG" + b"x" * (26 * 1024 * 1024)
    response = _preview(client, huge)
    assert response.status_code == 413
    detail = response.json()["detail"]
    assert isinstance(detail, str)
    assert "25 MB" in detail


def test_fake_format_is_rejected_even_with_png_headers(client: TestClient) -> None:
    gif = b"GIF89a" + b"\x00" * 32
    response = _preview(client, gif, filename="foto.png", content_type="image/png")
    assert response.status_code == 400
    detail = response.json()["detail"]
    assert "JPG" in detail or "PNG" in detail


def test_pixel_bomb_is_rejected_before_decode(client: TestClient) -> None:
    bomb = _png_with_size(10001, 10001)
    response = _preview(client, bomb)
    assert response.status_code == 400
    detail = response.json()["detail"]
    assert isinstance(detail, str)
    assert "grande" in detail.lower() or "liviana" in detail.lower()


def test_valid_png_still_previews(client: TestClient, sample_png_bytes: bytes) -> None:
    response = _preview(client, sample_png_bytes)
    assert response.status_code == 200, response.text


def test_jpeg_magic_is_accepted(client: TestClient) -> None:
    image = Image.new("RGB", (48, 48), (120, 80, 40))
    buf = io.BytesIO()
    image.save(buf, format="JPEG", quality=90)
    response = _preview(client, buf.getvalue(), filename="foto.jpg", content_type="image/jpeg")
    assert response.status_code == 200, response.text
