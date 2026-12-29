from __future__ import annotations

import json
import secrets
import shutil
from pathlib import Path

from app.schemas import OrderRecord, ProjectPayload

DATA_DIR = Path(__file__).resolve().parent.parent / "data" / "projects"
ORDERS_DIR = Path(__file__).resolve().parent.parent / "data" / "orders"
DATA_DIR.mkdir(parents=True, exist_ok=True)
ORDERS_DIR.mkdir(parents=True, exist_ok=True)


def new_project_id() -> str:
    # 8 caracteres URL-safe: QR limpio y fácil de escanear
    return secrets.token_urlsafe(6)


def new_order_id() -> str:
    return secrets.token_urlsafe(8)


def _safe_id(value: str) -> str:
    # Evita path traversal si alguien pasa caracteres raros
    return "".join(c for c in value if c.isalnum() or c in "-_")


def project_dir(project_id: str) -> Path:
    return DATA_DIR / _safe_id(project_id)


def order_dir(order_id: str) -> Path:
    return ORDERS_DIR / _safe_id(order_id)


def save_project(payload: ProjectPayload, pdf_bytes: bytes) -> Path:
    pdir = project_dir(payload.project_id)
    pdir.mkdir(parents=True, exist_ok=True)
    (pdir / "project.json").write_text(payload.model_dump_json(), encoding="utf-8")
    pdf_path = pdir / "template.pdf"
    pdf_path.write_bytes(pdf_bytes)
    return pdf_path


def load_project(project_id: str) -> ProjectPayload | None:
    json_path = project_dir(project_id) / "project.json"
    if not json_path.exists():
        return None
    return ProjectPayload.model_validate_json(json_path.read_text(encoding="utf-8"))


def delete_project(project_id: str) -> bool:
    if not project_id or _safe_id(project_id) != project_id:
        return False
    pdir = project_dir(project_id)
    if pdir.is_symlink() or not (pdir / "project.json").is_file():
        return False
    shutil.rmtree(pdir)
    return True


def get_pdf_path(project_id: str) -> Path | None:
    pdf_path = project_dir(project_id) / "template.pdf"
    return pdf_path if pdf_path.exists() else None


def save_order(
    record: OrderRecord,
    original_bytes: bytes,
    original_suffix: str,
    cropped_bytes: bytes | None = None,
) -> Path:
    odir = order_dir(record.order_id)
    odir.mkdir(parents=True, exist_ok=True)
    suffix = original_suffix if original_suffix.startswith(".") else f".{original_suffix}"
    if suffix.lower() not in {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".gif"}:
        suffix = ".bin"
    original_name = f"original{suffix.lower()}"
    (odir / original_name).write_bytes(original_bytes)
    payload = record.model_dump()
    payload["original_filename"] = original_name
    if cropped_bytes is not None:
        (odir / "cropped.jpg").write_bytes(cropped_bytes)
        payload["cropped_filename"] = "cropped.jpg"
    (odir / "order.json").write_text(
        json.dumps(payload, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return odir