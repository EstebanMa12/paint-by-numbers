from __future__ import annotations

import logging
import threading
import time
from collections import defaultdict, deque
from collections.abc import Callable
from functools import partial
from typing import TypeVar

import anyio
from fastapi import HTTPException, Request

from app.config import max_storage_bytes, trust_proxy
from app.storage import storage_usage_bytes

logger = logging.getLogger(__name__)

T = TypeVar("T")

PREVIEW_LIMIT = 30
PREVIEW_WINDOW_SECONDS = 60
GENERATE_LIMIT = 8
GENERATE_WINDOW_SECONDS = 60
ORDERS_LIMIT = 5
ORDERS_WINDOW_SECONDS = 3600
MISSING_PROJECT_LIMIT = 20
MISSING_PROJECT_WINDOW_SECONDS = 60

IMAGE_JOB_SLOTS = 2
IMAGE_JOB_WAIT_SECONDS = 1.5
PREVIEW_TIMEOUT_SECONDS = 30
GENERATE_TIMEOUT_SECONDS = 90
ORDER_TIMEOUT_SECONDS = 90

RATE_LIMIT_MESSAGE = "Hay demasiadas solicitudes. Espera un momento e intenta de nuevo."
IMAGE_BUSY_MESSAGE = "Hay muchas fotos en proceso. Intenta de nuevo en un momento."
IMAGE_TIMEOUT_MESSAGE = "La foto tardó demasiado en procesarse. Intenta de nuevo en un momento."
STORAGE_FULL_MESSAGE = "No hay espacio para guardar más proyectos ahora."
STORAGE_ALERT_RATIO = 0.8

_limiter_lock = threading.Lock()
_hits: dict[tuple[str, str], deque[float]] = defaultdict(deque)
_image_slots = threading.BoundedSemaphore(IMAGE_JOB_SLOTS)
_storage_alert_logged = False


def reset_limits() -> None:
    global _storage_alert_logged
    with _limiter_lock:
        _hits.clear()
        _storage_alert_logged = False


def client_ip(request: Request) -> str:
    if trust_proxy():
        forwarded = request.headers.get("x-forwarded-for", "")
        first = forwarded.split(",")[0].strip()
        if first:
            return first
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def _prune(bucket: deque[float], now: float, window_seconds: float) -> None:
    cutoff = now - window_seconds
    while bucket and bucket[0] <= cutoff:
        bucket.popleft()


def hit_rate_limit(key: str, bucket_name: str, limit: int, window_seconds: float) -> int | None:
    """Registra un intento. Devuelve segundos de Retry-After si se superó el tope."""
    now = time.monotonic()
    with _limiter_lock:
        bucket = _hits[(key, bucket_name)]
        _prune(bucket, now, window_seconds)
        if len(bucket) >= limit:
            retry_after = max(1, int(window_seconds - (now - bucket[0])) + 1)
            return retry_after
        bucket.append(now)
        return None


def enforce_rate_limit(
    request: Request,
    bucket_name: str,
    limit: int,
    window_seconds: float,
) -> None:
    retry_after = hit_rate_limit(client_ip(request), bucket_name, limit, window_seconds)
    if retry_after is None:
        return
    raise HTTPException(
        status_code=429,
        detail=RATE_LIMIT_MESSAGE,
        headers={"Retry-After": str(retry_after)},
    )


def enforce_preview_limit(request: Request) -> None:
    enforce_rate_limit(request, "preview", PREVIEW_LIMIT, PREVIEW_WINDOW_SECONDS)


def enforce_generate_limit(request: Request) -> None:
    enforce_rate_limit(request, "generate", GENERATE_LIMIT, GENERATE_WINDOW_SECONDS)


def enforce_orders_limit(request: Request) -> None:
    enforce_rate_limit(request, "orders", ORDERS_LIMIT, ORDERS_WINDOW_SECONDS)


def enforce_missing_project_limit(request: Request) -> None:
    enforce_rate_limit(
        request,
        "missing_project",
        MISSING_PROJECT_LIMIT,
        MISSING_PROJECT_WINDOW_SECONDS,
    )


def ensure_storage_available() -> None:
    global _storage_alert_logged
    used = storage_usage_bytes()
    cap = max_storage_bytes()
    if cap <= 0:
        return
    if used >= cap:
        logger.warning("El almacenamiento de proyectos llegó al tope.")
        raise HTTPException(status_code=507, detail=STORAGE_FULL_MESSAGE)
    if used >= cap * STORAGE_ALERT_RATIO and not _storage_alert_logged:
        logger.warning("El almacenamiento de proyectos está cerca del tope.")
        _storage_alert_logged = True


def _acquire_image_slot() -> bool:
    if _image_slots.acquire(blocking=False):
        return True
    return _image_slots.acquire(timeout=IMAGE_JOB_WAIT_SECONDS)


async def run_image_job(timeout_seconds: float, fn: Callable[..., T], *args: object, **kwargs: object) -> T:
    acquired = await anyio.to_thread.run_sync(_acquire_image_slot)
    if not acquired:
        raise HTTPException(status_code=503, detail=IMAGE_BUSY_MESSAGE)
    try:
        with anyio.fail_after(timeout_seconds):
            return await anyio.to_thread.run_sync(
                partial(fn, *args, **kwargs),
                abandon_on_cancel=True,
            )
    except TimeoutError as exc:
        raise HTTPException(status_code=503, detail=IMAGE_TIMEOUT_MESSAGE) from exc
    finally:
        _image_slots.release()
