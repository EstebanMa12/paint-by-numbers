from __future__ import annotations

import io
import json
from warnings import catch_warnings, simplefilter

from fastapi import HTTPException, UploadFile
from PIL import Image, UnidentifiedImageError
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.faces import crop_pixels
from app.schemas import CropBox

MAX_UPLOAD_BYTES = 25 * 1024 * 1024
MAX_REQUEST_BYTES = 26 * 1024 * 1024
MAX_IMAGE_PIXELS = 100_000_000
MAX_IMAGE_SIDE = 12_000
UPLOAD_CHUNK_BYTES = 64 * 1024
JPEG_QUALITY = 90

TOO_HEAVY_MESSAGE = "Esta foto es demasiado pesada. Elige una imagen de hasta 25 MB."
REQUEST_TOO_LARGE_MESSAGE = "La solicitud es demasiado grande. Elige una imagen de hasta 25 MB."
UNSUPPORTED_FORMAT_MESSAGE = "Este formato no es compatible. Elige una foto JPG o PNG."
UNREADABLE_IMAGE_MESSAGE = "No pudimos abrir esta foto. Puede que el archivo esté dañado; prueba con otra."
IMAGE_TOO_LARGE_MESSAGE = "Esta foto es demasiado grande para procesarla. Elige una versión más liviana."
EMPTY_IMAGE_MESSAGE = "La imagen está vacía."

JPEG_MAGIC = b"\xff\xd8\xff"
PNG_MAGIC = b"\x89PNG"


def is_jpeg_or_png(image_bytes: bytes) -> bool:
    return image_bytes.startswith(JPEG_MAGIC) or image_bytes.startswith(PNG_MAGIC)


def _too_large_response_body(detail: str) -> bytes:
    return json.dumps({"detail": detail}, ensure_ascii=False).encode("utf-8")


async def _send_too_large(send: Send, detail: str) -> None:
    body = _too_large_response_body(detail)
    await send(
        {
            "type": "http.response.start",
            "status": 413,
            "headers": [
                (b"content-type", b"application/json; charset=utf-8"),
                (b"content-length", str(len(body)).encode("ascii")),
            ],
        }
    )
    await send({"type": "http.response.body", "body": body})


class RequestSizeLimitMiddleware:
    """Rechaza peticiones grandes por Content-Length y corta el stream si se pasa."""

    def __init__(self, app: ASGIApp, max_bytes: int = MAX_REQUEST_BYTES) -> None:
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        headers = {key.lower(): value for key, value in scope.get("headers", [])}
        raw_length = headers.get(b"content-length")
        if raw_length is not None:
            try:
                content_length = int(raw_length.decode("latin-1"))
            except ValueError:
                content_length = -1
            if content_length > self.max_bytes:
                await _send_too_large(send, REQUEST_TOO_LARGE_MESSAGE)
                return

        received = 0
        too_large = False
        response_started = False

        async def limited_receive() -> Message:
            nonlocal received, too_large
            if too_large:
                return {"type": "http.disconnect"}
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > self.max_bytes:
                    too_large = True
                    return {"type": "http.disconnect"}
            return message

        async def limited_send(message: Message) -> None:
            nonlocal response_started
            if too_large and not response_started:
                return
            if message["type"] == "http.response.start":
                response_started = True
            await send(message)

        try:
            await self.app(scope, limited_receive, limited_send)
        except Exception:
            if too_large and not response_started:
                await _send_too_large(send, REQUEST_TOO_LARGE_MESSAGE)
                return
            raise

        if too_large and not response_started:
            await _send_too_large(send, REQUEST_TOO_LARGE_MESSAGE)


async def read_upload_bytes(file: UploadFile, max_bytes: int | None = None) -> bytes:
    limit = MAX_UPLOAD_BYTES if max_bytes is None else max_bytes
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await file.read(UPLOAD_CHUNK_BYTES)
        if not chunk:
            break
        total += len(chunk)
        if total > limit:
            raise HTTPException(status_code=413, detail=TOO_HEAVY_MESSAGE)
        chunks.append(chunk)
    return b"".join(chunks)


def inspect_image_dimensions(image_bytes: bytes) -> tuple[int, int]:
    try:
        with catch_warnings():
            simplefilter("ignore", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(image_bytes)) as image:
                width, height = image.size
    except Image.DecompressionBombError as exc:
        raise HTTPException(status_code=400, detail=IMAGE_TOO_LARGE_MESSAGE) from exc
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=UNREADABLE_IMAGE_MESSAGE) from exc
    if width <= 0 or height <= 0:
        raise HTTPException(status_code=400, detail=UNREADABLE_IMAGE_MESSAGE)
    if width > MAX_IMAGE_SIDE or height > MAX_IMAGE_SIDE or width * height > MAX_IMAGE_PIXELS:
        raise HTTPException(status_code=400, detail=IMAGE_TOO_LARGE_MESSAGE)
    return width, height


def validate_image_bytes(image_bytes: bytes) -> None:
    if not image_bytes:
        raise HTTPException(status_code=400, detail=EMPTY_IMAGE_MESSAGE)
    if not is_jpeg_or_png(image_bytes):
        raise HTTPException(status_code=400, detail=UNSUPPORTED_FORMAT_MESSAGE)
    inspect_image_dimensions(image_bytes)


async def read_and_validate_upload(file: UploadFile) -> bytes:
    image_bytes = await read_upload_bytes(file)
    validate_image_bytes(image_bytes)
    return image_bytes


def _to_rgb_image(image: Image.Image) -> Image.Image:
    if image.mode in {"RGBA", "LA"} or (image.mode == "P" and "transparency" in image.info):
        rgba = image.convert("RGBA")
        background = Image.new("RGB", rgba.size, (255, 255, 255))
        background.paste(rgba, mask=rgba.split()[-1])
        return background
    if image.mode != "RGB":
        return image.convert("RGB")
    return image


def reencode_jpeg(image_bytes: bytes, crop: CropBox | None = None) -> bytes:
    try:
        with Image.open(io.BytesIO(image_bytes)) as source:
            source.load()
            image = _to_rgb_image(source)
            if crop is not None:
                width, height = image.size
                x0, y0, x1, y1 = crop_pixels(crop, width, height)
                image = image.crop((x0, y0, x1, y1))
            buffer = io.BytesIO()
            image.save(buffer, format="JPEG", quality=JPEG_QUALITY)
            return buffer.getvalue()
    except HTTPException:
        raise
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="El recorte de la imagen no es válido.") from exc
    except (UnidentifiedImageError, OSError) as exc:
        raise HTTPException(status_code=400, detail=UNREADABLE_IMAGE_MESSAGE) from exc
