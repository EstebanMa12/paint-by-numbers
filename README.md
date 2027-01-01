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
4. En producción, define `APP_ENV=production` en el backend. Si la URL es una IP o `localhost`, el PDF omite el QR y la versión de producción del frontend oculta el enlace y el QR. El PDF solo imprime la URL cuando usa un dominio público.

Esos archivos `.env` no se versionan. Los ejemplos quedan en `.env.example`.

## Seguridad

La API acepta fotos JPEG o PNG de hasta 25 MB y 100 megapíxeles. `/api/preview`, `/api/generate` y `/api/orders` tienen límite de peticiones por cliente; si se supera, la respuesta lo indica con claridad.

Al generar un proyecto recibes un `owner_token`, distinto del enlace de pintura. Ese token hace falta para borrar; el enlace del QR solo sirve para ver y pintar. Guárdalo: no se vuelve a mostrar.

El cifrado en reposo, las copias de seguridad y el almacenamiento privado de fotos y pedidos quedan para el despliegue ([issue #20](https://github.com/EstebanMa12/paint-by-numbers/issues/20)). En producción siguen valiendo las reglas de [URL pública](#url-pública): `PUBLIC_APP_URL` con dominio propio y `APP_ENV=production`. Cómo reportar un fallo o un incidente con datos personales está en [SECURITY.md](SECURITY.md).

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

## Tema visual

Todos los colores, radios, sombras y tipografías de la interfaz están en `frontend/src/theme/tokens.css`. Los componentes solo usan esas variables.

| Token | Valor | Uso |
| --- | --- | --- |
| `--color-primary` | `#2355D6` | Acciones principales, enlaces y selección |
| `--color-primary-hover` | `#1A43B0` | Estado hover de la acción principal |
| `--color-primary-soft` | `#EEF4FF` | Fondo de elementos seleccionados |
| `--color-on-primary` | `#FFFFFF` | Texto sobre `--color-primary` o `--color-success` |
| `--color-accent` | `#F5A623` | Solo fondos y adornos |
| `--color-accent-soft` | `#FFF5DB` | Fondo de avisos destacados |
| `--color-accent-ink` | `#7A4B00` | Texto sobre `--color-accent-soft` |
| `--color-bg` | `#F8F9FB` | Fondo general |
| `--color-surface` | `#FFFFFF` | Paneles y tarjetas |
| `--color-surface-subtle` | `#F1F3F7` | Superficies secundarias y hover |
| `--color-border` / `--color-border-strong` | `#E2E6EE` / `#C9D0DC` | Bordes |
| `--color-text` / `--color-text-muted` | `#181C24` / `#555E6D` | Texto principal y secundario |
| `--color-success` | `#16803C` | Éxito y avance completado |
| `--color-warning` | `#B45309` | Advertencias |
| `--color-danger` | `#DC2626` | Errores |
| `--color-canvas*` | varios | Lienzo de la obra, líneas y números |
| `--radius` | `12px` | Radio base; `--radius-xs`, `--radius-sm` y `--radius-lg` se calculan a partir de él |
| `--shadow-sm`, `--shadow`, `--shadow-lg` | — | Sombras suaves |

`--color-accent` no alcanza contraste AA como texto, así que solo se usa de fondo o adorno. Los estados tienen variantes `-soft` para fondos. Las transparencias y sombras se derivan de los colores base con `color-mix()`.

### Tipografía

| Token | Fuente | Pesos | Uso |
| --- | --- | --- | --- |
| `--font-heading` | Plus Jakarta Sans | 500, 600, 700 y 800 | Títulos `h1`–`h6` (700 por defecto) |
| `--font-body` | DM Sans | 400 a 700 | Texto general, controles y números |

Las cifras usan la clase `.tabular`, que mantiene DM Sans con números de ancho fijo. Ambas fuentes se cargan desde `frontend/index.html`.

### Usar el tema en componentes

- En CSS: `color: var(--color-primary);`.
- En SVG: `style={{ fill: 'var(--color-primary)' }}`.
- En canvas 2D: `themeColor('canvas')`, de `frontend/src/theme/themeColor.ts`.
- Los colores de la paleta de cada obra llegan del backend.

`pnpm lint` rechaza colores literales (hex, `rgb()`, `hsl()`) en TS, TSX y en cualquier CSS distinto de `tokens.css`, y avisa si una variable CSS no está definida.

### Cambiar o crear un tema

1. Para cambiar el tema por defecto, edita los valores de `:root` en `frontend/src/theme/tokens.css`.
2. Actualiza los mismos colores en `backend/app/theme.py`, que usa el PDF y el QR. `uv run pytest` falla si ambos archivos no coinciden. Los proyectos ya generados conservan su PDF anterior.
3. Para un tema alternativo, agrega en `tokens.css` un bloque `[data-theme="nombre"]` con los tokens que cambian. Hay un ejemplo llamado `bosque`.
4. Actívalo en `frontend/index.html` con `<html lang="es" data-theme="nombre">` o en ejecución con `document.documentElement.dataset.theme = 'nombre'`.
5. Comprueba que el texto tenga contraste AA (4,5:1) sobre sus fondos.

## API

La API local vive en `http://127.0.0.1:8000`.

| Método | Ruta | Uso |
| --- | --- | --- |
| `GET` | `/api/health` | Comprueba que el servicio está vivo |
| `POST` | `/api/preview` | Previsualiza paleta, plantilla e imagen simulada |
| `POST` | `/api/generate` | Genera el proyecto, el PDF y el QR |
| `GET` | `/api/projects/{project_id}` | Devuelve el proyecto para el asistente |
| `GET` | `/api/projects/{project_id}/pdf` | Descarga el PDF imprimible |
| `DELETE` | `/api/projects/{project_id}` | Borra el proyecto y su PDF |
| `POST` | `/api/orders` | Guarda una solicitud de kit físico |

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
