# Lista de comprobación OWASP — Backend Poppins

Caso CP-S1 de la SRS (CP8.1). Contrasta el backend con **OWASP Top 10:2025** y **OWASP API Security Top 10 (2023)**.
Cada categoría cita su evidencia: una prueba (`PR-…`, en `docs/advancements/TESTS-PERFORMED.md`), una métrica de la
orden (`S…`, `A…`, `Q…`) o un archivo.

- **Fecha:** 2026-11-26, rama `feature/level-8-quality`.
- **Alcance:** la API (`src/`) y el worker. No cubre las apps (por ejemplo RS-28 de la app móvil) ni los respaldos
  (RS-25), que están fuera de esta orden.
- **Estado:** ✔ cumple, con evidencia · ◐ cumple con una condición o un pendiente anotado · ✘ no cumple.

## Escaneos de CP8.1

| Escaneo | Métrica | Resultado | Cómo repetirlo |
|---|---|---|---|
| `npm audit` | S20 | 0 vulnerabilidades (ni críticas, ni altas, ni moderadas, ni bajas) | `npm audit` |
| gitleaks sobre el historial de todas las ramas | S17 | 0 hallazgos | `.tools/gitleaks.exe git . --redact --log-opts="--all"` (también lo corre `npm run verificar`) |
| Canarios en los logs | S16 | Un token, una contraseña, un documento y una tarjeta de prueba no aparecen en los logs | PR-12-010 |
| SQL concatenado (escáner de AST nuevo) | S6 | 0 hallazgos en `src/` | PR-81-001 y PR-81-002 (`tests/architecture/sql-interpolation.test.ts`) |
| Análisis dinámico (OWASP ZAP baseline) | — | **Pendiente:** ZAP no está instalado y el proyecto no usa Docker (decisión de Randy). No bloquea | Instalar ZAP y correr `zap-baseline` contra `http://localhost:<puerto>` con la API local |

## OWASP Top 10:2025

