# Backend de Poppins

API REST y worker de Poppins: Node.js 22, Express 5 y TypeScript sobre Supabase (PostgreSQL, Auth, Storage y
Realtime). Construido con ORDEN-CC-BACKEND-1 y corregido y completado con la orden de cambio OC-CC-BACKEND-1 (ITBIS
18 %, llegada e inicio en dos pasos, parámetros editables, push, correo y coordenadas). El despliegue (Vercel, proyecto
académico) está en `docs/vercel-deploy.md`.

| Documento | Para qué |
|---|---|
| `docs/client-guide.md` | Para quien construye las apps: autenticación, cabeceras, errores, paginación, pago y tiempo real |
| `docs/error-code-renames.md` | Códigos de error antes y después del cambio a inglés (2026-11-27) |
| `docs/openapi.yaml` | El contrato de cada ruta (lo genera `npm run openapi`) |
| `docs/architecture.md` y `docs/mandate.md` | Capas, módulos y quién escribe cada tabla |
| `docs/supabase-setup.md` | Lo que Randy deja configurado en Supabase antes del piloto |
| `docs/vercel-deploy.md` | Cómo montar la API en Vercel y disparar el worker desde Supabase |
| `docs/security/owasp-checklist.md` | OWASP Top 10 y API Top 10 con su evidencia |
| `docs/advancements/TESTS-PERFORMED.md` | Historial de pruebas, matriz requisito → pruebas y defectos |

## Requisitos

- Node.js 22 y npm 10 u 11.
- Acceso al proyecto de Supabase con las migraciones `db/migrations/M-001` a `M-010` (`M-011` solo con `PAYMENTS_SIMULATOR_STORE=database`) y la semilla aplicadas
  (`docs/supabase-setup.md`).
- El certificado raíz de Supabase (Dashboard > Database > SSL Configuration > Download certificate), guardado en
  `certs/prod-ca-2021.crt` (carpeta ignorada por git).
- Para `npm run verify`: el binario de gitleaks en el PATH o en `.tools/` (ignorada por git). No hace falta Docker.

## Configuración (`.env`)

Copiar `.env.example` a `.env` y llenarlo. `.env` nunca se sube al repo. La API no arranca si falta una variable o
tiene un valor inválido, y dice cuál sin mostrar su valor.

| Grupo | Variables |
|---|---|
| Entorno | `NODE_ENV`, `PORT`, `LOG_LEVEL` |
| Supabase | `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (solo la usa `src/infrastructure/`) |
| Base de datos | `DATABASE_URL` (rol `poppins_api` por el pooler en modo sesión), `DATABASE_CA_PATH` (o `DATABASE_CA`), `DATABASE_POOL_MAX`, `DATABASE_STATEMENT_TIMEOUT_MS` |
| JWT | `JWT_ISSUER`, `JWT_AUDIENCE`, `JWT_JWKS_URL` (o `JWT_SECRET` si el proyecto usa HS256) |
| Cifrado | `ENCRYPTION_KEY`: 32 bytes en base64 (`node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`) |
| HTTP | `CORS_ORIGINS`, `GLOBAL_RATE_LIMIT_PER_MINUTE`, `TRUST_PROXY` |
| Negocio (solo la **semilla** de `interno.parametro`: lo que manda es lo guardado y el superadmin lo cambia con `PATCH /admin/configuracion`) | `DEFAULT_COMMISSION`, `ITBIS_RATE` (18), `CONFIRMED_CANCELLATION_PENALTY`, `EN_ROUTE_CANCELLATION_PENALTY`, `PUNCTUALITY_TOLERANCE_MINUTES`, `SLA_HOURS_HIGH`, `SLA_HOURS_MEDIUM`, `SLA_HOURS_LOW` |
| Auth y pagos | `AUTH_CONFIRM_EMAIL_ON_CREATE`, `PAYMENTS_PROVIDER` (`simulator`), `GATEWAY_SIGNATURE_SECRET`, `PAYMENTS_SIMULATOR_STORE` |
| Despliegue | `PUBLIC_API_URL`, `WORKER_TICK_SECRET` (`docs/vercel-deploy.md`) |
| Push (FCM), opcional | `FCM_PROJECT_ID`, `FCM_CLIENT_EMAIL`, `FCM_PRIVATE_KEY` (una línea, saltos como `\n`). Van las tres o ninguna; sin ellas los avisos quedan `sin_canal` |
| Correo (Brevo), opcional | `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME` (van las tres o ninguna), `BREVO_REPLY_TO` (soporte, opcional) y `EMAIL_DAILY_CAP` (250). Sin ellas el correo queda en el log |
| Mapas (Google), opcional | `GOOGLE_MAPS_SERVER_KEY` (Geocoding API). Sin ella las direcciones quedan sin coordenadas y la geocodificación inversa responde todo nulo |

Cada variable está explicada en `.env.example`. Las integraciones externas (push, correo y mapas) son opcionales: sin sus
variables la API arranca igual con adaptadores simulados. La preparación de cada una (Firebase, Brevo, dominio y
Supabase Auth) está en `docs/supabase-setup.md`.

## Instalar y correr

```
npm ci                      # dependencias exactas del package-lock.json
npm run dev                 # API en modo desarrollo (recarga al guardar), en http://localhost:<PORT>
npm run worker              # worker: outbox, retenciones vencidas e idempotencia (otra terminal)

