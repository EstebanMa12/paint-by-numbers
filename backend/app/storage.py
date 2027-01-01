from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import secrets
import shutil
from pathlib import Path
from typing import Any

import boto3
from botocore.exceptions import ClientError

from app.schemas import OrderRecord, ProjectPayload

DATA_DIR = Path(__file__).resolve().parent.parent / "data" / "projects"
ORDERS_DIR = Path(__file__).resolve().parent.parent / "data" / "orders"
DATA_DIR.mkdir(parents=True, exist_ok=True)
ORDERS_DIR.mkdir(parents=True, exist_ok=True)

PROJECT_ID_RE = re.compile(r"^[A-Za-z0-9_-]{8,64}$")
ORDER_ID_RE = re.compile(r"^[A-Za-z0-9_-]{8,64}$")

R2_REQUIRED_ENV = (
    "R2_BUCKET",
    "R2_ENDPOINT",
    "R2_ACCESS_KEY_ID",
    "R2_SECRET_ACCESS_KEY",
)
R2_PROJECTS_PREFIX = "projects/"
_MISSING_OBJECT_CODES = frozenset({"404", "NoSuchKey", "NotFound", "NoSuchBucket"})

_s3_client_override: Any | None = None
_s3_client: Any | None = None
_s3_client_key: tuple[str, str, str, str] | None = None


def is_valid_project_id(value: str) -> bool:
    return bool(PROJECT_ID_RE.fullmatch(value))


def is_valid_order_id(value: str) -> bool:
    return bool(ORDER_ID_RE.fullmatch(value))


def new_project_id() -> str:
    return secrets.token_urlsafe(16)


def new_order_id() -> str:
    return secrets.token_urlsafe(8)


def new_owner_token() -> str:
    return secrets.token_urlsafe(32)


def hash_owner_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def owner_token_matches(stored_hash: str | None, token: str | None) -> bool:
    if not stored_hash or not token:
        return False
    digest = hash_owner_token(token)
    if len(digest) != len(stored_hash):
        return False
    return hmac.compare_digest(stored_hash, digest)


def r2_configured() -> bool:
    return all(os.getenv(name, "").strip() for name in R2_REQUIRED_ENV)


def set_s3_client_override(client: Any | None) -> None:
    """Sustituye el cliente S3. Las pruebas inyectan un doble en memoria."""
    global _s3_client_override, _s3_client, _s3_client_key
    _s3_client_override = client
    _s3_client = None
    _s3_client_key = None


def project_dir(project_id: str) -> Path:
    if not is_valid_project_id(project_id):
        raise ValueError("Identificador de proyecto no válido.")
    return DATA_DIR / project_id


def order_dir(order_id: str) -> Path:
    if not is_valid_order_id(order_id):
        raise ValueError("Identificador de pedido no válido.")
    return ORDERS_DIR / order_id


def _project_json_path(project_id: str) -> Path | None:
    if not is_valid_project_id(project_id):
        return None
    return DATA_DIR / project_id / "project.json"


def _project_json_key(project_id: str) -> str:
    return f"{R2_PROJECTS_PREFIX}{project_id}/project.json"


def _project_pdf_key(project_id: str) -> str:
    return f"{R2_PROJECTS_PREFIX}{project_id}/template.pdf"


def _r2_bucket() -> str:
    return os.environ["R2_BUCKET"].strip()


def _r2_settings() -> tuple[str, str, str, str]:
    return (
        os.environ["R2_BUCKET"].strip(),
        os.environ["R2_ENDPOINT"].strip(),
        os.environ["R2_ACCESS_KEY_ID"].strip(),
        os.environ["R2_SECRET_ACCESS_KEY"].strip(),
    )


def _build_s3_client() -> Any:
    _bucket, endpoint, access_key, secret_key = _r2_settings()
    return boto3.client(
        "s3",
        endpoint_url=endpoint,
        aws_access_key_id=access_key,
        aws_secret_access_key=secret_key,
        region_name="auto",
    )


def _s3() -> Any:
    global _s3_client, _s3_client_key
    if _s3_client_override is not None:
        return _s3_client_override
    settings = _r2_settings()
    if _s3_client is None or _s3_client_key != settings:
        _s3_client = _build_s3_client()
        _s3_client_key = settings
    return _s3_client


def _is_missing_object(exc: ClientError) -> bool:
    error = exc.response.get("Error", {})
    code = str(error.get("Code", ""))
    status = exc.response.get("ResponseMetadata", {}).get("HTTPStatusCode")
    return code in _MISSING_OBJECT_CODES or status == 404


def _r2_put(key: str, body: bytes, content_type: str) -> None:
    _s3().put_object(
        Bucket=_r2_bucket(),
        Key=key,
        Body=body,
        ContentType=content_type,
    )


def _r2_get(key: str) -> bytes | None:
    try:
        response = _s3().get_object(Bucket=_r2_bucket(), Key=key)
    except ClientError as exc:
        if _is_missing_object(exc):
            return None
        raise
    body = response["Body"]
    data = body.read() if hasattr(body, "read") else body
    return data if isinstance(data, bytes) else bytes(data)


def _r2_exists(key: str) -> bool:
    try:
        _s3().head_object(Bucket=_r2_bucket(), Key=key)
    except ClientError as exc:
        if _is_missing_object(exc):
            return False
        raise
    return True


