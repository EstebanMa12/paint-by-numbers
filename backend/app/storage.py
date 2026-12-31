from __future__ import annotations

import hashlib
import hmac
import json
import re
import secrets
import shutil
from pathlib import Path

from app.schemas import OrderRecord, ProjectPayload

DATA_DIR = Path(__file__).resolve().parent.parent / "data" / "projects"
ORDERS_DIR = Path(__file__).resolve().parent.parent / "data" / "orders"
DATA_DIR.mkdir(parents=True, exist_ok=True)
ORDERS_DIR.mkdir(parents=True, exist_ok=True)

PROJECT_ID_RE = re.compile(r"^[A-Za-z0-9_-]{8,64}$")
ORDER_ID_RE = re.compile(r"^[A-Za-z0-9_-]{8,64}$")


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


def save_project(payload: ProjectPayload, pdf_bytes: bytes, owner_token_hash: str) -> Path:
    pdir = project_dir(payload.project_id)
    pdir.mkdir(parents=True, exist_ok=True)
    data = json.loads(payload.model_dump_json())
    data["owner_token_hash"] = owner_token_hash
    (pdir / "project.json").write_text(
        json.dumps(data, ensure_ascii=False),
        encoding="utf-8",
    )
    pdf_path = pdir / "template.pdf"
    pdf_path.write_bytes(pdf_bytes)
    return pdf_path


def load_project(project_id: str) -> ProjectPayload | None:
    json_path = _project_json_path(project_id)
    if json_path is None or not json_path.exists():
        return None
    return ProjectPayload.model_validate_json(json_path.read_text(encoding="utf-8"))


def load_owner_token_hash(project_id: str) -> str | None:
    json_path = _project_json_path(project_id)
    if json_path is None or not json_path.is_file():
        return None
    try:
        data = json.loads(json_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    stored = data.get("owner_token_hash")
    return stored if isinstance(stored, str) and stored else None


def delete_project(project_id: str) -> bool:
    if not is_valid_project_id(project_id):
        return False
    pdir = DATA_DIR / project_id
    if pdir.is_symlink() or not (pdir / "project.json").is_file():
        return False
    shutil.rmtree(pdir)
    return True


def get_pdf_path(project_id: str) -> Path | None:
    if not is_valid_project_id(project_id):
        return None
    pdf_path = DATA_DIR / project_id / "template.pdf"
    return pdf_path if pdf_path.exists() else None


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


def storage_usage_bytes() -> int:
    total = 0
    for root in (DATA_DIR, ORDERS_DIR):
        if not root.exists():
            continue
        for path in root.rglob("*"):
            if path.is_file():
                try:
                    total += path.stat().st_size
                except OSError:
                    continue
    return total
