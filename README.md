# Paint by Numbers

MVP para convertir una foto en una plantilla física de pintar por números y en un asistente móvil que se abre con un código QR. No hay login: el proyecto se genera en local y el avance de pintura se guarda en el navegador.

## Qué incluye

- **Estudio generador** (`/`): subes una imagen, ajustas papel, colores y detalle, comparas la foto con la plantilla y exportas el PDF.
- **Asistente móvil** (`/p/:id`): abres el proyecto desde el QR, eliges un color y vas marcando las regiones pintadas.
- **API FastAPI**: previsualiza la plantilla, genera el proyecto y sirve el PDF.

## Requisitos

- Python 3.12 o superior
- [uv](https://docs.astral.sh/uv/)
- Node.js
- [pnpm](https://pnpm.io/)
- `make` (opcional, para `make dev`)

## Instalación

```bash
cd backend
uv sync

cd ../frontend
pnpm install
```

## URL pública

El QR y el enlace del asistente usan una URL pública configurable. No se pide la IP al usuario y no se acepta `localhost`.

1. Copia `backend/.env.example` a `backend/.env` y `frontend/.env.example` a `frontend/.env`.
2. Pon la misma URL en `PUBLIC_APP_URL` y `VITE_PUBLIC_APP_URL`, por ejemplo `http://192.168.1.20:5173`.
3. Si el backend no encuentra esa variable, o apunta a `localhost`, `127.0.0.1` o `::1`, `/api/generate` responde con un error en español.

Esos archivos `.env` no se versionan. Los ejemplos quedan en `.env.example`.

## Arranque

Desde la raíz del repositorio:

```bash
make dev
```

Eso levanta la API en `http://127.0.0.1:8000` y Vite en `http://127.0.0.1:5173`. También puedes arrancar cada servicio por separado:

```bash
make backend
make frontend
```

O sin Make:

```bash
cd backend
uv run uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

```bash
cd frontend
pnpm dev
```

Luego abre `http://127.0.0.1:5173/`.

## Uso en el celular

Vite escucha en todas las interfaces y el proxy reenvía `/api` al backend. Para escanear el QR desde el teléfono:

1. Conecta el celular a la misma red local.
2. Configura `PUBLIC_APP_URL` y `VITE_PUBLIC_APP_URL` con la IP o el nombre público de la app, por ejemplo `http://192.168.1.20:5173`.
3. Genera la plantilla y escanea el QR. El enlace del asistente es de solo lectura.

CORS acepta `localhost`, `127.0.0.1`, orígenes `192.168.x.x:5173` y el origen de `PUBLIC_APP_URL`.

## Valores por defecto del Estudio

| Parámetro | Valor |
| --- | --- |
| Papel | A4 |
| Orientación | auto |
| Colores | 18 (rango 6–36) |
| Detalle | medio |
| Paleta | fiel |

La paleta final puede tener menos colores que el valor del control si el pipeline fusiona tonos parecidos.

## API

La API local vive en `http://127.0.0.1:8000`.

| Método | Ruta | Uso |
| --- | --- | --- |
| `GET` | `/api/health` | Comprueba que el servicio está vivo |
| `POST` | `/api/preview` | Previsualiza paleta, plantilla e imagen simulada |
| `POST` | `/api/generate` | Genera el proyecto, el PDF y el QR |
| `GET` | `/api/projects/{project_id}` | Devuelve el proyecto para el asistente |
| `GET` | `/api/projects/{project_id}/pdf` | Descarga el PDF imprimible |

`POST /api/preview` y `POST /api/generate` usan `multipart/form-data`. Campos habituales: `file`, `paper_format`, `orientation`, `num_colors`, `detail_level`, `palette_style`, `enhance_faces` y `crop`. Preview también acepta `crop_applied`. El enlace del asistente se construye solo con `PUBLIC_APP_URL`.

Los PNG de respuesta viajan en base64, sin el prefijo `data:`.

## Estructura

```text
backend/     API, pipeline de imagen, PDF y detección local de rostros
frontend/    Estudio y asistente (Vite + React + TypeScript)
scripts/     Arranque conjunto de backend y frontend
design-reference/  Referencias visuales del Estudio y el asistente
```

Los proyectos generados se guardan en `backend/data/projects/` y no se versionan.

## Notas

- El Estudio envía una copia JPEG ligera a `/api/preview` y el archivo original a `/api/generate`.
- Los tiempos, ppp y códigos HEX de la interfaz solo aparecen con «Mostrar datos técnicos» en Ajustes avanzados o con `?debug=1`. La guía impresa del PDF conserva el código de color.
- El panel de Vite DevTools está apagado por defecto. Se enciende con `VITE_DEVTOOLS=1`.
- El progreso del asistente queda en `localStorage` con la clave `pbn_progress_<project_id>`.
- La detección de rostros usa el modelo YuNet incluido en `backend/app/models/`.
