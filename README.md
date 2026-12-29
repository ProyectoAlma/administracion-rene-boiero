# Administración René Boiero

Sistema de gestión interno: contactos, agenda, eventos, caja y equipo.

- `src/app.html`: la aplicación. `src/cliente.js`: ingreso y conexión con el servidor.
- `netlify/functions/api.mts`: servidor. Acá se deciden los permisos.
- `netlify/database/migrations`: estructura de la base. Una migración aplicada no se edita: se agrega otra.
- `npm test` levanta una copia local en http://localhost:8899 con base en memoria.

Variable en Netlify: `ADMIN_EMAILS`, emails con acceso de administración separados por coma. El resto se maneja desde Ajustes.

En Netlify Identity, no activar la confirmación automática de emails: los permisos dependen de que cada email esté verificado.

No subir datos reales de contactos ni sueldos a este repositorio.

## Documentos del equipo

Los archivos (DNI, CV, constancias) van a Netlify Blobs, depósito `legajos`, y sólo se abren por `/api/archivo/:id` con sesión de administración. Máximo 4 MB. Las versiones de prueba usan `legajos-prueba`.

## Recibos

`/api/comprobante/:coleccion/:id` guarda una copia numerada en la tabla `comprobantes`. Un recibo emitido no cambia: si se corrige el movimiento, el siguiente lleva otro número. La imagen se dibuja en el navegador.
