# Guía para los clientes de la API Poppins

Guía para quienes construyen las apps (hogar, empresa, personal y administración). El contrato completo de cada ruta
está en `docs/openapi.yaml`. Esta guía explica lo que el OpenAPI no cuenta.

Índice: [autenticación](#autenticación) · [cabeceras](#cabeceras) · [errores](#formato-de-errores) ·
[paginación](#paginación) · [pago](#flujo-de-pago-con-la-pasarela-simulada) · [tiempo real](#tiempo-real) ·
[valores que cambiaron](#valores-de-estado-que-ve-el-cliente).

Todas las rutas van bajo `/api/v1` y responden JSON (salvo los reportes CSV de administración).

## Autenticación

Las apps inician sesión **directamente con Supabase Auth** (`supabase-js`); la API no tiene ruta de inicio de sesión.
Cada petición a la API lleva el token de acceso de esa sesión:

```ts
const { data } = await supabase.auth.signInWithPassword({ email, password });
const res = await fetch(`${API}/api/v1/yo`, { headers: { Authorization: `Bearer ${data.session.access_token}` } });
```

- **Quién es quién:** el rol (`hogar`, `responsable`, `personal`, `administrador`) y el perfil van en `app_metadata`
  del token, y los pone el backend al crear la cuenta. `GET /api/v1/yo` devuelve el perfil y el estado de la cuenta.
- **Registro:** los hogares se registran con `POST /api/v1/registro/hogar`; las empresas, con
  `POST /api/v1/registro/empresa` (multipart, con sus documentos). El personal y los responsables invitados los crea la
  empresa; los administradores, el superadmin. Después del registro, la app inicia sesión con Supabase.
- **Google (solo hogares):** tras iniciar sesión con Google, la cuenta no tiene rol. La app llama a
  `POST /api/v1/registro/hogar/completar` con nombres, apellidos y la versión de la política. Hasta entonces, toda
  otra ruta responde 403 `registration_incomplete`.
- **Administradores:** necesitan sesión `aal2` (segundo factor TOTP enrolado y verificado con
  `supabase.auth.mfa`). Con `aal1`, todo `/admin/*` responde 403 `aal2_required`.
- **Token vencido o revocado:** 401 con la cabecera `WWW-Authenticate: Bearer`. La app renueva la sesión con
  Supabase (`refreshSession`) y reintenta una vez; si vuelve a dar 401, cierra la sesión.
- **Cuenta suspendida:** 403 `account_suspended`. Las rutas sensibles (pagar, métodos de pago, credenciales y todo
  `/admin/*`) consultan además la sesión real en Auth: si se suspendió o se cambió la contraseña, 401
  `session_revoked`.
- **Empresa pendiente o suspendida (D-30):** su responsable solo lee su perfil y su verificación (pendiente) o solo
  lee (suspendida); lo demás responde 403 con el motivo.

## Cabeceras

| Cabecera | Cuándo | Qué hace |
|---|---|---|
| `Authorization: Bearer <token>` | En toda ruta salvo las públicas: `/catalogo/*`, `/registro/hogar`, `/registro/empresa`, `/salud*`, `/pagos/notificacion` y `/pasarela-simulada/*` | Identifica al usuario |
| `Idempotency-Key` | **Obligatoria** al agendar (`POST /hogar/reservas`) y al iniciar un pago (`POST /hogar/reservas/{id}/pago`) | 8 a 100 caracteres (letras, números, `-` o `_`). Un reenvío con la misma clave y el mismo cuerpo devuelve el mismo resultado con `Idempotent-Replayed: true`; con otro cuerpo, 409 `idempotency_mismatch`. Generar una clave nueva (UUID) por cada intento del usuario y reutilizarla solo para reintentar ese mismo intento |
| `X-Correlation-Id` | Opcional en la petición; siempre en la respuesta | 8 a 64 caracteres (letras, números, `.`, `_` o `-`). Si la app lo manda, la API lo usa; si no, genera uno. Es la `referencia` de los errores: pedirla al usuario al reportar un problema |
| `Content-Type: application/json` | En los cuerpos JSON | Las subidas de archivos van como `multipart/form-data` |

La API rechaza cualquier campo de ubicación (`lat`, `lng`, `ubicacion`, `posicion`) en el cuerpo o en la consulta
(400): la posición del personal solo viaja por el canal de tiempo real.

## Formato de errores

Todos los errores tienen la misma forma:

```json
{ "error": { "codigo": "slot_unavailable", "mensaje": "El cupo ya no está disponible", "referencia": "5f0c…" } }
```

- `codigo` es estable: la app decide con él. `mensaje` está en español y se puede mostrar.
- Desde el 2026-11-27 los valores de `codigo` están en inglés (antes `cupo_no_disponible`, ahora
  `slot_unavailable`). La tabla de equivalencias está en `docs/error-code-renames.md`.
- `referencia` es el `X-Correlation-Id` de la petición.
- Un 400 de validación puede traer `detalles` con el campo que falló.
- Un 500 nunca trae detalles internos.

| Estado | Significado habitual |
|---|---|
| 400 | Cuerpo o consulta inválidos (`validation_error`), campo no previsto, JSON mal formado (`invalid_json`) |
| 401 | Sin token, token inválido o vencido, sesión revocada |
| 403 | Rol o nivel no permitido (`forbidden`), `aal2_required`, `account_suspended`, `registration_incomplete`, empresa no certificada |
| 404 | No existe **o no es suyo** (RS-07: la API no distingue) |
| 409 | Conflicto de estado: transición no permitida, cupo lleno, idempotencia distinta, monto de cancelación que cambió |
| 413 | Cuerpo de más de 100 KB o archivo de más de 5 MB |
| 429 | Límite de uso (`rate_limit_exceeded`) o de intentos de pago (`booking_attempts_exceeded`, `account_attempts_exceeded`) |
| 503 | Un servicio externo no respondió (Auth, la pasarela, la base): reintentar más tarde |

## Paginación

Los listados aceptan `?pagina=1&limite=20` y responden:

```json
{ "elementos": [ … ], "pagina": 1, "limite": 20, "total": 57 }
```

`pagina` empieza en 1, `limite` vale 20 por defecto y como máximo 50: pedir más de 50 responde 400.

## Flujo de pago con la pasarela simulada

En esta orden la pasarela es un **simulador** dentro de la API (Azul o CardNet llegan en otra orden, con el mismo
flujo). La app nunca recibe ni envía números de tarjeta.

1. **Agendar:** `POST /api/v1/hogar/reservas` con `Idempotency-Key` → 201, reserva `agendada` con `venceEn`. El hogar
   tiene **25 minutos** para pagar; después la reserva se cancela sola y libera el cupo.
2. **Iniciar el pago:** `POST /api/v1/hogar/reservas/{id}/pago` con `Idempotency-Key` y uno de estos cuerpos:
   - `{ "metodoPagoTipo": "tarjeta_credito" }` (tarjeta nueva en la página de la pasarela), o
   - `{ "idMetodoPago": "<uuid>" }` (un método guardado del hogar).

   Responde 201 `{ referencia, urlPago, expira }`.
3. **Pagar:** la app abre `urlPago` (un navegador o un WebView). En el simulador es
   `GET /api/v1/pasarela-simulada/pagar/{referencia}?resultado=aprobado|rechazado`, que simula al usuario pagando.
4. **Confirmación:** la pasarela notifica a la API (`POST /api/v1/pagos/notificacion`, firmada con HMAC). La API
   verifica la firma, consulta el resultado a la pasarela y confirma la reserva. **La app no envía el resultado**:
   una confirmación que no viene firmada por la pasarela no vale.
5. **Estado:** la app consulta `GET /api/v1/hogar/reservas/{id}/pago` (`pago` e `intentos`) o escucha el evento
   `estado` del canal de la reserva. Con el pago aprobado, la reserva pasa a `confirmada`.

Reglas:

- **3 intentos por reserva.** El tercer rechazo cancela la reserva; un 4.º intento responde 429 `booking_attempts_exceeded`
  sin llegar a la pasarela. Además, 5 intentos por hora y cuenta (`account_attempts_exceeded`).
- **Pasarela caída:** 503 `gateway_unavailable`; la reserva sigue `agendada` y se puede reintentar.
- **Métodos guardados:** se dan de alta con un token de la pasarela (en el simulador,
  `GET /api/v1/pasarela-simulada/tokenizar`). La API guarda solo el token y los últimos 4 dígitos, cifrados.
- **Cancelar:** `GET /api/v1/hogar/reservas/{id}/cancelacion` muestra cuánto se retiene y cuánto se reembolsa;
  `POST …/cancelar` exige `montoRetenidoAceptadoCentavos` igual a esa vista previa (si cambió, 409 con la nueva).
- Todos los montos van en **centavos** (enteros).

## Valores de estado que ve el cliente

- **Verificación del personal** (desde 2026-11-27, migración de Randy): `GET /empresa/personal` y
  `GET /empresa/personal/{id}` devuelven `estadoVerificacion` = `pendiente`, `aprobada` o `rechazada` (antes
  `verificado` y `rechazado`). `GET /yo` del personal sigue con `pending`, `verified` o `rejected`.
- El resto de los valores de cada respuesta está en `docs/openapi.yaml`.

## Tiempo real

El seguimiento en vivo de una reserva va por **Supabase Realtime**, en un canal **privado** por reserva:
`reserva:<id_reserva>`. La API no recibe ni guarda la posición del personal (RN-13): la posición viaja de la app del
personal a los demás suscriptores, por el canal, y no se guarda en ningún lado.

### Quién puede entrar al canal

| Quién | Recibe | Publica |
|---|---|---|
| El hogar dueño de la reserva | Sí, con la reserva `confirmada`, `en_camino` o `en_ejecucion` | No |
| Los responsables activos de la empresa de la reserva | Igual que el hogar | No |
| El personal asignado | Igual que el hogar | Sí, solo con la reserva `en_camino` o `en_ejecucion` |
| Cualquier otra cuenta, o sin sesión | No | No |

Con la reserva `completada` o `cancelada`, nadie puede suscribirse de nuevo. Las cuentas suspendidas tampoco entran.
El proyecto solo admite canales privados: un canal sin `private: true` no se une.

### Cómo suscribirse

Con `supabase-js` y la sesión del usuario (la misma de la API):

```ts
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
await supabase.auth.setSession({ access_token, refresh_token }); // o el inicio de sesión normal
await supabase.realtime.setAuth(); // usa el token de la sesión

const canal = supabase
  .channel(`reserva:${idReserva}`, { config: { private: true } })
  .on('broadcast', { event: 'estado' }, ({ payload }) => recargarSeguimiento())
  .on('broadcast', { event: 'cierre' }, () => salirDelCanal())
  .on('broadcast', { event: 'posicion' }, ({ payload }) => moverMarcador(payload.lat, payload.lng))
  .subscribe((estado, error) => {
    if (estado === 'CHANNEL_ERROR') {
      // Sin permiso para esta reserva o la reserva ya está cerrada: usar solo GET …/seguimiento.
    }
  });
```

Al renovar el token de la sesión, vuelve a llamar a `supabase.realtime.setAuth()`: Realtime revisa los permisos con el
token vigente.

### Qué eventos llegan

| Evento | Quién lo manda | Carga | Qué hacer |
|---|---|---|---|
| `estado` | El backend (worker), al cambiar la reserva | `estado_reserva`, `evento_seguimiento`, `eta_minutos`, `fecha` | Volver a leer `GET …/seguimiento` (ver abajo) |
| `cierre` | El backend, al pasar a `completada` o `cancelada` | `estado_reserva` | Leer el seguimiento por última vez y salir del canal |
| `posicion` | La app del personal asignado | `lat`, `lng` (y lo que la app quiera, sin datos personales) | Mover el marcador en el mapa; no guardarla |

Ningún evento trae montos, documentos ni la dirección completa.

**Importante:** el canal no puede distinguir quién mandó un evento con un nombre dado (ver M-005). Por eso las apps:

- solo aceptan `posicion` como dato de otro cliente;
- ante `estado` o `cierre` no confían en la carga: vuelven a leer el seguimiento por la API.

### Cómo enviar la posición (app del personal)

Solo con la reserva `en_camino` o `en_ejecucion`, y solo el personal asignado:

```ts
const canal = supabase.channel(`reserva:${idReserva}`, { config: { private: true, broadcast: { ack: true } } });
canal.subscribe();
// Cada pocos segundos mientras dure el trayecto o el servicio:
const resultado = await canal.send({ type: 'broadcast', event: 'posicion', payload: { lat, lng } });
// resultado === 'ok' si el canal la aceptó.
```

Nunca mandes la posición a la API: cualquier ruta que reciba `lat`, `lng`, `ubicacion` o `posicion` responde 400.
Al completar el servicio, deja de enviar y sal del canal.

### Cómo recuperar el estado tras una desconexión

La fuente de verdad es PostgreSQL, no el canal. Al reconectar (o al abrir la pantalla):

1. `GET /api/v1/hogar/reservas/{id}/seguimiento` (el hogar) devuelve el estado, los hitos con su ETA y fecha, el
   personal asignado (nombre y foto) y el teléfono de la empresa. La empresa ve su reserva en
   `GET /api/v1/empresa/reservas/{id}` y el personal en `GET /api/v1/personal/asignaciones/{id}`.
2. Si la reserva sigue `confirmada`, `en_camino` o `en_ejecucion`, vuelve a suscribirte al canal.
3. Las posiciones que se enviaron mientras estabas desconectado no se recuperan (no se guardan): espera la siguiente.
