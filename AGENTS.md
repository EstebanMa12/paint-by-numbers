## Learned User Preferences

- Toda la interfaz y las respuestas deben estar en español natural.
- Prefiere un diseño limpio y minimalista al estilo Linear / Framer Light, con el lienzo o la imagen como protagonista. Superficies `#FFFFFF` / `#F8FAFC` / `#F1F5F9`, acento único `#1D4ED8`, Inter en la UI y JetBrains Mono en HEX, porcentajes, mm y URLs. Las pantallas nuevas, incluida la pintura al 100 %, deben seguir ese tema.
- Antes de implementar, analiza bien, pide un plan detallado y espera aprobación. Respeta exactamente el contrato REST de `backend/app/schemas.py` y `backend/app/main.py`.
- Reutilizar el scaffold Vite existente; no recrearlo. Usar pnpm. Evitar Tailwind, librerías de zoom y stores globales salvo que se pidan.
- No modificar el backend salvo un bug que bloquee el frontend o un pedido explícito de mejorar plantillas o el pipeline. No hacer commit salvo que se pida.
- Verificar la UI en el navegador de punta a punta, en escritorio y en móvil. Al cerrar cambios, correr tsc, `pnpm lint` y `uv run pytest`.
- En el asistente, distinguir toque real de pan/zoom (umbral menor de 6 px), delegar eventos en el SVG y resaltar vivamente el color seleccionado. Las regiones ya pintadas conservan su color real; no se atenúan al seleccionar otro color. Al 100 % mostrar la pintura terminada acorde al tema.
- En el estudio, enviar una copia JPEG ligera a `/api/preview` y el archivo original a `/api/generate`. Rellenar PNG transparentes de blanco antes de convertir a JPEG. Avisar sobre resolución, rostros pequeños y mejoras posibles de la foto.
- En la vista del cliente no mostrar tiempos en ms, ppp ni códigos HEX, salvo modo debug con «Mostrar datos técnicos» o `?debug=1`. La guía impresa del PDF conserva el código de color.
- El QR y el enlace del asistente usan una URL pública configurable: nunca localhost y sin pedir la IP al usuario. El enlace visible es de solo lectura.

## Learned Workspace Facts

- MVP de Paint by Numbers: plantilla digital PDF, kit físico en lienzo con pedido manual y asistente móvil por QR, sin login. El kit no incluye el asistente QR. Proyecto de muestra existente: `UcDCHfE0`.
- `backend/` es FastAPI con uv y Python >= 3.12; `frontend/` es Vite + React 19 + TypeScript. Las referencias visuales están en `design-reference/`.
- La API local corre en `127.0.0.1:8000`; Vite en el puerto 5173 con `server.host: true` y proxy `/api` hacia el backend. El panel de Vite DevTools está apagado salvo `VITE_DEVTOOLS=1`.
- Rutas del frontend: `/` Estudio Generador y `/p/:id` Asistente Móvil. Con preview, el visor abre en Comparar.
- `POST /api/preview` y `POST /api/generate` usan multipart/form-data, con `enhance_faces` (default true) y `crop` opcional. Preview también acepta `crop_applied`. Ambos pueden devolver `analysis`. `paper_format` acepta A4, Carta, A3, `40x50` y `60x75`. Los PNG viajan en base64 sin prefijo `data:`. `POST /api/orders` guarda pedidos de kit en `backend/data/orders`.
- Los paths SVG están en mm con origen arriba-izquierda; el frontend no invierte Y. Usar `fillRule="evenodd"` porque el backend usa `RETR_CCOMP`. Omitir paths vacíos.
- Defaults del estudio: digital, papel, A4, auto, 18 colores, medio, fiel. Lienzo y kit empiezan en `40x50` con 24 colores. `num_colors` va de 6 a 48. La paleta puede tener menos colores que el control. En lienzo el recorte es 4:5 o 5:4 y hay borde seguro de 20 mm.
- El progreso del asistente se guarda en `localStorage` con clave `pbn_progress_<project_id>` como `{ paintedRegionIds: number[] }`.
- CORS cubre `localhost`, `127.0.0.1`, `192.168.x.x:5173` y el origen de `PUBLIC_APP_URL`. El QR y el enlace usan `PUBLIC_APP_URL` y `VITE_PUBLIC_APP_URL`; `/api/generate` ya no toma `assistant_base_url` del formulario y rechaza localhost.
- Arranque conjunto: `make dev` desde la raíz. Por separado: `make backend` y `make frontend`, o `uv run uvicorn app.main:app --host 127.0.0.1 --port 8000` y `pnpm dev`.
- La detección de rostros es local con YuNet en `backend/app/models/face_detection_yunet_2023mar.onnx`. El Estudio muestra sugerencias de recorte y resolución; esas comprobaciones usan las dimensiones del archivo original.
- El pipeline fusiona colores con CIEDE2000 < 8 y redistribuye los liberados, extrae contornos compartidos y guarda proyectos en `backend/data/projects`. Los proyectos anteriores hay que regenerarlos para aplicar mejoras.
