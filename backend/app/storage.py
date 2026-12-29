from __future__ import annotations

import secrets
from pathlib import Path

from app.schemas import ProjectPayload

DATA_DIR = Path(__file__).resolve().parent.parent / "data" / "projects"
DATA_DIR.mkdir(parents=True, exist_ok=True)


def new_project_id() -> str:
    # 8 caracteres URL-safe: QR limpio y fácil de escanear
    return secrets.token_urlsafe(6)


def project_dir(project_id: str) -> Path:
    # Evita path traversal si alguien pasa caracteres raros
    safe_id = "".join(c for c in project_id if c.isalnum() or c in "-_")
    return DATA_DIR / safe_id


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


def get_pdf_path(project_id: str) -> Path | None:
    pdf_path = project_dir(project_id) / "template.pdf"
    return pdf_path if pdf_path.exists() else None