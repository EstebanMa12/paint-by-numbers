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
PRIVACY_POLICY_VERSION = "borrador-1"
DEFAULT_MAX_STORAGE_BYTES = 2 * 1024 * 1024 * 1024
DEV_CORS_ORIGIN_REGEX = r"^http://192\.168\.\d+\.\d+:5173$"
CORS_ALLOW_METHODS_PRODUCTION = ["GET", "POST", "DELETE", "OPTIONS"]
CORS_ALLOW_HEADERS_PRODUCTION = ["Content-Type", "X-Owner-Token"]


def is_production() -> bool:
    return os.getenv("APP_ENV", "development").strip().lower() in {"production", "prod"}


def trust_proxy() -> bool:
    """Confía en X-Forwarded-For si TRUST_PROXY=1.

    En producción, si TRUST_PROXY no está definido, también se confía en el
    proxy (Cloud Run escribe esa cabecera). TRUST_PROXY=0 lo desactiva.
    """
    raw = os.getenv("TRUST_PROXY", "").strip()
    if raw == "1":
        return True
    if raw == "0":
        return False
    return is_production()


def max_storage_bytes() -> int:
    raw = os.getenv("MAX_STORAGE_BYTES", "").strip()
    if not raw:
        return DEFAULT_MAX_STORAGE_BYTES
    try:
        value = int(raw)
    except ValueError:
        return DEFAULT_MAX_STORAGE_BYTES
    return value if value > 0 else DEFAULT_MAX_STORAGE_BYTES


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
    if is_production():
        origin = public_app_origin()
        return [origin] if origin is not None else []
    origins = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]
    origin = public_app_origin()
    if origin is not None and origin not in origins:
        origins.append(origin)
    return origins


def cors_allow_origin_regex() -> str | None:
    if is_production():
        return None
    return DEV_CORS_ORIGIN_REGEX


def cors_allow_methods() -> list[str]:
    if is_production():
        return list(CORS_ALLOW_METHODS_PRODUCTION)
    return ["*"]


def cors_allow_headers() -> list[str]:
    if is_production():
        return list(CORS_ALLOW_HEADERS_PRODUCTION)
    return ["*"]


def fastapi_docs_kwargs() -> dict[str, str | None]:
    if is_production():
        return {"docs_url": None, "redoc_url": None, "openapi_url": None}
    return {"docs_url": "/docs", "redoc_url": "/redoc", "openapi_url": "/openapi.json"}


def validate_production_settings() -> None:
    """Falla el arranque si la configuración de producción es insegura o incompleta."""
    if not is_production():
        return
    url = public_app_url()
    parsed = urlparse(url)
    if (
        not url
        or parsed.scheme != "https"
        or not parsed.netloc
        or not is_public_host(url)
    ):
        raise RuntimeError(
            "La configuración de producción no es válida. "
            "PUBLIC_APP_URL debe ser una URL https con un dominio público."
        )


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
