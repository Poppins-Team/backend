# Guía para los clientes de la API Poppins

Guía para quienes construyen las apps (hogar, empresa, personal y administración). El contrato completo de cada ruta
está en `docs/openapi.yaml`. Esta guía explica lo que el OpenAPI no cuenta.

> Por ahora solo tiene la sección de tiempo real (CP7.3). Las demás se agregan en su checkpoint.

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
