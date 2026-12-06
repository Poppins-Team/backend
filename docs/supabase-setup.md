# Configuración de Supabase — pasos para Randy

Proyecto: **Database** (`yvqdjkerblvtsvdyghew`, ca-central-1). El backend nunca ejecuta DDL en Supabase: todo lo de
esta guía lo aplica Randy desde el panel o el SQL Editor (ORDEN-CC-BACKEND-1 §3.2).

**Estado al cierre de la orden (CP9.1, 2026-11-27):** las 5 migraciones y la semilla estaban aplicadas; la OC-1 agregó M-006 a M-010 (todas aplicadas). "Solo canales
privados" está activo. Lo que falta del panel está marcado con ☐ en la sección 2.

## 1. Migraciones y semilla

Aplicar **en este orden**, cada archivo completo en el SQL Editor (rol `postgres`). Todos son idempotentes: si uno
se corre dos veces, no pasa nada.

| Orden | Archivo | Qué hace | Estado |
|---|---|---|---|
| 1 | `db/migrations/M-001_internal_schema.sql` | Esquema `interno`: `outbox`, `consentimiento`, `intento_pago` e `idempotencia`, con RLS y acceso solo para `poppins_api` | ✅ aplicada |
| 2 | `db/migrations/M-002_superadmin_level.sql` | Agrega `superadmin` al enum `nivel_permiso_admin` | ✅ aplicada |
| 3 | `db/migrations/M-003_realtime_policies.sql` | Función `interno.puede_usar_canal_reserva` y políticas de `realtime.messages` para los canales `reserva:<id>` | ✅ aplicada |
| 4 | `db/migrations/M-004_reported_reviews_still_count.sql` | Una reseña `reportada` sigue contando en la reputación; solo deja de contar si un administrador la oculta (CP4.5) | ✅ aplicada |
| 5 | `db/migrations/M-005_realtime_publish_without_event.sql` | La política de publicar en el canal ya no exige `event = 'posicion'`: Realtime decide la escritura una vez por canal, sin el nombre del evento (CP7.3) | ✅ aplicada |
| 6 | `db/migrations/M-006_general_parameters.sql` | Tabla técnica `interno.parametro` con los 8 parámetros de negocio que edita el superadmin (OC-1, CO-5) | ✅ aplicada |
| 11 | `db/migrations/M-011_simulated_gateway_state.sql` | Tabla técnica `interno.pasarela_simulada`: el estado de la pasarela simulada compartido entre procesos (Vercel, `docs/vercel-deploy.md`) | ⬜ pendiente |
| 7 | `db/migrations/M-007_push_devices.sql` | Tabla técnica `interno.dispositivo`: un token de FCM por dispositivo y cuenta, para los avisos push (OC-1, CO-6) | ✅ aplicada |
| 8 | `db/migrations/M-008_address_coordinates.sql` | `latitud` y `longitud` en `direccion` y su copia congelada en `reserva` (OC-1, CO-8) | ✅ aplicada |
| 9 | `db/migrations/M-009_arrival_and_start_in_two_steps.sql` | `reserva.hora_llegada_real` y la validación de `en_ejecucion` (OC-1, CO-2) | ✅ aplicada |
| 10 | `db/migrations/M-010_audit_log_values.sql` | `valor_anterior` y `valor_nuevo` en la bitácora y `metodo_pago.marca` (OC-1, CO-5) | ✅ aplicada |
| — | `db/seeds/001_catalog.sql` | Las 3 categorías: Limpieza Profunda, Limpieza Express y Limpieza por Mudanza | ✅ aplicada |

M-002 no puede ir en la misma ejecución que un insert que use `superadmin`. Por eso cada archivo se corre por separado.

### Comprobación (solo lectura)

```sql
select
  (select count(*) from information_schema.tables where table_schema = 'interno')                     as tablas_interno,      -- 6
  (select count(*) from pg_enum where enumtypid = 'public.nivel_permiso_admin'::regtype
                                   and enumlabel = 'superadmin')                                       as nivel_superadmin,    -- 1
  (select count(*) from pg_policies where schemaname = 'realtime' and policyname like 'poppins_%')     as politicas_realtime,  -- 2
  (select count(*) from public.categoria_servicio)                                                     as categorias;          -- 3
```

### Primer superadmin

Después de aplicar M-001 y M-002, desde la carpeta del backend:

```
npm run create-superadmin
```

- Pide correo, nombres, apellidos, la versión de la política de privacidad aceptada y la contraseña. La contraseña
  debe tener al menos 12 caracteres, con letras y números; no se muestra al escribirla.