npm run build               # compila a dist/
npm start                   # API compilada
npm run start:worker        # worker compilado
```

- **API:** `GET /api/v1/salud` responde sin dependencias; `GET /api/v1/salud/listo` comprueba la base y Auth.
- **Worker:** cada segundo publica los eventos de la outbox (tiempo real, reembolsos y notificaciones); cada minuto
  cancela las reservas cuyo plazo de pago (25 min) venció; cada hora purga la idempotencia vencida. También envía el push y el correo de cada aviso (el correo nunca
  frena al evento: si falla queda `error` o `sin_canal` y no se repite). Se puede correr
  más de uno: nunca toman el mismo evento. **Ojo:** contra la base compartida procesa todos los eventos y reservas
  pendientes, no solo los propios.
- **Primer superadmin:** `npm run create-superadmin` (`docs/supabase-setup.md`).

## Scripts

| Script | Qué hace |
|---|---|
| `npm run dev` / `npm start` | API (desarrollo / compilada) |
| `npm run worker` / `npm run start:worker` | Worker (desarrollo / compilado) |
| `npm run build` | Compila con `tsconfig.build.json` a `dist/` |
| `npm run typecheck` | `tsc` sin emitir |
| `npm run lint` | ESLint |
| `npm test` | Toda la batería de vitest, sin la carga |
| `npm run test:unit` / `test:architecture` / `test:api` | Una parte de la batería, sin red |
| `npm run verify` | Tabla de métricas de la orden (ver abajo) |
| `npm run record-tests -- --cp CPx.y --title "…"` | Agrega la sección del checkpoint a `TESTS-PERFORMED.md` y regenera la matriz (`--load` incluye la carga) |
| `npm run test:base-local` | Prepara la base local de pruebas que levanta `npx supabase start` (esquema, migraciones, rol de la API, buckets, semilla) y muestra la huella de columnas |
| `npm run clean-tests [-- <ID_CORRIDA>]` | Lista o borra lo que dejó una corrida de pruebas cortada |
| `npm run create-superadmin` | Crea el primer superadmin (interactivo) |
| `npm run sectors-from-text -- --propose [--out <csv>]` | Propone el catálogo de sectores a partir del texto de zonas y direcciones (solo lectura); `-- --apply <csv> --confirm` aplica la lista aprobada (G2.3) |
| `npm run encrypt-bank-accounts` | Cifra los números de cuenta bancaria que sigan en claro (DEC-11; `-- --dry-run` solo cuenta) |
| `npm run openapi` | Regenera `docs/openapi.yaml` desde las rutas y los esquemas |
| `npm run depcruise` | Reglas de capas (A1–A6) con dependency-cruiser |

## Pruebas

Las pruebas de integración corren contra el **proyecto real de Supabase** (§8.1). Todo lo que crean lleva la marca
de la corrida (`prueba-<fecha>-<6 caracteres>`) y se borra por id al terminar.

```
npm test                                       # ~12 min: unitarias, API, seguridad, arquitectura, integración y concurrencia
npm run verify                              # rápido: sin red, con las métricas de capas y seguridad básicas
npm run verify -- --full                # todo, con cobertura, npm audit, gitleaks y la matriz (Q5)
npm run verify -- --full --load        # además la carga (40 usuarios, ~3 min más)
npm run clean-tests                        # si una corrida se cortó: lista las pendientes
```

- **Carpetas:** `tests/unit` (dobles en memoria, reloj falso), `tests/api` (la app HTTP con dobles),
  `tests/security` (baterías S1–S4 sobre todas las rutas), `tests/architecture` (capas y SQL), `tests/integration`
  (Supabase real), `tests/concurrency` y `tests/load` (solo con `POPPINS_LOAD=1`, lo pone `--load`).
- **Nombres:** `PR-<cp>-<nnn> · qué verifica [requisitos]`. Los corchetes alimentan la matriz de
  `TESTS-PERFORMED.md`.
- **Lo que queda en la base:** solo la bitácora, los administradores de prueba que la bitácora referencia
  (anonimizados) y los consentimientos de prueba (`docs/supabase-setup.md` §3).

## Estructura y mandato

```
src/
  domain/<módulo>/          entidades, reglas y puertos (interfaces de repositorio)
  application/<módulo>/     casos de uso; contract.ts expone lo que otros módulos pueden usar
  infrastructure/
    repositories/<módulo>/  el único lugar con SQL (*.pg.ts), cada uno con su mandato
    adapters/               Supabase Auth, Storage y Realtime, JWT, pasarela simulada, logger
    db/                     pool, unidad de trabajo, cifrado de campos
  interfaces/http/          rutas, controladores, esquemas zod, middlewares y OpenAPI
  composition/              arma el contenedor (la única capa que ve todo)
  config/                   carga y valida el .env
  shared/                   errores, dinero en centavos, paginación, logger
  server.ts, worker.ts      puntos de entrada
