# Imagen de la API FastAPI para Google Cloud Run.
# Construcción (contexto = carpeta backend):
#   docker build -t paint-by-numbers-backend backend
#
# Cloud Run inyecta PORT. En producción define:
#   APP_ENV=production
#   PUBLIC_APP_URL=https://tu-dominio
#   TRUST_PROXY=1
# TRUST_PROXY=1 hace que el límite de peticiones use X-Forwarded-For
# (Cloud Run escribe esa cabecera). Si TRUST_PROXY no está definido y
# APP_ENV es production, el backend también confía en el proxy.
# TRUST_PROXY=0 lo desactiva.

FROM python:3.12-slim-bookworm

COPY --from=ghcr.io/astral-sh/uv:0.14.0 /uv /uvx /bin/

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_NO_DEV=1 \
    UV_PYTHON_DOWNLOADS=0 \
    PYTHONPATH=/app \
    PATH="/app/.venv/bin:$PATH" \
    PORT=8000

WORKDIR /app

# opencv-python-headless y scikit-learn necesitan estas libs en runtime.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        libglib2.0-0 \
        libgomp1 \
    && rm -rf /var/lib/apt/lists/*

COPY pyproject.toml uv.lock README.md ./
COPY src ./src
RUN uv sync --frozen --no-dev --no-install-project

COPY app ./app
RUN uv sync --frozen --no-dev \
    && mkdir -p /app/data/projects /app/data/orders

# El modelo YuNet viaja dentro de app/models/.
RUN test -f /app/app/models/face_detection_yunet_2023mar.onnx

RUN useradd --create-home --uid 1000 --shell /usr/sbin/nologin appuser \
    && chown -R appuser:appuser /app
USER appuser

EXPOSE 8000

# Forma shell para expandir PORT; exec para que uvicorn reciba SIGTERM.
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
