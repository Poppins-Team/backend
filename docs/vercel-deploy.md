# Despliegue en Vercel (proyecto académico)

Guía para montar la API en Vercel. Es una decisión del proyecto académico: se aparta del diseño de una sola instancia
con un worker aparte, y por eso tiene los límites del final.

## Qué cambia respecto a correrlo en local

| En local | En Vercel |
|---|---|
| `src/server.ts` abre un puerto | `server.ts` (raíz) exporta la app |
| `npm run worker` siempre encendido | Supabase llama a `/internal/worker/tick` cada 30 segundos |
| Certificado en `certs/` | Certificado en la variable `DATABASE_CA` |
| La pasarela simulada recuerda en memoria | La guarda en la base (M-011) |

## Pasos, en orden

### 1. Supabase: la tabla de la pasarela simulada

En el SQL Editor, ejecutar `db/migrations/M-011_simulated_gateway_state.sql`. La reversa está en
`db/migrations/reverse/`.

### 2. Vercel: importar el repositorio

- El dueño de la organización de GitHub tiene que autorizar la app de Vercel para el repositorio.
- Framework: Express (se detecta solo). Comando de build y carpeta de salida: los que vienen por defecto.
- Rama de producción: la que tenga el código (`main` después de traerle `dev`, o `dev`).
- Región: la más cercana a la del proyecto de Supabase.

### 3. Vercel: variables de entorno

Las mismas del `.env` local (ver `.env.example`), **sin** `PORT` ni `DATABASE_CA_PATH`, y con estas:

| Variable | Valor |
|---|---|
| `NODE_ENV` | `development`. Con `production` las páginas del pago simulado responden 404 |
| `PUBLIC_API_URL` | `https://<tu-proyecto>.vercel.app`, sin barra final |
| `TRUST_PROXY` | `1` |
| `DATABASE_POOL_MAX` | `3` |
| `DATABASE_CA` | El contenido completo de `certs/prod-ca-2021.crt` |
| `PAYMENTS_SIMULATOR_STORE` | `database` |
| `WORKER_TICK_SECRET` | Uno nuevo: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"` |
| `CORS_ORIGINS` | Los orígenes de las páginas web que llamen a la API (las apps móviles no lo necesitan) |
| `AUTH_CONFIRM_EMAIL_ON_CREATE` | El mismo que en local |

Los secretos se pegan en el panel de Vercel: nunca van al repositorio.

Para copiar el certificado al portapapeles (PowerShell, desde la carpeta del backend):

```powershell
Get-Content certs/prod-ca-2021.crt -Raw | Set-Clipboard
```

Se pega tal cual, con sus líneas `BEGIN CERTIFICATE` y `END CERTIFICATE`. **Un cambio de variables solo vale desde el
siguiente despliegue**: después de guardarlas, hacer *Redeploy*.

Si en los registros aparece `No existe el certificado raíz de la base de datos (DATABASE_CA_PATH=…)`, ese despliegue
no tiene `DATABASE_CA`: falta la variable, está marcada para otro entorno (Production o Preview) o no se redesplegó.
`DATABASE_CA_PATH` se puede borrar de Vercel.

Después de desplegar, comprobar `GET https://<tu-proyecto>.vercel.app/api/v1/salud/listo`. La raíz (`/`) responde 404
`route_not_found`: es lo normal, todas las rutas cuelgan de `/api/v1`.

### 4. Servicios externos: quitar los bloqueos por IP

Vercel no tiene una IP fija. La llave de Google Geocoding no puede estar restringida por IP (sí por API), y en Brevo no
puede estar activo el bloqueo de IPs no autorizadas.

### 5. Supabase: encender el worker

Con la API ya desplegada, en el SQL Editor:

```sql
select vault.create_secret('https://<tu-proyecto>.vercel.app/internal/worker/tick', 'worker_tick_url');
select vault.create_secret('<el mismo valor de WORKER_TICK_SECRET>', 'worker_tick_secret');
```

Y luego ejecutar `db/cron/worker_tick.sql`. Para ver si responde:

```sql
select status_code, content, error_msg, created from net._http_response order by created desc limit 10;
```

Un 200 con `"ok": true` es lo esperado. 401: el secreto no coincide. 404: falta `WORKER_TICK_SECRET` en Vercel o la URL
está mal. Para apagarlo: `db/cron/worker_tick.reverse.sql`.

Si la protección de despliegues de Vercel está activa en la URL usada, la llamada recibe 401 de Vercel antes de llegar a
la API: usar el dominio de producción.

## Límites conocidos

- **Subidas:** Vercel rechaza peticiones de más de 4.5 MB. La API acepta 5 MB por archivo, así que las apps deben
  comprimir las imágenes y, si envían varias, sumar menos de 4.5 MB.
- **Avisos:** salen con hasta 30 segundos de retraso (en local, 1 segundo).
- **Límites de peticiones:** se cuentan por instancia, así que son menos estrictos.
- **Pago simulado:** sus páginas son públicas (como en desarrollo). Solo sirven para demostración.