```

Módulos: identity, catalog, bookings, payments, tracking, reviews, support, company_operations, administration,
notifications, reports, audit y health. Cada repositorio declara su **mandato**: `LE` (lee y escribe las tablas de su
módulo), `I` (solo inserta, como la bitácora) o `L` (solo lee, puede leer de otros módulos). Las reglas A1–A6 lo
verifican en cada corrida (`docs/architecture.md`, `docs/mandate.md`).

## Cómo probar cada flujo a mano

Con la API (`npm run dev`) y, para los eventos, el worker (`npm run worker`). Las sesiones se obtienen con
`supabase-js` (`docs/client-guide.md`). Todas las rutas van bajo `/api/v1`.

1. **Registro:** `POST /registro/hogar` → iniciar sesión con Supabase → `GET /yo`. Empresa: `POST /registro/empresa`
   (multipart con `rnc`, `poliza` y `representante_legal`); queda `pendiente`.
2. **Certificación:** con un administrador de operaciones en `aal2`: `GET /admin/verificaciones?estado=pendiente` →
   `GET /admin/documentos/{tipo}/{id}/url` → `POST /admin/empresas/{id}/certificar`.
3. **Empresa:** `PATCH /empresa/perfil`, zonas, servicios y precios (`PUT /empresa/servicios/{idCategoria}`), cupos
   (`POST /empresa/cupos`) y equipo (`POST /empresa/personal`, multipart con sus documentos).
4. **Verificar al personal:** `GET /admin/verificaciones/personal/{id}` → `POST /admin/verificaciones/personal/{id}/aprobar`.
5. **Comparar y agendar (hogar):** `GET /hogar/empresas?categoria=…&id_direccion=…` → `GET /hogar/empresas/{id}` →
   `GET /hogar/empresas/{id}/cupos?categoria=…` → `POST /hogar/reservas` con `Idempotency-Key`.
6. **Pagar:** `POST /hogar/reservas/{id}/pago` con `Idempotency-Key` → abrir `urlPago`
   (`…/pasarela-simulada/pagar/{ref}?resultado=aprobado`) → `GET /hogar/reservas/{id}/pago`: la reserva queda
   `confirmada`.
7. **Asignar (empresa):** `GET /empresa/reservas/{id}` (trae el personal sugerido) →
   `POST /empresa/reservas/{id}/asignar`.
8. **En campo (personal):** `POST /personal/asignaciones/{id}/confirmar-recepcion` → `…/iniciar-trayecto` →
   `…/registrar-llegada` → `…/completar` (multipart, 1 a 5 fotos). La posición viaja por el canal
   `reserva:{id}` (`docs/client-guide.md`).
9. **Seguimiento y reseña (hogar):** `GET /hogar/reservas/{id}/seguimiento` → `POST /hogar/reservas/{id}/resena`.
10. **Cancelar:** `GET /hogar/reservas/{id}/cancelacion` → `POST /hogar/reservas/{id}/cancelar` (el worker procesa el
    reembolso).
11. **Soporte:** `POST /hogar/tickets` → soporte: `POST /admin/tickets/{id}/asignar`, `POST /admin/tickets/{id}/mensajes`
    (responder) y `POST /admin/tickets/{id}/resolver`.
12. **Notificaciones:** `GET /notificaciones` con la sesión de cualquier rol.
13. **Reportes y bitácora:** `GET /admin/reportes/{tipo}` (JSON o CSV) y `GET /admin/bitacora` (superadmin).

Las rutas exactas, sus cuerpos y sus respuestas están en `docs/openapi.yaml`.