| # | Categoría | Estado | Controles | Evidencia |
|---|---|---|---|---|
| A01 | Broken Access Control | ✔ | Negación por defecto: toda ruta declara roles y niveles y el router las enumera (RS-06). Propiedad: un id ajeno responde 404, igual que uno inexistente (RS-07). aal2 en todo `/admin/*` (D-34). Puertas de estado de la empresa y del personal (D-30, D-31). Canal de tiempo real privado por reserva (RS-19). | S1–S4: PR-22-011 a 015 y PR-81-003 a 008, sobre **todas** las rutas de `/api/v1` con 4 roles, 4 niveles, sin token, sin rol, cuenta suspendida y admin baneado. S3: 20 pruebas, por ejemplo PR-33-008 y PR-34-028. S19: PR-73-001 a 006. |
| A02 | Security Misconfiguration | ✔ | helmet, sin `X-Powered-By`, CORS con lista blanca, cuerpo máximo de 100 KB (413). La configuración se valida al arrancar, sin mostrar valores. Errores 500 sin traza. RLS en `interno` y `poppins_api` sin privilegios de más. | S7: PR-12-001 a 004. PR-12-013 y PR-12-021. PR-12-008. PR-15-002 (privilegios de M-001). |
| A03 | Software Supply Chain Failures | ✔ | `package-lock.json` validado con npm 10 en CI. `npm audit` sin vulnerabilidades. Instalación reproducible con `npm ci`. | S20 (arriba). `.github/workflows/ci.yml`. |
| A04 | Cryptographic Failures | ✔ | AES-256-GCM con IV aleatorio para los 4 campos de RS-15 (D-11). TLS hacia la base con el certificado raíz de Supabase. `token_pasarela` y los datos Críticos nunca salen por la API. Ningún número de tarjeta ni CVV se guarda. | S10: PR-13-009, PR-13-023, PR-32-005, PR-51-016 y PR-81-011 (escaneo de toda la base). S14: PR-34-029. `src/infrastructure/db/pool.ts`. |
| A05 | Injection | ✔ | Solo consultas parametrizadas: todo lo interpolado en SQL es texto fijo del código (escáner S6). Orden y filtros por lista blanca (D-37). Las entradas se validan con zod en modo estricto. Comentarios y textos se devuelven como JSON, nunca como HTML. | S6: PR-31-009, PR-81-001 y 002. S5: PR-81-012 (campo extra → 400 en toda ruta JSON), PR-24-010, PR-33-008, PR-36-013 y PR-51-013. A5: PR-11-007 (sin SQL fuera de los repositorios). |
| A06 | Insecure Design | ✔ | Precio, prioridad y estados los calcula el servidor (RS-08). Máquina de estados de la reserva en la API y en la base (triggers). Retención de 25 minutos e idempotencia en reservas y pagos (RN-09). Mandato por repositorio (LE, I, L). | S9: 27 pruebas, por ejemplo PR-33-006 (último cupo con 8 hogares a la vez) y PR-51-021. A1–A6. PR-33-002. |
| A07 | Authentication Failures | ✔ | JWT de Supabase verificado con JWKS (firma, `exp`, `aud`, `iss`, algoritmo). El perfil debe cuadrar con la credencial. Las rutas sensibles y **todo `/admin/*`** consultan la sesión real en Auth (RS-04, DEF-81-01). Contraseña mínima RS-02 y límite de registro por IP. | S1: PR-14-002, PR-21-001 y PR-81-006. S18: PR-21-011, PR-23-012, PR-62-003, PR-81-004 y PR-81-005. S8: PR-24-012. ◐ La protección de contraseñas filtradas de Supabase necesita el plan Pro (PENDING §0d). |
| A08 | Software or Data Integrity Failures | ✔ | La notificación de la pasarela se verifica con HMAC y ventana de tiempo; una enviada por el cliente no confirma. Las subidas se validan por contenido (bytes mágicos), no por extensión, y se les quita el EXIF. Outbox transaccional. | S14: PR-14-006 a 008. S11: PR-14-025, PR-24-006 y PR-51-005. P4: PR-72-*. |
| A09 | Security Logging and Alerting Failures | ✔ | Bitácora de solo inserción para cada acción de administrador, también para la lectura de documentos. 401, 403 y 429 se registran como auditoría. Logs con redacción de campos sensibles y `X-Correlation-Id`. Un evento de outbox que agota sus 5 intentos deja una alerta en el log. | S15: 31 pruebas y PR-81-010 (`poppins_api` sin UPDATE, DELETE ni TRUNCATE en la bitácora). PR-12-009. S16: PR-12-010. PR-72-* (alerta de la outbox). |
| A10 | Mishandling of Exceptional Conditions | ✔ | Falla cerrada: si Auth o la pasarela no responden, se responde 503 y nada se confirma; la reserva sigue `agendada`. Formato de error uniforme en el 100 % de las respuestas. Un error no controlado responde 500 genérico. Errores de restricción de la base traducidos a 409. | PR-34-026. Q6: PR-12-004 a 009. PR-12-008. |

## OWASP API Security Top 10 (2023)

