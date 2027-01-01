from __future__ import annotations

import io
import json
from collections.abc import Iterator
from typing import Any

import pytest
from botocore.exceptions import ClientError
from fastapi.testclient import TestClient

from app import storage
from app.schemas import OrderRecord, ProjectPayload
from app.storage import (
    get_pdf_bytes,
    get_pdf_path,
    load_owner_token_hash,
    load_project,
    r2_configured,
    save_order,
    save_project,
    set_s3_client_override,
    storage_usage_bytes,
)

R2_ENV = {
    "R2_BUCKET": "pbn-private",
    "R2_ENDPOINT": "https://example.r2.cloudflarestorage.com",
    "R2_ACCESS_KEY_ID": "test-access",
    "R2_SECRET_ACCESS_KEY": "test-secret",
}


class FakeS3Client:
    """Doble en memoria de la API S3 que usa el almacenamiento R2."""

    def __init__(self) -> None:
        self.objects: dict[tuple[str, str], bytes] = {}

    def put_object(
        self,
        *,
        Bucket: str,
        Key: str,
        Body: bytes,
        ContentType: str | None = None,
    ) -> dict[str, Any]:
        data = Body if isinstance(Body, bytes) else Body.read()
        self.objects[(Bucket, Key)] = data
        return {}

    def get_object(self, *, Bucket: str, Key: str) -> dict[str, Any]:
        try:
            data = self.objects[(Bucket, Key)]
        except KeyError as exc:
            raise ClientError(
                {"Error": {"Code": "NoSuchKey", "Message": "Not found"}},
                "GetObject",
            ) from exc
        return {"Body": io.BytesIO(data)}

    def head_object(self, *, Bucket: str, Key: str) -> dict[str, Any]:
        if (Bucket, Key) not in self.objects:
            raise ClientError(
                {
                    "Error": {"Code": "404", "Message": "Not found"},
                    "ResponseMetadata": {"HTTPStatusCode": 404},
                },
                "HeadObject",
            )
        return {"ContentLength": len(self.objects[(Bucket, Key)])}

    def delete_object(self, *, Bucket: str, Key: str) -> dict[str, Any]:
        self.objects.pop((Bucket, Key), None)
        return {}

    def list_objects_v2(
        self,
        *,
        Bucket: str,
        Prefix: str = "",
        ContinuationToken: str | None = None,
    ) -> dict[str, Any]:
        del ContinuationToken
        contents = [
            {"Key": key, "Size": len(data)}
            for (bucket, key), data in self.objects.items()
            if bucket == Bucket and key.startswith(Prefix)
        ]
        return {"Contents": contents, "IsTruncated": False}


def _payload(project_id: str = "r2Project1") -> ProjectPayload:
    return ProjectPayload(
        project_id=project_id,
        paper_format="A4",
        width_mm=210.0,
        height_mm=297.0,
        palette=[
            {
                "index": 1,
                "hex": "#FFFFFF",
                "rgb": [255, 255, 255],
                "area_pct": 100.0,
            }
        ],
        regions=[],
        stats={
            "width_mm": 210.0,
            "height_mm": 297.0,
            "region_count": 0,
            "readable_labels_pct": 100.0,
            "processing_ms": 1,
        },
        created_at="2026-01-01T00:00:00+00:00",
    )


@pytest.fixture
def fake_r2(monkeypatch: pytest.MonkeyPatch) -> Iterator[FakeS3Client]:
    for name, value in R2_ENV.items():
        monkeypatch.setenv(name, value)
    client = FakeS3Client()
    set_s3_client_override(client)
    yield client
    set_s3_client_override(None)