- Crea la credencial en Auth (`app_metadata = { rol: "administrador", id_perfil }`), el perfil `superadmin` y su
  consentimiento.
- Se niega si ya existe un superadmin. Si algo falla a mitad de camino, borra la credencial que alcanzó a crear.
- Después hay que iniciar sesión y enrolar el segundo factor TOTP: sin él no entra a `/admin/*` (D-34).

### Reversas (solo si hace falta deshacer)

Están en `db/migrations/reverse/` y se aplican al revés: **M-005, M-004, M-003, M-002 y M-001**.

- La reversa de M-001 borra los datos de `interno`. Antes, exportar `interno.consentimiento`: es la prueba legal de
  la aceptación (Ley 172-13).
- La reversa de M-002 recrea el enum sin `superadmin` y se niega mientras exista un administrador de ese nivel.
  PostgreSQL no permite quitar un valor de un enum de otra forma.
- La reversa de M-005 vuelve a exigir `event = 'posicion'`: con ella, el personal asignado no puede publicar su
  posición (por eso se escribió M-005).

## 2. Configuración del panel antes del piloto

Marcar cada uno al hacerlo. ✅ = comprobado por CC con las pruebas; ☐ = lo confirma Randy en el panel.

**Seguridad de la base**

- ✅ **SSL forzado:** Database > SSL Configuration > *Enforce SSL on incoming connections* (hecho en CP0).
- ☐ **Data API:** desactivarla (RS-24). Si se deja activa, comprobar en Settings > API > *Exposed schemas* que
  **no** aparece `interno`. `poppins_api` no tiene acceso a `realtime` ni a `auth` (revisado en CP7.3).

**Auth**

- ✅ **Contraseñas** (RS-02): Authentication > Sign In / Providers > Email: *Minimum password length* 8 y *Password requirements*
  "Letters and digits". El backend ya lo exige al crear cuentas; esto lo exige también al restablecerla. Lo comprueba
  PR-107-013 (`weak_password`).
- ✅ **MFA TOTP** (RS-05): Authentication > Multi-Factor, TOTP habilitado. Las pruebas enrolan TOTP en cada corrida;
  confirmar que no se desactive.
- ☐ **Límites de Auth** (RS-12): Authentication > Rate Limits. Los límites propios de la API (registro, reservas,
  pagos) ya funcionan; estos protegen el inicio de sesión, que va directo a Supabase.
- ☐ **Google** (D-33): Authentication > Providers > Google, solo para hogares.
- ☐ **Protección de contraseñas filtradas:** solo existe en el plan Pro. Si el proyecto pasa a Pro, activarla y
  repetir `npm run verify -- --full` (PENDING §0d).
- ✅ **SMTP de Brevo en Auth** (D-32): ver la sección 4.
- ☐ **`AUTH_CONFIRM_EMAIL_ON_CREATE=false`:** sigue en `true` hasta que existan la plantilla de confirmación en español y su
  pantalla con botón en el portal (sección 4.3). La recuperación de contraseña no depende de esta variable.

**Storage y Realtime**

- ✅ **Buckets privados:** `documentos-verificacion`, `evidencias` y `perfiles` (5 MB, tipos MIME restringidos).
- ✅ **Realtime solo privado** (RS-19): Realtime > Settings > *Allow public access* desactivado. Lo comprueba
  PR-73-001 en cada corrida.

**Rendimiento (opcional)**

- ☐ **Pool de conexiones:** el backend abre hasta `DATABASE_POOL_MAX` = 10 conexiones por el pooler en modo sesión.
  Para subirlo, revisar antes en Database > Connection pooling el tamaño del pool del proyecto. Las pruebas abren 3
  conexiones más y el worker otras tantas. Ver PENDING §0e (P1).

## 3. Correo, avisos push y mapas (OC-1)

Cada integración es opcional: sin sus variables la API arranca igual (push `sin_canal`, correo solo en el log, direcciones
sin coordenadas). Las variables de cada grupo van **todas o ninguna**; los valores solo van en el `.env`.

| Integración | Variables | Qué pasa sin ellas |
|---|---|---|
| Push (Firebase Cloud Messaging, API v1) | `FCM_PROJECT_ID`, `FCM_CLIENT_EMAIL`, `FCM_PRIVATE_KEY` (una línea, con los saltos escritos como `\n`) | Los avisos se guardan con `estado_envio = sin_canal` |
| Correo del backend (API transaccional de Brevo) | `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME`, `EMAIL_DAILY_CAP` (250); opcional `BREVO_REPLY_TO` (correo de soporte que recibe las respuestas; sin valor, los correos no llevan `replyTo`) | El correo queda en el log (solo el dominio del destinatario) |
| Mapas (Geocoding API de Google) | `GOOGLE_MAPS_SERVER_KEY` | Las direcciones quedan sin coordenadas y `GET /hogar/geocodificacion/inversa` responde todo nulo. **Omitido por ahora (PC-5)** |
| Pasarela real | `PAYMENTS_PROVIDER` y credenciales | **Omitida por ahora (PC-6):** el piloto sigue con la pasarela simulada |