| # | Categoría | Estado | Controles | Evidencia |
|---|---|---|---|---|
| API1 | Broken Object Level Authorization | ✔ | Cada consulta filtra por el dueño del actor (hogar, empresa o personal). Un id ajeno responde 404. | S3: PR-22-014 y las 20 pruebas S3. S13: PR-44-010 (la empresa no ve la dirección antes de `confirmada`). |
| API2 | Broken Authentication | ✔ | Igual que A07. | PR-14-002, PR-21-001, PR-81-004 a 006. |
| API3 | Broken Object Property Level Authorization | ✔ | Esquemas zod estrictos: un campo extra (`estado`, `rol`, `precio_total`) responde 400. Las respuestas se arman con esquemas de salida: sin `documento_identidad`, `token_pasarela` ni id de administrador. `ultimos_digitos` solo para el hogar dueño. | S5: PR-81-012 (todas las rutas con cuerpo JSON), PR-24-010, PR-33-008 y PR-35-011. PR-35-036. PR-32-005. |
| API4 | Unrestricted Resource Consumption | ◐ | Límite global por IP y límites por ruta (registro, reservas, intentos de pago). Cuerpo de 100 KB y archivos de 5 MB. Paginación con un máximo de 50. `statement_timeout` en la base. **Condición:** los contadores viven en memoria; vale para una sola instancia (D-8). | S8: PR-12-009, PR-24-012, PR-34-027 y PR-81-009. S11 (413). P6: 8 pruebas. PR-13-022. |
| API5 | Broken Function Level Authorization | ✔ | Matriz rol × ruta y nivel × ruta enumerada desde el router. aal2 en todo `/admin/*`. | S2: PR-22-012 y PR-81-003, 004 y 007. S4: PR-22-013. PR-62-003 (tabla de verdad de suspensiones). |
| API6 | Unrestricted Access to Sensitive Business Flows | ✔ | Pagos: 3 intentos por reserva y 5 por hora y cuenta, rechazados antes de la pasarela. Reservas: 30 cada 10 minutos por IP. Retención de 25 minutos que libera el cupo. Registro: 10 cada 15 minutos por IP. | PR-34-027 y su unitaria (`intentos_cuenta`). PR-81-009. P5: PR-72-010. PR-24-012. |
| API7 | Server Side Request Forgery | ✔ | La API no pide URLs que mande el cliente. Las únicas salidas son a Supabase (URL de la configuración) y a la pasarela simulada en el mismo proceso. | `src/infrastructure/adapters/` (único `fetch`: `supabase-auth-probe.ts`, a la URL configurada). |
| API8 | Security Misconfiguration | ✔ | Igual que A02. "Solo canales privados" activo en Realtime. | S7. PR-73-001. `docs/supabase-setup.md`. |
| API9 | Improper Inventory Management | ✔ | Una sola versión (`/api/v1`). El 100 % de las rutas registradas está en `docs/openapi.yaml` y viceversa. Una ruta no registrada responde 404 uniforme. | Q4: 4 pruebas. |
| API10 | Unsafe Consumption of APIs | ✔ | Las respuestas de Auth, Storage y la pasarela se validan y se traducen a errores propios. Tiempo límite y falla cerrada (503). Las notificaciones de la pasarela solo valen con firma. | PR-14-006. PR-34-026. `src/infrastructure/adapters/supabase/auth-admin.supabase.ts` (`traducirErrorAuth`). |

## Defectos encontrados en esta revisión

| ID | Prueba que lo detectó | Causa | Corrección |
|---|---|---|---|
| DEF-81-01 | PR-81-005 | Un administrador no tiene estado de cuenta en la base: suspenderlo solo lo banea en Auth. Como casi todo `/admin/*` no consultaba la sesión, su token seguía sirviendo hasta vencer (hasta 1 hora). | `route()` marca como sensible toda ruta aal2: cada petición de administrador consulta la sesión en Auth (`src/interfaces/http/routes/route.ts`). |
| DEF-81-02 | PR-81-002 | `TicketsPg.loadDetail` interpolaba un parámetro `string` (`owner`) en el SQL. Hoy solo recibía texto fijo, pero el tipo no lo garantizaba. | Mapa fijo `OWNER_CONDITION` y parámetro tipado con sus llaves (`src/infrastructure/repositories/support/tickets.pg.ts`). |

## Pendientes y condiciones

- **OWASP ZAP baseline:** pendiente, ver la tabla de escaneos.
- **Protección de contraseñas filtradas (Supabase):** solo en el plan Pro (PENDING §0d).
- **Límites en memoria:** valen para una sola instancia (D-8). Con más de una instancia hace falta un almacén compartido.
- **Pasarela real (Azul o CardNet):** fuera de esta orden. Al integrarla hay que repetir S14 y API10 contra ella.
