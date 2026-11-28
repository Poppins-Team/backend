# Configuración de Supabase — pasos para Randy

Proyecto: **Database** (`yvqdjkerblvtsvdyghew`, ca-central-1). El backend nunca ejecuta DDL en Supabase: todo lo de
esta guía lo aplica Randy desde el panel o el SQL Editor (ORDEN-CC-BACKEND-1 §3.2).

**Estado al cierre de la orden (CP9.1, 2026-11-27):** las 5 migraciones y la semilla están aplicadas. "Solo canales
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
| — | `db/seeds/001_catalog.sql` | Las 3 categorías: Limpieza Profunda, Limpieza Express y Limpieza por Mudanza | ✅ aplicada |

M-002 no puede ir en la misma ejecución que un insert que use `superadmin`. Por eso cada archivo se corre por separado.

### Comprobación (solo lectura)

```sql
select
  (select count(*) from information_schema.tables where table_schema = 'interno')                     as tablas_interno,      -- 4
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

- ☐ **Contraseñas** (RS-02): Authentication > Policies, mínimo 8 caracteres con letras y números. El backend ya lo
  exige al crear cuentas; esto lo exige también cuando el usuario cambia la contraseña desde la app.
- ✅ **MFA TOTP** (RS-05): Authentication > Multi-Factor, TOTP habilitado. Las pruebas enrolan TOTP en cada corrida;
  confirmar que no se desactive.
- ☐ **Límites de Auth** (RS-12): Authentication > Rate Limits. Los límites propios de la API (registro, reservas,
  pagos) ya funcionan; estos protegen el inicio de sesión, que va directo a Supabase.
- ☐ **Google** (D-33): Authentication > Providers > Google, solo para hogares.
- ☐ **Protección de contraseñas filtradas:** solo existe en el plan Pro. Si el proyecto pasa a Pro, activarla y
  repetir `npm run verificar -- --completo` (PENDING §0d).
- ☐ **Correo** (D-32): SMTP de Brevo y `AUTH_CORREO_CONFIRMADO_AL_CREAR=false` en el `.env`.

**Storage y Realtime**

- ✅ **Buckets privados:** `documentos-verificacion`, `evidencias` y `perfiles` (5 MB, tipos MIME restringidos).
- ✅ **Realtime solo privado** (RS-19): Realtime > Settings > *Allow public access* desactivado. Lo comprueba
  PR-73-001 en cada corrida.

**Rendimiento (opcional)**

- ☐ **Pool de conexiones:** el backend abre hasta `DATABASE_POOL_MAX` = 10 conexiones por el pooler en modo sesión.
  Para subirlo, revisar antes en Database > Connection pooling el tamaño del pool del proyecto. Las pruebas abren 3
  conexiones más y el worker otras tantas. Ver PENDING §0e (P1).

## 3. Datos de prueba

Las pruebas de integración corren contra este proyecto (§8.1). Todo lo que crean lleva la marca de la corrida
(`prueba-<fecha>-<6 caracteres>`) y se borra al terminar. Si una corrida se corta a la mitad:

```
npm run limpiar-pruebas                  # lista las corridas pendientes
npm run limpiar-pruebas -- <ID_CORRIDA>  # borra solo lo que esa corrida registró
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
