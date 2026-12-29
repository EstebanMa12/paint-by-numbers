## Learned User Preferences

- Toda la interfaz y las respuestas deben estar en español natural.
- Prefiere un diseño limpio y minimalista al estilo Linear / Framer Light, con el lienzo o la imagen como protagonista. Superficies `#FFFFFF` / `#F8FAFC` / `#F1F5F9`, acento único `#1D4ED8`, Inter en la UI y JetBrains Mono en HEX, porcentajes, mm y URLs. Las pantallas nuevas, incluida la pintura al 100 %, deben seguir ese tema.
- Antes de implementar, analiza bien, pide un plan detallado y espera aprobación. Respeta exactamente el contrato REST de `backend/app/schemas.py` y `backend/app/main.py`.
- Reutilizar el scaffold Vite existente; no recrearlo. Usar pnpm. Evitar Tailwind, librerías de zoom y stores globales salvo que se pidan.
- No modificar el backend salvo un bug que bloquee el frontend o un pedido explícito de mejorar plantillas o el pipeline. No hacer commit salvo que se pida.
- Verificar la UI en el navegador de punta a punta, en escritorio y en móvil.
- En el asistente, distinguir toque real de pan/zoom (umbral menor de 6 px), delegar eventos en el SVG y resaltar vivamente el color seleccionado. Las regiones ya pintadas conservan su color real; no se atenúan al seleccionar otro color. Al 100 % mostrar la pintura terminada acorde al tema.
- En el estudio, enviar una copia JPEG ligera a `/api/preview` y el archivo original a `/api/generate`. Rellenar PNG transparentes de blanco antes de convertir a JPEG. Avisar sobre resolución, rostros pequeños y mejoras posibles de la foto.

## Learned Workspace Facts

- MVP de Paint by Numbers: plantillas físicas imprimibles y asistente móvil interactivo por QR, sin login. Proyecto de muestra existente: `UcDCHfE0`.
- `backend/` es FastAPI con uv y Python >= 3.12; `frontend/` es Vite + React 19 + TypeScript. Las referencias visuales están en `design-reference/`.
- La API local corre en `127.0.0.1:8000`; Vite en el puerto 5173 con `server.host: true` y proxy `/api` hacia el backend.
- Rutas del frontend: `/` Estudio Generador y `/p/:id` Asistente Móvil. Con preview, el visor abre en Comparar.
- `POST /api/preview` y `POST /api/generate` usan multipart/form-data, con `enhance_faces` (default true) y `crop` opcional. Preview también acepta `crop_applied`. Ambos pueden devolver `analysis`. Los PNG viajan en base64 sin prefijo `data:`.
- Los paths SVG están en mm con origen arriba-izquierda; el frontend no invierte Y. Usar `fillRule="evenodd"` porque el backend usa `RETR_CCOMP`. Omitir paths vacíos.
- Defaults del estudio: A4, auto, 18 colores, medio, fiel. `num_colors` va de 6 a 36. La paleta puede tener menos colores que el slider.
- El progreso del asistente se guarda en `localStorage` con clave `pbn_progress_<project_id>` como `{ paintedRegionIds: number[] }`.
- CORS cubre `localhost`, `127.0.0.1` y `192.168.x.x:5173`. Para escanear el QR desde el celular, `assistant_base_url` debe ser la IP LAN.
- Arranque conjunto: `make dev` desde la raíz. Por separado: `make backend` y `make frontend`, o `uv run uvicorn app.main:app --host 127.0.0.1 --port 8000` y `pnpm dev`.
- La detección de rostros es local con YuNet en `backend/app/models/face_detection_yunet_2023mar.onnx`. El Estudio muestra sugerencias de recorte y resolución; esas comprobaciones usan las dimensiones del archivo original.
- El pipeline fusiona colores con CIEDE2000 < 8 y redistribuye los liberados, extrae contornos compartidos y guarda proyectos en `backend/data/projects`. Los proyectos anteriores hay que regenerarlos para aplicar mejoras.
