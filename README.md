# Administración René Boiero

Sistema de gestión interno: contactos, agenda, eventos, caja y equipo.

- `src/app.html`: la aplicación. `src/cliente.js`: ingreso y conexión con el servidor.
- `netlify/functions/api.mts`: servidor. Acá se deciden los permisos.
- `netlify/database/migrations`: estructura de la base. Una migración aplicada no se edita: se agrega otra.
- `npm test` levanta una copia local en http://localhost:8899 con base en memoria.

Variable en Netlify: `ADMIN_EMAILS`, emails con acceso de administración separados por coma. El resto se maneja desde Ajustes.

No subir datos reales de contactos ni sueldos a este repositorio.