### 3.1 Firebase

Proyecto "Poppins" en el plan gratuito, sin Google Analytics. App Android con `android.package` = `com.poppinsteam.poppins`.
La cuenta de servicio con la clave privada vive solo en el `.env`. La prueba con un teléfono real queda pendiente hasta que la
app incluya `google-services.json` (PR #32 de la app).

## 4. Brevo y los correos de Supabase Auth (OC-1, CO-7)

### 4.1 Dominio y remitente

El dominio `poppinsrd.com` está en Cloudflare (registrador y DNS). Brevo creó solos los registros de autenticación (código
de Brevo, dos CNAME de DKIM y DMARC); **no se borran** y los CNAME de DKIM se quedan en *DNS only*. Remitente:
`Poppins <no-reply@poppinsrd.com>`. No existe buzón en `no-reply@`. Renovación del dominio: fines de noviembre de 2027
(responsable: Randy). Dominio nuevo: las primeras semanas se envían pocos correos; si uno cae en spam, se marca "No es spam".

### 4.2 SMTP de Brevo en Supabase Auth

Authentication > Emails > SMTP Settings > *Enable custom SMTP*:

| Campo | Valor |
|---|---|
| Sender email | `no-reply@poppinsrd.com` |
| Sender name | `Poppins` |
| Host | `smtp-relay.brevo.com` |
| Port | `587` |
| Username | el *Login* que muestra Brevo en la pestaña SMTP |
| Password | la *SMTP key* (no es la API key; no va en el `.env` del backend) |

Límite de correos de Auth: 30 por hora (Authentication > Rate Limits; lo subió Supabase al activar el SMTP propio). **El cupo
diario del plan gratuito de Brevo (300) lo comparten el backend y Supabase Auth:** con `EMAIL_DAILY_CAP=250` quedan unos 50
para Auth. El tope del backend cuenta solo sus propios envíos, por día UTC y por instancia.

En Brevo, Security > Authorized IPs, el bloqueo de IPs desconocidas está **desactivado** para SMTP y API. Si aparece
`525 5.7.1 Unauthorized IP address`, alguien lo volvió a activar. ☐ Al desplegar con IP fija se puede reactivar **solo en API**
y autorizar esa IP; el de SMTP queda apagado porque Supabase no tiene IP fija.

### 4.3 Restablecimiento de contraseña

El enlace del correo lleva a una página del portal web (la construye Alan) que muestra un botón "Continuar": el token
(`{{ .TokenHash }}`) se canjea con `verifyOtp` **solo al pulsarlo**, porque los escáneres de enlaces (por ejemplo el de
Microsoft 365) abren los enlaces y gastarían el de un solo uso. Configuración aplicada el 29-nov-2026:

- Email: longitud mínima 8, letras y números, *Email OTP Expiration* 3600 s (la página dice "vence en 1 hora").
- Plantilla *Reset Password*, asunto `Restablece tu contraseña de Poppins`, con el botón apuntando a
  `{{ .SiteURL }}/cuenta/restablecer?token_hash={{ .TokenHash }}&type=recovery`.
- URL Configuration: *Site URL* `http://localhost:5173` mientras el portal se desarrolla; ☐ al publicarlo, cambiarla por la
  dirección real y agregarla (con `/**`) a *Redirect URLs*.
- Brevo reescribe los enlaces de los correos transaccionales con su rastreo (no se puede apagar en el plan gratuito): el botón
  apunta primero a un dominio de Brevo y redirige a la `Site URL`. El token no se gasta en la redirección. Si el panel de
  Brevo ofrece anonimizar el rastreo, activarlo.
- Las plantillas de confirmación de registro y de cambio de correo no se usan mientras `AUTH_CONFIRM_EMAIL_ON_CREATE` siga en
  `true`; al pasarlo a `false` hace falta su plantilla en español y una pantalla con botón (mismo patrón).

Pruebas `manual-asistida` pendientes: ☐ recuperación a una cuenta de Gmail y a una de Outlook o Hotmail (¿bandeja o spam?);
☐ con la página de Alan publicada, recuperación a un correo de INTEC (Microsoft 365): aunque Brevo marque *Clicked*, la página
debe mostrar "Continuar" y el cambio debe funcionar.

## 5. Datos de prueba

Las pruebas de integración corren contra este proyecto (§8.1). Todo lo que crean lleva la marca de la corrida
(`prueba-<fecha>-<6 caracteres>`) y se borra al terminar. Si una corrida se corta a la mitad:

```
npm run clean-tests                  # lista las corridas pendientes
npm run clean-tests -- <ID_CORRIDA>  # borra solo lo que esa corrida registró
```

Lo único que queda, por diseño (§8.1):

- las filas de `bitacora_auditoria` (solo inserción, RS-21) y los administradores de prueba que esas filas
  referencian, anonimizados;
- los consentimientos de prueba en `interno.consentimiento` (solo inserción, RN-14), con `version_politica`
  `prueba-<corrida>` e `id_auth` nulo.

Para sacarlos antes del piloto, con el rol `postgres` (Randy, fuera de la API):

```sql
-- Solo lectura: cuántos hay.
select (select count(*) from public.administrador where correo like 'eliminado+%@pruebas.poppins.invalid') as admins_prueba,
       (select count(*) from interno.consentimiento where version_politica like 'prueba-%')        as consentimientos_prueba;
```

## 6. Pendientes antes del piloto (PC-8 de la OC-1)

Lo que queda por hacer fuera del código. Ninguno bloquea la entrega de la OC-1.

**En el panel de Supabase y de los servicios (Randy)**

- ☐ **Data API:** desactivarla (sección 2). Comprobar que `interno` no aparece en *Exposed schemas*.
- ☐ **Límites de Auth:** revisar Authentication > Rate Limits (sección 2).
- ☐ **Inicio de sesión con Google:** pospuesto. Se activa en Authentication > Providers > Google cuando se retome.
- ☐ **Brevo, bloqueo por IP:** está desactivado para trabajar en local. Volver a activarlo con la IP del servidor al
  desplegar (sección 4).
- ☐ **`AUTH_CONFIRM_EMAIL_ON_CREATE=false`:** cuando existan la plantilla de confirmación y su página (sección 4.3).
- ☐ **Site URL de Supabase Auth:** hoy `http://localhost:5173`. Cambiarla a la URL del portal cuando se publique.
- ☐ **Variables en el servidor:** `FCM_*`, `BREVO_*` (incluida `BREVO_REPLY_TO`) y, si se retoma, `GOOGLE_MAPS_SERVER_KEY`.
- ☐ **Datos de prueba:** quitar los de la sección 5 antes del piloto.

**Pruebas con servicios reales (manual-asistidas)**

- ☐ Push con un teléfono Android real (falta el `google-services.json` de José).
- ☐ Correo real a Gmail y a Outlook (¿bandeja o spam?) y escáner de enlaces de INTEC con la página de Alan.
- ☐ Geocodificación con Google (omitida: no hay llave).

**Para las apps (José y Alan)**

- José: volver a registrar el token push después de `POST /yo/cerrar-sesiones`; mandar `marca` al agregar una tarjeta; usar el
  token nativo de FCM; `android.package` = `com.poppinsteam.poppins`.
- Alan: la página de recuperación y de confirmación (contrato en `docs/client-guide.md`).

**Omitido**

- **CO-9, pasarela real (PC-6):** el piloto sigue con la pasarela simulada. Se retoma cuando haya credenciales de prueba
  de Azul o CardNet.
- **CO-8 con Google (PC-5):** la geocodificación usa el adaptador falso hasta que haya llave.

## Notas de seguridad del panel (ORDEN-CC-BACKEND-2)

- **Leaked password protection** (Auth → Passwords): es un ajuste del panel de Supabase, no de la base. Actívelo ahí; el backend no lo cambia.
- **`pg_net`**: no se mueve de esquema; el aviso del asesor de seguridad es conocido y se acepta.
- **Base local de pruebas**: `npx supabase start -x studio,mailpit,imgproxy,edge-runtime,logflare,vector,postgres-meta,supavisor`, luego `npm run test:base-local` (aplica el esquema y las migraciones M-000b a M-020 en orden) y `npx vitest run` con `.env.test`. Al terminar, `npx supabase stop`.
- **Realtime local**: al arrancar la pila, Realtime resiembra `private_only = false` y guarda el valor en caché unos minutos aunque `npm run test:base-local` lo ponga en `true`; la prueba `PR-73-001` puede fallar justo después de arrancar. Espere unos minutos y vuelva a correrla.