@pytest.fixture
def isolated_disk(tmp_path, monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    monkeypatch.setattr(storage, "DATA_DIR", tmp_path / "projects")
    monkeypatch.setattr(storage, "ORDERS_DIR", tmp_path / "orders")
    storage.DATA_DIR.mkdir()
    storage.ORDERS_DIR.mkdir()
    yield


def test_disk_is_default_when_r2_vars_are_absent(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in R2_ENV:
        monkeypatch.delenv(name, raising=False)
    assert r2_configured() is False


def test_partial_r2_vars_keep_disk_backend(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("R2_BUCKET", "pbn-private")
    monkeypatch.delenv("R2_ENDPOINT", raising=False)
    monkeypatch.delenv("R2_ACCESS_KEY_ID", raising=False)
    monkeypatch.delenv("R2_SECRET_ACCESS_KEY", raising=False)
    assert r2_configured() is False


def test_r2_save_load_pdf_and_delete(fake_r2: FakeS3Client, isolated_disk: None) -> None:
    payload = _payload()
    pdf_bytes = b"%PDF-1.4 r2-test"
    owner_hash = "abc123hash"

    save_project(payload, pdf_bytes, owner_hash)

    bucket = R2_ENV["R2_BUCKET"]
    assert (bucket, "projects/r2Project1/project.json") in fake_r2.objects
    assert fake_r2.objects[(bucket, "projects/r2Project1/template.pdf")] == pdf_bytes
    assert not (storage.DATA_DIR / "r2Project1").exists()
    assert get_pdf_path("r2Project1") is None

    loaded = load_project("r2Project1")
    assert loaded is not None
    assert loaded.project_id == "r2Project1"
    assert loaded.paper_format == "A4"
    stored = json.loads(fake_r2.objects[(bucket, "projects/r2Project1/project.json")])
    assert stored["owner_token_hash"] == owner_hash
    assert "owner_token" not in stored
    assert load_owner_token_hash("r2Project1") == owner_hash
    assert get_pdf_bytes("r2Project1") == pdf_bytes
    assert storage_usage_bytes() >= len(pdf_bytes)

    assert storage.delete_project("r2Project1") is True
    assert load_project("r2Project1") is None
    assert get_pdf_bytes("r2Project1") is None
    assert storage.delete_project("r2Project1") is False
    assert fake_r2.objects == {}


def test_r2_missing_project_returns_none(fake_r2: FakeS3Client) -> None:
    del fake_r2
    assert load_project("missingId") is None
    assert get_pdf_bytes("missingId") is None
    assert storage.delete_project("missingId") is False


def test_orders_stay_on_disk_when_r2_is_enabled(
    fake_r2: FakeS3Client, isolated_disk: None
) -> None:
    record = OrderRecord(
        order_id="orderR2x1",
        created_at="2026-01-01T00:00:00+00:00",
        name="Ana Pérez",
        email="ana@example.com",
        whatsapp="+57 300 000 0000",
        city="Medellín",
        address="Calle 10 # 20-30",
        paper_format="40x50",
        finish="enrollado",
        orientation="portrait",
        num_colors=24,
        data_consent=True,
    )
    folder = save_order(record, b"original-jpeg", b"cropped-jpeg")
    assert folder == storage.ORDERS_DIR / "orderR2x1"
    assert (folder / "order.json").is_file()
    assert (folder / "original.jpg").read_bytes() == b"original-jpeg"
    assert fake_r2.objects == {}
    assert storage_usage_bytes() >= len(b"original-jpeg") + len(b"cropped-jpeg")


def test_pdf_endpoint_serves_r2_bytes(
    client: TestClient, fake_r2: FakeS3Client, isolated_disk: None
) -> None:
    payload = _payload("r2PdfApi1")
    pdf_bytes = b"%PDF-1.4 served-from-r2"
    save_project(payload, pdf_bytes, "owner-hash")

    response = client.get("/api/projects/r2PdfApi1/pdf")
    assert response.status_code == 200
    assert response.content == pdf_bytes
    assert response.headers["content-type"].startswith("application/pdf")
    assert "paint-by-numbers-r2PdfApi1.pdf" in response.headers["content-disposition"]
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["x-robots-tag"] == "noindex, nofollow"

    loaded = client.get("/api/projects/r2PdfApi1")
    assert loaded.status_code == 200
    assert loaded.json()["project_id"] == "r2PdfApi1"
