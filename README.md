# SISIN CRM

CRM interno de SISIN Seguridad para cargar a mano prospectos y clientes, seguir negocios y registrar los servicios contratados. Misma base que el VMS: Node.js + Express, MySQL, sesiones en MySQL, usuarios con `scrypt`, front en HTML/JS vanilla sin build.

## Qué incluye

- **Reportes (dashboard)**: indicadores (clientes, abono mensual, conversión, ticket promedio, monto ganado, tareas vencidas), negocios ganados vs perdidos por mes, altas por mes, embudo actual, abono por servicio, origen de las altas y cartera por responsable y **metas mensuales por vendedor** (avance del monto ganado en el mes). Período de 3, 6 o 12 meses, cada gráfico con su vista en tabla y exportación de empresas a CSV (Excel).

- **Empresas**: prospecto / cliente / inactivo, con CUIT, domicilio, origen y búsqueda por nombre, CUIT, ciudad o contacto.
- **Contactos** por empresa.
- **Pipeline**: Nuevo → Contactado → Relevamiento → Presupuesto → Ganado / Perdido. Al pasar un negocio a *Ganado* ofrece marcar la empresa como cliente.
- **Servicios contratados** (alarma, CCTV, VMS, etc.) con abono mensual; el resumen suma el abono activo.
- **Actividad y tareas**: llamadas, visitas, mails, tareas con vencimiento y notas. Las vencidas se marcan en el menú.
- **Usuarios**: roles `admin` y `vendedor`. Solo el admin gestiona usuarios y borra empresas.

## Logo

Copiá el logo de SISIN Seguridad como `public/logo.png` (PNG, idealmente con fondo transparente, ~400 px de ancho). Se muestra en el login, en el menú y como ícono de la pestaña, sobre un fondo claro para que se vea con cualquier color. Si el archivo no está, queda el texto "SISIN CRM".

## Correr en local

```
cp .env.example .env     # completar DB_*
npm install
npm start                # http://127.0.0.1:8282
```

La base (`sisin_crm`) y las tablas se crean solas al arrancar (el usuario de MySQL necesita permiso `CREATE`; si no, crear la base a mano con `CREATE DATABASE sisin_crm CHARACTER SET utf8mb4;`).
En el primer arranque se crea el usuario `admin` con una contraseña aleatoria impresa **una sola vez** en la consola.

## Publicar en Dokploy

1. Crear una aplicación **Docker Compose** apuntando a este repositorio.
2. Variables: `DB_HOST` (nombre DNS del MySQL en `dokploy-network`), `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `SESSION_SECRET` (largo y aleatorio) y `COOKIE_SECURE=true`.
3. Asignar el dominio (por ejemplo `crm.<dominio>`) al servicio `app`, puerto `8282`, con HTTPS (Let's Encrypt).
4. Ver la contraseña inicial del admin en los logs del primer arranque y cambiarla desde el botón *Cambiar contraseña*.

El CRM es de **uso interno**: no tiene registro público. Para limitar aún más el acceso conviene sumar una restricción por IP o VPN en el proxy.

## Seguridad

- Contraseñas con `scrypt` y comparación en tiempo constante.
- Freno de fuerza bruta en el login: 8 fallos por IP cada 15 minutos.
- La sesión se regenera al iniciar sesión; cookie `httpOnly`, `sameSite=lax` y `secure` con HTTPS.
- Las columnas editables se validan con lista blanca por recurso (`lib/store.js`); todas las consultas usan parámetros.
- `robots: noindex` en la página.

## Estructura

```
server.js        rutas Express, sesión, auth
lib/db.js        pool MySQL y migración de tablas
lib/store.js     recursos (empresas, contactos, negocios, servicios, actividades) y consultas
lib/users.js     usuarios y contraseñas
public/          index.html, style.css, app.js
```

## Notas de los reportes

- "Ganados" y "perdidos" se cuentan por el mes en que se cerró el negocio (`deals.closed_at`, que se fija al pasar a *Ganado* o *Perdido* y se borra si se reabre). Al actualizar, la migración agrega la columna sola y completa los negocios ya cerrados con su última modificación.
- Los gráficos son SVG propios, sin librerías externas.
- **Vendedor por negocio**: cada negocio tiene su vendedor (por defecto, quien lo carga; se puede cambiar o dejar sin asignar). El pipeline se filtra por vendedor, y las metas y la tabla "Por responsable" cuentan los negocios según su vendedor, no según quién cargó la empresa. En bases anteriores, la migración completa el vendedor con el responsable de la empresa.
- **Metas**: las carga solo el admin desde "Editar metas" (monto ganado por mes, en $). Una meta rige desde su mes hasta que se cargue otra; 0 = sin meta. El logro se atribuye al vendedor de cada negocio. Los demás usuarios ven el avance pero no pueden editarlo.

## Pendiente (a propósito)

- Importación masiva desde Excel/CSV (hoy la carga es manual).
- Integración con el VMS (eventos de alarma / cámara caída hacia el cliente correcto).
- Recordatorios por mail de tareas vencidas.