def _r2_delete(key: str) -> None:
    _s3().delete_object(Bucket=_r2_bucket(), Key=key)


def _project_record(payload: ProjectPayload, owner_token_hash: str) -> dict[str, Any]:
    data = json.loads(payload.model_dump_json())
    data["owner_token_hash"] = owner_token_hash
    return data


def save_project(payload: ProjectPayload, pdf_bytes: bytes, owner_token_hash: str) -> Path:
    record = _project_record(payload, owner_token_hash)
    encoded = json.dumps(record, ensure_ascii=False)
    if r2_configured():
        json_key = _project_json_key(payload.project_id)
        pdf_key = _project_pdf_key(payload.project_id)
        _r2_put(json_key, encoded.encode("utf-8"), "application/json; charset=utf-8")
        try:
            _r2_put(pdf_key, pdf_bytes, "application/pdf")
        except Exception:
            _r2_delete(json_key)
            raise
        return Path(pdf_key)

    pdir = project_dir(payload.project_id)
    pdir.mkdir(parents=True, exist_ok=True)
    (pdir / "project.json").write_text(encoded, encoding="utf-8")
    pdf_path = pdir / "template.pdf"
    pdf_path.write_bytes(pdf_bytes)
    return pdf_path


def load_project(project_id: str) -> ProjectPayload | None:
    raw = _load_project_json_text(project_id)
    if raw is None:
        return None
    return ProjectPayload.model_validate_json(raw)


def load_owner_token_hash(project_id: str) -> str | None:
    raw = _load_project_json_text(project_id)
    if raw is None:
        return None
    try:
        data = json.loads(raw)
    except json.JSONDecodeError:
        return None
    stored = data.get("owner_token_hash")
    return stored if isinstance(stored, str) and stored else None


def _load_project_json_text(project_id: str) -> str | None:
    if not is_valid_project_id(project_id):
        return None
    if r2_configured():
        data = _r2_get(_project_json_key(project_id))
        if data is None:
            return None
        return data.decode("utf-8")
    json_path = _project_json_path(project_id)
    if json_path is None or not json_path.is_file():
        return None
    try:
        return json_path.read_text(encoding="utf-8")
    except OSError:
        return None


def delete_project(project_id: str) -> bool:
    if not is_valid_project_id(project_id):
        return False
    if r2_configured():
        json_key = _project_json_key(project_id)
        if not _r2_exists(json_key):
            return False
        _r2_delete(json_key)
        _r2_delete(_project_pdf_key(project_id))
        return True
    pdir = DATA_DIR / project_id
    if pdir.is_symlink() or not (pdir / "project.json").is_file():
        return False
    shutil.rmtree(pdir)
    return True


def get_pdf_path(project_id: str) -> Path | None:
    if r2_configured() or not is_valid_project_id(project_id):
        return None
    pdf_path = DATA_DIR / project_id / "template.pdf"
    return pdf_path if pdf_path.exists() else None


def get_pdf_bytes(project_id: str) -> bytes | None:
    if not is_valid_project_id(project_id):
        return None
    if r2_configured():
        return _r2_get(_project_pdf_key(project_id))
    pdf_path = get_pdf_path(project_id)
    if pdf_path is None:
        return None
    try:
        return pdf_path.read_bytes()
    except OSError:
        return None


def save_order(
    record: OrderRecord,
    original_jpeg: bytes,
    cropped_jpeg: bytes,
) -> Path:
    odir = order_dir(record.order_id)
    odir.mkdir(parents=True, exist_ok=True)
    (odir / "original.jpg").write_bytes(original_jpeg)
    (odir / "cropped.jpg").write_bytes(cropped_jpeg)
    payload = record.model_dump()
    payload["original_filename"] = "original.jpg"
    payload["cropped_filename"] = "cropped.jpg"
    (odir / "order.json").write_text(
        json.dumps(payload, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return odir


def _disk_usage_bytes(*roots: Path) -> int:
    total = 0
    for root in roots:
        if not root.exists():
            continue
        for path in root.rglob("*"):
            if path.is_file():
                try:
                    total += path.stat().st_size
                except OSError:
                    continue
    return total


def _r2_projects_usage_bytes() -> int:
    """Suma el tamaño de los objetos bajo projects/ listando el bucket.

    El tope MAX_STORAGE_BYTES se aplica a esa suma más los pedidos en disco.
    Listar el bucket en cada generate/order es aceptable para el MVP; no hay
    inventario local ni métricas de Cloudflare.
    """
    client = _s3()
    bucket = _r2_bucket()
    total = 0
    token: str | None = None
    while True:
        kwargs: dict[str, Any] = {"Bucket": bucket, "Prefix": R2_PROJECTS_PREFIX}
        if token:
            kwargs["ContinuationToken"] = token
        response = client.list_objects_v2(**kwargs)
        for item in response.get("Contents") or []:
            total += int(item.get("Size") or 0)
        if not response.get("IsTruncated"):
            break
        next_token = response.get("NextContinuationToken")
        if not next_token:
            break
        token = str(next_token)
    return total


def storage_usage_bytes() -> int:
    if r2_configured():
        return _r2_projects_usage_bytes() + _disk_usage_bytes(ORDERS_DIR)
    return _disk_usage_bytes(DATA_DIR, ORDERS_DIR)
