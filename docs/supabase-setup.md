# Configuración de Supabase — pasos para Randy

Proyecto: **Database** (`yvqdjkerblvtsvdyghew`, ca-central-1). El backend nunca ejecuta DDL en Supabase: todo lo de
esta guía lo aplica Randy desde el panel o el SQL Editor (ORDEN-CC-BACKEND-1 §3.2).

## 1. Migraciones y semilla (cierre del Nivel 1)

Aplicar **en este orden**, cada archivo completo en el SQL Editor (rol `postgres`). Todos son idempotentes: si uno
se corre dos veces, no pasa nada.

| Orden | Archivo | Qué hace |
|---|---|---|
| 1 | `db/migrations/M-001_internal_schema.sql` | Esquema `interno`: `outbox`, `consentimiento`, `intento_pago` e `idempotencia`, con RLS y acceso solo para `poppins_api` |
| 2 | `db/migrations/M-002_superadmin_level.sql` | Agrega `superadmin` al enum `nivel_permiso_admin` |
| 3 | `db/migrations/M-003_realtime_policies.sql` | Función `interno.puede_usar_canal_reserva` y políticas de `realtime.messages` para los canales `reserva:<id>` |
| 4 | `db/seeds/001_catalog.sql` | Las 3 categorías: Limpieza Profunda, Limpieza Express y Limpieza por Mudanza |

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

Están en `db/migrations/reverse/` y se aplican al revés: **M-003, luego M-002, luego M-001**.

- La reversa de M-001 borra los datos de `interno`. Antes, exportar `interno.consentimiento`: es la prueba legal de
  la aceptación (Ley 172-13).
- La reversa de M-002 recrea el enum sin `superadmin` y se niega mientras exista un administrador de ese nivel.
  PostgreSQL no permite quitar un valor de un enum de otra forma.

## 2. Configuración del panel

Pendientes desde CP0, más lo que agregan las migraciones. Marcar cada uno al hacerlo.

- [ ] **Data API:** desactivarla (RS-24). Si se deja activa, comprobar en Settings > API > *Exposed schemas* que
  **no** aparece `interno`.
- [x] **SSL forzado:** Database > SSL Configuration > *Enforce SSL on incoming connections* (hecho en CP0).
- [ ] **Contraseñas** (RS-02): Authentication > Policies, mínimo 8 caracteres con letras y números.
- [ ] **MFA TOTP** (RS-05): Authentication > Multi-Factor, TOTP habilitado. Las pruebas de CP1.5 enrolaron TOTP sin
  problema, así que hoy está activo; confirmar que no se desactive.
- [ ] **Límites de Auth** (RS-12): Authentication > Rate Limits.
- [x] **Buckets privados:** `documentos-verificacion`, `evidencias` y `perfiles` (5 MB, tipos MIME restringidos).
- [ ] **Realtime solo privado** (RS-19, necesario para M-003): Realtime > Settings > desactivar *Allow public access*.
  Sin esto, un canal público no pasa por las políticas de RLS.
- [ ] **Google** (D-33): Authentication > Providers > Google, solo para hogares.
- [ ] **Antes del piloto** (D-32): SMTP de Brevo y `AUTH_CORREO_CONFIRMADO_AL_CREAR=false` en el `.env`.

## 3. Datos de prueba

Las pruebas de integración corren contra este proyecto (§8.1). Todo lo que crean lleva la marca de la corrida
(`prueba-<fecha>-<6 caracteres>`) y se borra al terminar. Si una corrida se corta a la mitad:

```
npm run limpiar-pruebas                  # lista las corridas pendientes
npm run limpiar-pruebas -- <ID_CORRIDA>  # borra solo lo que esa corrida registró
```

Lo único que puede quedar son filas de `bitacora_auditoria` (solo inserción, RS-21) y los administradores de prueba
que esas filas referencian, anonimizados.
