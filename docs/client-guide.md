# Guía para los clientes de la API Poppins

Guía para quienes construyen las apps (hogar, empresa, personal y administración). El contrato completo de cada ruta
está en `docs/openapi.yaml`. Esta guía explica lo que el OpenAPI no cuenta.

Índice: [autenticación](#autenticación) · [cabeceras](#cabeceras) · [errores](#formato-de-errores) ·
[paginación](#paginación) · [pago](#flujo-de-pago-con-la-pasarela-simulada) · [tiempo real](#tiempo-real) ·
[valores que cambiaron](#valores-de-estado-que-ve-el-cliente) · [cambios de la OC-1](#cambios-de-la-oc-1) ·
[anexo D: repositorio de la app → ruta](#anexo-d-repositorios-de-la-app-y-su-ruta-en-la-api).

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
- **Restablecer la contraseña (CO-7.1):** va directo a Supabase Auth, sin pasar por la API. El correo (asunto "Restablece tu
  contraseña de Poppins") lleva a la página web del portal `<Site URL>/cuenta/restablecer?token_hash=…&type=recovery`, que
  sirve para todos los roles y se abre en el navegador (nunca en la app). Contrato de la página:
  1. Al abrirla **no** gasta el enlace: solo el botón "Continuar" llama a `supabase.auth.verifyOtp({ token_hash, type: 'recovery' })`
     (los escáneres de enlaces abren la página y no deben invalidarlo). Si falla, muestra "enlace vencido o usado" y deja pedir otro
     con `resetPasswordForEmail` (mensaje neutro: no revela si la cuenta existe).
  2. El rol sale de `session.user.app_metadata.rol` (`hogar`, `responsable`, `personal` o `administrador`); solo el backend lo escribe.
  3. Guarda con `supabase.auth.updateUser({ password })`. Política: al menos 8 caracteres con letras y números (RS-02).
  4. Después llama a `supabase.auth.signOut({ scope: 'global' })` (RS-03): todas las sesiones anteriores dejan de servir y la
     persona entra de nuevo con la contraseña nueva. Pantalla final: hogar y personal, "Abrir la app Poppins"; responsable,
     "Ir al portal" (`/empresa/login`); administrador, `/admin/login`.
  5. Errores de Supabase Auth que la página debe traducir: `weak_password`, `same_password`, `otp_expired` y
     `over_email_send_rate_limit`.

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
  `verificado` y `rechazado`). `GET /yo` del personal usa los mismos valores desde la OC-1 (antes `pending`, `verified`
  o `rejected`), y `empresa.estado` es `pendiente`, `certificada` o `suspendida` (antes `pending`, `certified` o
  `suspended`).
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

## Cambios de la OC-1

Cambios de la orden de cambio OC-CC-BACKEND-1 que afectan a las apps. Cada uno dice cómo era y cómo es ahora.

| Cambio | Antes | Ahora |
|---|---|---|
| ITBIS (CO-1) | 0 % | 18 % del subtotal (servicio más adicionales), redondeado hacia arriba. `desglose.itbisCentavos` y `totalCentavos` ya lo traen; las reservas creadas antes conservan su ITBIS |
| Comisión de Poppins (CO-1) | Sobre el total cobrado | Sobre el subtotal sin ITBIS. Neto de la empresa = total cobrado − comisión. Ejemplo: servicio 1.800 + adicionales 300 → ITBIS 378, total 2.478, comisión 15 % = 315, neto 2.163 |
| Llegada e inicio (CO-2) | `POST /personal/asignaciones/{id}/registrar-llegada` pasaba la reserva a `en_ejecucion` | `registrar-llegada` solo guarda `horaLlegada` y la reserva **sigue `en_camino`** (una segunda llamada es 409 `arrival_already_registered`). La ruta nueva `POST /personal/asignaciones/{id}/iniciar-limpieza` guarda `horaInicio` y pasa a `en_ejecucion` (409 `arrival_not_registered` sin llegada). Completar exige `en_ejecucion` |
| Campos de la asignación (CO-2) | `horaInicioReal` | `horaLlegada` y `horaInicio` (nulos hasta que ocurren), en el listado y en el detalle de `/personal/asignaciones`. La empresa los ve en `GET /empresa/reservas/{id}` |
| Qué botón mostrar (CO-2) | — | Reserva `en_camino` sin `horaLlegada`: "Llegué al domicilio". Con `horaLlegada` y sin `horaInicio`: "Iniciar la limpieza" |
| Canal en tiempo real (CO-2) | — | Al registrar la llegada llega un evento `estado` con el hito `llegada` mientras la reserva sigue `en_camino` |
| `GET /yo` (CO-2) | `estadoVerificacion`: `pending`, `verified`, `rejected`; `empresa.estado`: `pending`, `certified`, `suspended`; `estadoCuenta`: `active`, `suspended`, `invited` | `estadoVerificacion`: `pendiente`, `aprobada`, `rechazada`; `empresa.estado`: `pendiente`, `certificada`, `suspendida`; `estadoCuenta`: `activa` o `suspendida` (el responsable: `invitado`, `activo` o `suspendido`), igual que el resto de las respuestas |
| Disponibilidad del personal (CO-2) | Solo la empresa la cambiaba | `PATCH /personal/disponibilidad {estadoDisponibilidad}` (`disponible`, `no_disponible`, `vacaciones`). Con una reserva `en_camino` o `en_ejecucion` no se puede pasar a `no_disponible` ni a `vacaciones` (409 `staff_on_duty`) |
| Fotos de evidencia al completar (CO-2) | 1 a 5 | 1 a 4 (una quinta foto es 400) |
| Empresas destacadas (CO-3) | — | `GET /hogar/empresas/destacadas`: hasta 6 empresas certificadas con algún servicio, por calificación y total de reseñas, cada una con `precioDesdeCentavos` (el precio más bajo de sus servicios). Una empresa suspendida no aparece |
| Historial de pagos (CO-3) | — | `GET /hogar/pagos?pagina&limite`: pagos de las reservas del hogar con `codigoReserva`, `estado`, `montoCobradoCentavos`, `montoReembolsadoCentavos`, `metodoPago`, `marca`, `ultimosDigitos` (nulos si el método guardado ya no existe) y fechas. Nunca trae el token de la pasarela |
| Marca de la tarjeta (CO-3) | — | `POST /hogar/metodos-pago` acepta `marca` (`visa`, `mastercard`, `american_express` u `otra`; solo para tarjetas, con transferencia es 400 `invalid_brand`) y los métodos la devuelven; los métodos anteriores quedan con `marca` nula |
| Reservas en el backoffice (CO-4) | El administrador solo podía cancelar | `GET /admin/reservas?estado&idEmpresa&desde&hasta&codigo&pagina&limite` (todos los niveles) y `GET /admin/reservas/{id}` con precios, pago e intentos (sin tokens), personal, hitos, incidencias y tickets. La calle y la ciudad solo para superadmin, operaciones y soporte; cada detalle consultado queda en la bitácora |
| Parámetros generales (CO-5) | Solo se cambiaban en el `.env` | `GET /admin/configuracion` (todos los niveles) y `PATCH /admin/configuracion` (solo superadmin, sesión sensible): `comisionPorDefecto`, `itbis`, `penalidadConfirmada`, `penalidadEnCamino` (0 a 100), `toleranciaPuntualidadMinutos` (0 a 1440) y `slaHoras` (`alta`, `media`, `baja`; `null` quita el SLA). Un cambio aplica solo a operaciones nuevas: lo ya congelado en reservas y pagos no cambia. Cada cambio queda en la bitácora |
| Bitácora (CO-5) | `GET /admin/bitacora` sin valores | Cada elemento trae `valorAnterior` y `valorNuevo` (nulos si la acción no cambia un valor) |
| Dispositivos para push (CO-6) | — | `POST /dispositivos {token, plataforma}` (`android` o `ios`; el piloto es solo Android) con el token **nativo de FCM** (`getDevicePushTokenAsync`), cualquier rol con sesión: 204, idempotente; un token que estaba en otra cuenta pasa a la actual; máximo 10 por cuenta (se conservan los más recientes). `DELETE /dispositivos/{token}` (codificado en la URL): 204, borra solo uno propio. La app lo llama al iniciar sesión y cuando FCM le cambia el token, y borra el token al cerrar sesión |
| Cerrar sesiones (CO-6) | `POST /yo/cerrar-sesiones` solo cerraba sesiones | También borra **todos** los dispositivos push de la cuenta, con `alcance` `global` u `otras`: la app vuelve a llamar `POST /dispositivos` con su token después |
| Contenido del aviso push (CO-6) | — | Título y texto cortos con el código de la reserva o del ticket, más `data`: `tipo`, `idNotificacion` e `idReserva` (solo en eventos de una reserva). Nunca montos ni dirección. El hogar que silenció un tipo no recibe su aviso. `estadoEnvio` en `GET /notificaciones`: `enviado`, `silenciado`, `sin_canal` (sin dispositivos o sin FCM) o `error` |
| Correos (CO-7) | Solo los de Supabase Auth | El backend manda por Brevo: reserva confirmada, reserva cancelada (con el reembolso), ticket respondido, empresa certificada o rechazada y verificación del personal aprobada o rechazada. Texto en español, solo con el código, sin dirección ni datos de tarjeta. El hogar que silenció un tipo de aviso tampoco recibe su correo |
| Coordenadas de la dirección (CO-8) | `direccion` sin coordenadas | `POST /hogar/direcciones` y `PATCH /hogar/direcciones/{id}` aceptan `latitud` (17.3 a 20.0) y `longitud` (-72.1 a -68.2), siempre juntas; `null` en ambas las borra. Sin pin, el servidor geocodifica con Google (**hoy no hay llave: queda sin coordenadas**); al cambiar calle, sector o ciudad sin pin nuevo se geocodifica de nuevo o se borran. Las respuestas traen `latitud` y `longitud` (nulas si no hay). `lat`, `lng`, `ubicacion` y `posicion` siguen dando 400 |
| Geocodificación inversa (CO-8) | — | `GET /hogar/geocodificacion/inversa?latitud&longitud` devuelve `{calle, sector, ciudad}` sugeridos para el pin (**hoy todo `null`: sin llave de Google, el hogar escribe la dirección**). 400 fuera de República Dominicana; 429 `geocoding_rate_limit` a la consulta 21 en una hora por cuenta |
| Coordenadas en la reserva (CO-8) | — | Se congelan al agendar. `direccion.latitud` y `longitud` salen en el detalle de la reserva del hogar, en `GET /empresa/reservas/{id}` y `GET /personal/asignaciones/{id}` solo con la dirección completa (desde `confirmada`; una cancelada las oculta) y en `GET /admin/reservas/{id}` solo para los niveles que ven la calle |
| ETA (CO-8) | `etaMinutos` de 0 a 600 | `iniciar-trayecto` exige `etaMinutos` entero de 1 a 240; lo calcula la app del personal |
| Correo de respuesta (CO-7) | — | Los correos del backend llevan la dirección de soporte como `replyTo`: si el usuario responde, le llega a soporte. Las apps no hacen nada |

## Cambios de BE00 (actualización del backend para el portal web)

Todo lo nuevo es **aditivo**: campos que se agregan a respuestas que ya existían, parámetros opcionales y una operación nueva. Sin los parámetros nuevos las respuestas son las de antes (más los campos nuevos), así que la app móvil no se ve afectada. Los tipos exactos están en `docs/openapi.yaml`.

| Req. | Endpoint | Lo nuevo |
|---|---|---|
| BE-001 | `GET /yo` | `fechaCreacion` (fecha y hora de alta de la cuenta) para los cuatro roles |
| BE-002 | `GET /admin/empresas` | `elementos[].totalPersonal`: personal de la empresa sin contar las cuentas anonimizadas |
| BE-018 | `GET /admin/empresas` | `elementos[].tasaComision`: porcentaje propio de la empresa (`number` o `null`; `null` = comisión general). Mismo valor que en el detalle |
| BE-003 | `GET /admin/verificaciones` | `elementos[].documentos[]` con el `tipo` de cada documento del envío. Nunca trae rutas, URL ni nombres de archivo |
| BE-004 | `GET /admin/tickets` (y el detalle) | `empresa {idEmpresa, nombreComercial}` o `null`: la del responsable, o la de la reserva del ticket de un hogar; `null` si no hay |
| BE-005 | `GET /empresa/servicios` | `precioReferencialCentavos` y `duracionReferencialMinutos` de la categoría, o `null` |
| BE-006 | `GET /empresa/reservas/{id}` | `fechaCreacion`, `fechaEnCamino` y `horaFin` (los dos últimos `null` hasta que ocurren) |
| BE-007 | `GET /empresa/reservas` | `sinPersonal=true` o `false`. Combinado con `idPersonal` es 400 |
| BE-008 | `GET /empresa/reservas` y `GET /empresa/reservas/{id}` | `estado=agendada` es válido y, sin filtro de estado, la lista incluye las agendadas (decisión de Randy, 15-dic-2026). Son solo de consulta: el detalle trae únicamente el sector (sin calle, ciudad ni coordenadas), `notas: null`, `pago: null` y `personalSugerido: []`; la búsqueda `q` las encuentra por código, no por nombre del hogar. Asignar, reasignar y cancelar una agendada responden 409 (`booking_not_assignable`, `reassignment_not_allowed`, `cancellation_not_allowed`). Una agendada cuya retención vence o cuyo pago se rechaza se cancela y deja de verse. Para "Sin asignar" que sí se pueda asignar, combine `sinPersonal=true` con `estado=confirmada` (una agendada tampoco tiene personal) |
| BE-009 | `GET /empresa/pagos` | `q` (código de la reserva, 2 caracteres o más; con 1 es 400), `desde` y `hasta`; `total` es el filtrado |
| BE-010 | `GET /empresa/tickets` | `estado` y `q` (código del ticket o nombre legible del tipo); `total` es el filtrado |
| BE-011 | `GET /notificaciones` | `leida=true` o `false`; `total` es el filtrado y `sinLeer` sigue contando todas las no leídas |
| BE-012 | `GET /empresa/resenas` | `calificacion` (1 a 5, se puede repetir), `orden` y `direccion`; `resumen {promedio, total, porEstrellas}` sobre las reseñas no ocultas, sin importar el filtro de la página |
| BE-013 | `GET /admin/resenas` | `resumen {promedio, total}` sobre el mismo filtro (`promedio` es `null` si no hay reseñas) |
| BE-014 | `GET /empresa/pagos` | `resumen.netoPorLiquidarCentavos`: lo que sumaría una liquidación de esa empresa hecha en ese momento (0 si no hay pendientes; puede ser negativo si solo hay cargos) |
| BE-015 | `GET /admin/pagos` | `resumen {brutoCentavos, comisionCentavos, netoCentavos, reembolsadoCentavos, cantidad}` sobre todo el filtro, no solo la página; coincide con el reporte de ingresos del mismo rango |
| BE-016 | `GET /admin/bitacora` | `elementos[].etiqueta`: nombre legible del registro (empresa, reserva, ticket, cuenta, sector, categoría) o `null`. Un registro anonimizado o que ya no existe no muestra datos personales |
| BE-017 | `POST /admin/reembolsos/{id}/reintentar` | Cuerpo `{motivo}` (5 a 500 caracteres); superadmin y finanzas con aal2. `{id}` es el `idEvento` de `GET /admin/reembolsos/pendientes`. Reencola un reembolso agotado (`estadoEvento: error`) y responde **202 `{estado: "en_cola"}`**. 404 `refund_not_found` si no existe o no es un reembolso; 409 `refund_not_exhausted` si ya está en cola o se procesó (repetir la llamada no duplica el reembolso). Queda en la bitácora como `reintentar_reembolso` con el motivo |

## Anexo D: repositorios de la app y su ruta en la API

Cada repositorio de la app de hogar y de personal y la ruta que lo atiende. Todas van bajo `/api/v1`. El detalle de cada
ruta (cuerpo, respuestas y errores) está en `docs/openapi.yaml`.

| Repositorio de la app | Ruta en la API |
|---|---|
| AuthRepository | Supabase Auth (inicio de sesión, recuperación de contraseña, cierre de sesión) y `POST /registro/hogar`, `POST /registro/hogar/completar` |
| CategoriaRepository | `GET /catalogo/categorias`, `GET /catalogo/servicios-adicionales` |
| DireccionRepository | `GET` y `POST /hogar/direcciones`; `GET`, `PATCH` y `DELETE /hogar/direcciones/{id}` (la dirección principal se marca con `PATCH`). Con `latitud` y `longitud` opcionales |
| SolicitudRepository | Sin ruta propia: la solicitud vive en la app y viaja como filtros de `GET /hogar/empresas` y en el cuerpo de `POST /hogar/reservas` |
| OfertaRepository | `GET /hogar/empresas` |
| EmpresaRepository | `GET /hogar/empresas/{id}`, `GET /hogar/empresas/destacadas` |
| DisponibilidadRepository | `GET /hogar/empresas/{id}/cupos` |
| ReservaRepository | `GET` y `POST /hogar/reservas`, `GET /hogar/reservas/{id}`, `GET /hogar/reservas/{id}/cancelacion`, `POST /hogar/reservas/{id}/cancelar` |
| PagoRepository | `GET` y `POST /hogar/metodos-pago`, `GET`, `PATCH` y `DELETE /hogar/metodos-pago/{id}`; `POST` y `GET /hogar/reservas/{id}/pago`; `GET /hogar/pagos` |
| ResenaRepository | `POST /hogar/reservas/{id}/resena`, `GET /hogar/resenas` |
| SoporteRepository | `GET` y `POST /hogar/tickets`, `GET /hogar/tickets/{id}`, `POST /hogar/tickets/{id}/mensajes` |
| NotificacionRepository | `GET /notificaciones`, `PATCH /notificaciones/{id}/leida`, `POST /notificaciones/leer-todas`; `GET` y `PUT /hogar/preferencias-notificacion` |
| CuentaRepository | `GET` y `PATCH /yo`, `PATCH /yo/credenciales`, `POST /yo/consentimiento`, `POST /yo/solicitud-supresion`, `POST /yo/cerrar-sesiones`; teléfonos en `GET` y `POST /hogar/telefonos` y `GET`, `PATCH` y `DELETE /hogar/telefonos/{id}` |
| DispositivoRepository | `POST /dispositivos`, `DELETE /dispositivos/{token}` |
| AsignacionRepository | `GET /personal/asignaciones`, `GET /personal/asignaciones/{id}`; acciones en campo `POST /personal/asignaciones/{id}/confirmar-recepcion`, `POST /personal/asignaciones/{id}/iniciar-trayecto`, `POST /personal/asignaciones/{id}/registrar-llegada`, `POST /personal/asignaciones/{id}/iniciar-limpieza` y `POST /personal/asignaciones/{id}/completar`; incidencias con `POST /personal/asignaciones/{id}/incidencias` y `GET /personal/incidencias`; `PATCH /personal/disponibilidad` |
| UbicacionRepository / SeguimientoRepository | Canal privado `reserva:<id>` de Supabase Realtime (ver [tiempo real](#tiempo-real)) y `GET /hogar/reservas/{id}/seguimiento` |
| GeocodificacionRepository | `GET /hogar/geocodificacion/inversa` |

Los repositorios de la empresa y de administración usan las rutas `/empresa/...` y `/admin/...`; están todas en el OpenAPI.

## Cuentas de demostración

Cuando Randy carga los datos de demostración en el entorno de desarrollo, hay un conjunto grande de datos de prueba: **160 cuentas**
de los 4 roles y 246 reservas en todas las etapas. La lista de credenciales (correo, rol y contraseña de cada una) te la da
Randy por un canal seguro: no está en el repositorio. Los correos son `nombre.apellido<número>@demo.poppins.invalid`
(administradores, sin número). No existen: a esas cuentas no les llega ningún correo.

| Rol | Cuántas | Cuentas útiles para probar |
|---|---|---|
| Hogar | 80 | `nathalie.nunez1@…` (con historial), `manuel.guzman20@…` (cuenta **suspendida**), `wilkin.garcia59@…` (Santo Domingo Este), `jose.almonte69@…` (Santiago). Cada hogar tiene una o dos direcciones; la mitad tiene tarjeta guardada |
| Responsable de empresa | 20 | `francisco.montero101@…` (Brillo Total, certificada), `yaritza.valdez106@…` (de una certificada, **invitado**), `carolina.cruz113@…` (Pulcra, en Santiago), `daniela.brito117@…` (empresa **suspendida**), `isabel.paulino118@…` (empresa **pendiente**), `maria.rodriguez120@…` (verificación **rechazada**) |
| Personal | 54 | `ruben.nunez201@…` (servicio **en camino** ahora), `starling.disla207@…` (servicio **en ejecución** ahora), `milagros.peralta205@…` (de **vacaciones**), `hector.mena211@…` (**no disponible**), `rafaela.santana206@…` (verificación **pendiente**), `rosa.pena212@…` (verificación **rechazada**), `wendy.luna216@…` (cuenta **suspendida**), `jose.rosario249@…` (empresa suspendida), `karina.pena252@…` (empresa pendiente) |
| Administrador | 6 | `ricardo.pena@…` y `yaritza.mejia@…` (operaciones), `carlos.feliz@…` y `lissette.guzman@…` (soporte), `franklin.medina@…` y `daniela.nunez@…` (finanzas) |

No hay superadmin de demostración: las rutas que exigen superadmin (por ejemplo `PATCH /admin/configuracion`) se prueban con la cuenta real
de Randy. Los administradores no traen el segundo factor: cada uno registra su TOTP al iniciar sesión y eleva la sesión (aal2) para las
rutas `/admin`.

**Qué hay en las reservas** (de las últimas 10 semanas y de las próximas 2):

| Etapa | Qué verás |
|---|---|
| Completadas | Con pago aprobado (algunas ya liquidadas), los 7 hitos de seguimiento, la hora de llegada, de inicio y de fin, y reseña en la mayoría (con alguna reportada u oculta) |
| En camino y en ejecución | 10 de cada una, con el personal asignado y la recepción confirmada; las de ejecución con llegada e inicio registrados |
| Agendadas | 6 pendientes de pago, creadas hace unos minutos y con el pago pendiente. Se retienen 25 minutos: si el worker está corriendo, las vencidas se cancelan, como en el sistema real |
| Confirmadas sin asignar | Pedidas y pagadas pero sin personal: para que la empresa asigne (hay una para mañana) |
| Confirmadas asignadas | Con personal y, algunas, con la recepción confirmada |
| Canceladas | Por el hogar (reembolso total o con penalización del 15 %), por la empresa y con el pago rechazado |

Empresas: hay 8 certificadas con servicios, precios y cupos distintos (de 75 días atrás a 14 adelante) y cobertura en el
Distrito Nacional, Santo Domingo Este y Santiago. Los métodos de pago traen marca y vencimiento, pero no los últimos dígitos (los
cifra la API): para ver una tarjeta completa, agrégala por la API (el pago usa la pasarela simulada).
