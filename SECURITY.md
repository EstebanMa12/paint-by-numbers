# Seguridad

Este documento explica cómo reportar un fallo y qué hacer si hay un incidente con datos personales.

## Cómo reportar una vulnerabilidad

No abras un issue público ni pegues el fallo en un chat abierto.

1. Si hay un canal configurado en la variable de entorno `SECURITY_CONTACT` (correo, URL u otro medio que publique quien opera el servicio), úsalo.
2. Si no hay un contacto configurado, abre un aviso de seguridad privado en GitHub: [EstebanMa12/paint-by-numbers](https://github.com/EstebanMa12/paint-by-numbers/security/advisories/new).

Incluye, en la medida de lo posible:

- qué viste y cómo reproducirlo;
- el impacto (quién podría verse afectado);
- la versión o el commit, si lo conoces.

No adjuntes fotos de personas, datos de contacto, direcciones, tokens de dueño ni enlaces de pintura. Describe el problema; si hace falta una prueba, usa datos ficticios.

Quien mantiene el repositorio revisará el aviso y responderá por el mismo canal privado.

## Alcance de este MVP

- No hay inicio de sesión ni cuentas de usuario.
- El enlace de pintura (`/p/:id`) es una URL secreta: quien la tiene puede ver el proyecto y pintar. No la publiques ni la reenvíes a quien no deba ver la obra.
- Borrar un proyecto exige el token de dueño (`owner_token`), distinto del enlace de pintura. Ese token se entrega solo al crear el proyecto y no viaja en el QR ni en el PDF.
- Los pedidos del kit físico guardan datos de contacto y la foto. El consentimiento de tratamiento es obligatorio.

El cifrado en reposo, las copias de seguridad y el almacenamiento privado de fotos y pedidos corresponden al despliegue ([issue #20](https://github.com/EstebanMa12/paint-by-numbers/issues/20)). La política de privacidad publicada corresponde al [issue #19](https://github.com/EstebanMa12/paint-by-numbers/issues/19).

## Incidente con datos personales (Ley 1581)

Si se filtran, se pierden o se accede sin autorización a fotos, contactos, direcciones u otros datos personales:

1. **Contén** el incidente: deja de compartir el enlace afectado, revoca o rota secretos si aplica, y limita el acceso a los archivos y registros involucrados.
2. **Evalúa** qué datos se vieron afectados, de cuántas personas y si hay fotos o datos de contacto.
3. **Avisa** a la persona responsable del tratamiento para que cumpla los deberes de la Ley 1581 de 2012 (incluido el aviso a la Superintendencia de Industria y Comercio y a las personas titulares, cuando corresponda).
4. **No vuelques** fotos, contactos, direcciones ni tokens en tickets, issues, chats o logs. En los registros deja solo identificadores técnicos y una descripción del hecho.

Si el incidente también es una vulnerabilidad del software, repórtalo por el canal privado de la sección anterior, sin incluir los datos personales en el aviso.
