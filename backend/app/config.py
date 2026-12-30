from __future__ import annotations

import ipaddress
import os
from pathlib import Path
from urllib.parse import urlparse

from dotenv import load_dotenv
from fastapi import HTTPException

BACKEND_ROOT = Path(__file__).resolve().parent.parent
load_dotenv(BACKEND_ROOT / ".env", override=False)

LOOPBACK_HOSTS = frozenset({"localhost", "127.0.0.1", "::1"})


def is_production() -> bool:
    return os.getenv("APP_ENV", "development").strip().lower() in {"production", "prod"}


def is_public_host(url: str) -> bool:
    """True si la URL usa un nombre de dominio y no una IP ni localhost."""
    host = (urlparse(url).hostname or "").lower().rstrip(".")
    if not host or host in LOOPBACK_HOSTS or host.endswith(".localhost"):
        return False
    try:
        ipaddress.ip_address(host)
    except ValueError:
        return True
    return False


def assistant_link_enabled(url: str) -> bool:
    """En producción solo se ofrece el asistente con una URL pública."""
    return not is_production() or is_public_host(url)


def public_app_url() -> str:
    return os.getenv("PUBLIC_APP_URL", "").strip().rstrip("/")


def public_app_origin() -> str | None:
    url = public_app_url()
    if not url:
        return None
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        return None
    return f"{parsed.scheme}://{parsed.netloc}"


def cors_allow_origins() -> list[str]:
    origins = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]
    origin = public_app_origin()
    if origin is not None and origin not in origins:
        origins.append(origin)
    return origins


def require_public_app_url() -> str:
    url = public_app_url()
    if not url:
        raise HTTPException(
            status_code=500,
            detail=(
                "Falta configurar PUBLIC_APP_URL. Indica la URL pública de la "
                "aplicación, sin localhost."
            ),
        )

    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    if parsed.scheme not in {"http", "https"} or not parsed.netloc or not host:
        raise HTTPException(
            status_code=500,
            detail=(
                "PUBLIC_APP_URL no es una URL válida. Usa http o https y un "
                "nombre o IP accesibles desde el celular."
            ),
        )
    if host in LOOPBACK_HOSTS and not is_production():
        raise HTTPException(
            status_code=500,
            detail=(
                "PUBLIC_APP_URL no puede apuntar a localhost. Usa la URL pública "
                "de la aplicación."
            ),
        )
    return url
