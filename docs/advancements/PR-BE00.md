# BE00: actualización del backend para el portal web (BE-001 a BE-017)

Texto para el PR a `dev`. Claude no hace push ni abre PRs: el trabajo queda en la rama local `feature/poppins-backend-update`, con un commit por fase, para que Randy lo suba.

## Ramas

| Rama | Desde | Fases | Estado |
|---|---|---|---|
| `feature/poppins-backend-update` | `dev` (6803231) | F1 a F5 | Local, un commit por fase más los de pruebas y documentación |

## Commits

| Commit | Contenido |
|---|---|
| a6f0783 | Títulos de BACKEND-3 con la convención (16) |
| 89f3601 | F1: BE-001 a BE-005 |
| 4810cb3 | F2: BE-007, BE-009, BE-010, BE-011 |
| c41e7cc | F3: BE-012 a BE-015 |
| c2e4c69 | F4: BE-006 y BE-016 |
| c28f087 | F5: BE-017 |
| 1ecc961 | F2: BE-008 (decisión de Randy del 15-dic-2026; la orden se actualizó después de F5) |
| e151f37 | Prueba de carga: el montaje separa los cupos (ver "Hallazgos") |
| 4053a8b | Guía del cliente, mandato y registro de pruebas (CP12.1 a CP12.5) |
| 793d444 | Los 87 títulos restantes siguen la convención (solo títulos) |

## Decisiones de Randy (15-dic-2026)

- **BE-008:** la empresa ve las reservas agendadas, solo para consulta. Cambia la regla "nunca agendadas" y nada más. La lista las incluye y `estado=agendada` las filtra. El detalle de una agendada trae solo el sector (sin calle, ciudad ni coordenadas), sin personal sugerido y sin acciones: asignar, reasignar y cancelar responden 409 con los códigos de siempre. Una agendada cuya retención vence o cuyo pago se rechaza se cancela y deja de verse (una cancelada sin pago aprobado sigue oculta). Las notificaciones a la empresa no cambian.
- **BE-017:** botón "Reintentar" para los reembolsos pendientes: `POST /admin/reembolsos/{id}/reintentar`.

## Decisiones de implementación para revisión

- **BE-008, lo que no decía la orden y se aplicó por prudencia (RS-18):** el detalle de una agendada trae `notas: null` (las indicaciones del hogar) y `pago: null` (el esquema exige montos; no se puede mostrar solo el estado sin romper el contrato), y la búsqueda `q` no encuentra una agendada por el nombre del hogar, solo por código. Si Randy quiere mostrar alguno, es un cambio pequeño.
- **BE-008, 404 → 409:** antes, una acción sobre una agendada daba 404 porque no existía para la empresa. Ahora que se ve, la acción responde el 409 de siempre (`booking_not_assignable`, `reassignment_not_allowed`, `cancellation_not_allowed`), como pide el criterio de aceptación.
- **BE-017 y el mandato del outbox:** `interno.outbox` solo la marca el worker. El reencolado manual de un reembolso agotado pasa por el puerto `OutboxRequeue` (módulo `audit`), que solo reinicia un evento en `estado='error'`. `docs/mandate.md` lo dice así. Es una interpretación del mandato: Randy confirma que es lo que quiere (si no se aceptara, sería el bloqueo que prevé la orden).
- **BE-002:** `totalPersonal` no cuenta las cuentas anonimizadas; el detalle de empresa que ya existía sí las cuenta. Hay una diferencia entre los dos números.
- **BE-004:** el detalle del ticket también trae `empresa`, no solo la lista.
- **BE-009:** `q` de 1 carácter es 400, como pide la orden. Reservas (`GET /empresa/reservas`) sigue aceptando 1 carácter porque no se tocó.
- **BE-005:** `GET /empresa/servicios` sigue devolviendo un arreglo simple; los campos nuevos se agregan a cada elemento.

## Contrato (OpenAPI)

`docs/openapi.yaml` regenerado. Comparado contra `main`: **0 cambios incompatibles y 47 aditivos** (rutas, métodos, parámetros, propiedades de respuesta y tipos; ningún campo de solicitud nuevo es obligatorio).

| Req. | Endpoint | Parámetros / cuerpo | Respuesta (lo nuevo) | Permiso | Errores | Consumidor |
|---|---|---|---|---|---|---|
| BE-001 | GET /yo | — | fechaCreacion | Sesión válida | los de hoy | M16 |
| BE-002 | GET /admin/empresas | — | elementos[].totalPersonal | view_companies, aal2 | los de hoy | M08 |
| BE-003 | GET /admin/verificaciones | — | elementos[].documentos[{tipo}] | superadmin, operaciones, aal2 | los de hoy | M09 |
| BE-004 | GET /admin/tickets | — | elementos[].empresa o null | superadmin, operaciones, soporte, aal2 | los de hoy | M13 |
| BE-005 | GET /empresa/servicios | — | precioReferencialCentavos, duracionReferencialMinutos | responsable | los de hoy | M05 |
| BE-006 | GET /empresa/reservas/{id} | — | fechaCreacion, fechaEnCamino, horaFin | responsable | los de hoy | M03 |
| BE-007 | GET /empresa/reservas | sinPersonal | — | responsable | 400 si se combina con idPersonal | M03 |
| BE-008 | GET /empresa/reservas y /{id} | estado=agendada | agendadas incluidas (solo lectura, sin dirección completa ni sugeridos) | responsable | acciones sobre agendada: 409 | M03 |
| BE-009 | GET /empresa/pagos | q (≥2), desde, hasta | — | responsable | 400 si q < 2 | M10 |
| BE-010 | GET /empresa/tickets | estado, q | — | responsable | 400 si el estado no es válido | M13 |
| BE-011 | GET /notificaciones | leida | (sinLeer no cambia) | propias | 400 si el valor no es válido | M16 |
| BE-012 | GET /empresa/resenas | calificacion, orden, direccion | resumen | responsable | 400 | M12 |
| BE-013 | GET /admin/resenas | — | resumen {promedio, total} | superadmin, operaciones, soporte, aal2 | los de hoy | M12 |
| BE-014 | GET /empresa/pagos | — | resumen.netoPorLiquidarCentavos | responsable | los de hoy | M10 |
| BE-015 | GET /admin/pagos | — | resumen {brutoCentavos, comisionCentavos, netoCentavos, reembolsadoCentavos, cantidad} | todos los niveles, aal2 | los de hoy | M08 (y M10) |
| BE-016 | GET /admin/bitacora | — | elementos[].etiqueta o null | superadmin, aal2 | los de hoy | M14, M07, M08 |
| BE-017 | POST /admin/reembolsos/{id}/reintentar | { motivo } | 202 { estado: "en_cola" } | superadmin, finanzas, aal2 | 404, 409 | M10 |

Sin migraciones: ningún requerimiento pidió tablas, columnas ni índices.

## Pruebas (base local, Supabase CLI)

- `npm run verify -- --full --load`: **722 de 723 pasan**; las demás filas (Q2 a Q5, S1 a S21, A1 a A6, P1 a P7) en OK.
- La única fila roja es Q1 por **PR-13-017**, que queda **omitida por la guarda DEC-14**, igual que en BACKEND-2 y BACKEND-3 (ambas cerraron con "1 omitida"). La guarda impide que una prueba automática corra contra el proyecto principal "Database", y esa prueba solo corre con una base que no sea local (`it.skipIf(localDatabase)`). **No guarda relación con los cambios de esta rama:** PR-13-017 valida que la conexión rechace un CA ajeno y esta rama no tocó la conexión, el pool, el TLS, la configuración ni la guarda (ninguno de sus archivos cambiados está en esas rutas). No se corrió contra la base remota ni se modificó la guarda ni ningún `.env` (decisión del 16-dic-2026).
- `npm run typecheck`, `npm run lint` y `npm run depcruise` (380 módulos) en verde.
- Pruebas nuevas: CP12.1 (19), CP12.2 (35), CP12.3 (18), CP12.4 (9) y CP12.5 (12), registradas en `docs/advancements/TESTS-PERFORMED.md`.
- Los 87 títulos que no seguían la convención se renombraron en un commit aparte (solo títulos). Los bloques de BACKEND-2 y BACKEND-3 quedan en los cps 130 a 149.
- Antes de esta rama, la línea base tenía solo Q1 en rojo por los títulos sin convención y por PR-13-017 omitida (misma causa).

## Rendimiento de las listas (§8.5)

Medido contra la **base local** (el script aborta si el host no es `127.0.0.1` o `localhost`), con `dev` (6803231) en un worktree temporal frente a esta rama, en el mismo proceso y alternando las peticiones para que la máquina afecte a los dos por igual. Datos sembrados: 22 empresas con 3 personas cada una, 20 envíos de empresa (3 documentos) y 20 de personal (2), 20 tickets (6 de hogares con reserva) y 60 entradas de bitácora. Cada lista con `limite=20`, 6 peticiones de calentamiento y 40 medidas, superadmin con aal2. Se hicieron dos corridas; en la primera, la página de la bitácora tenía un solo tipo de entidad, y en la segunda mezcla dos, que es el caso representativo.

| Lista | Consultas por petición, antes → después | Mediana (ms), antes → después | p95 (ms), antes → después |
|---|---|---|---|
| BE-002 `GET /admin/empresas` | 3 → 3 | 10.8 → 10.9 · 10.1 → 10.8 | 13.7 → 12.7 · 12.7 → 12.8 |
| BE-003 `GET /admin/verificaciones` | 3 → 3 | 10.6 → 10.9 · 11.9 → 12.5 | 12.6 → 13.6 · 16.1 → 14.1 |
| BE-004 `GET /admin/tickets` | 3 → 3 | 11.4 → 11.9 · 10.6 → 11.1 | 13.1 → 15.3 · 12.7 → 13.1 |
| BE-016 `GET /admin/bitacora` | 3 → 4 (un tipo de entidad) · 3 → 5 (dos tipos) | 11.4 → 12.4 · 10.8 → 12.6 | 12.8 → 15.1 · 12.8 → 14.8 |

(En cada celda con dos valores, el primero es la corrida 1 y el segundo la corrida 2. Las consultas incluyen las fijas de la petición, como la sesión.)

- **BE-002, BE-003 y BE-004:** misma cantidad de consultas y diferencia de unos 0.5 ms en la mediana, dentro del ruido de la medición. Siguen siendo una sola consulta por página, sin N+1.
- **BE-016:** suma una consulta por cada tipo de entidad presente en la página (se lanzan en paralelo, no una por entrada), como pide la orden. Con la página mezclada, la mediana pasa de 10.8 a 12.6 ms (+1.8 ms). En una base remota cada consulta en paralelo costaría aproximadamente un viaje de ida y vuelta más (la prueba de carga estima ~65 ms hasta ca-central-1), así que es la lista con diferencia medible. El máximo con las nueve entidades que reconoce la etiqueta son nueve consultas por id, todas por clave primaria.
- Con la base local no se mide la latencia de red; si Randy quiere ese número, hay que repetirlo contra el entorno de pruebas remoto no principal.

## Hallazgos

- **Prueba de carga (previo a BE00):** el montaje de `tests/load` creaba 10 cupos de 2 h con inicios separados 1 h para la misma empresa; desde M-018 (`ex_cupo_sin_solape`) la base los rechaza y las tres pruebas PR-82 quedaban omitidas (P1, P2, RNF-01 y RD-03 sin prueba). Se corrigió el montaje (e151f37).
- **Realtime local:** tras reiniciar la pila, `_realtime.tenants.private_only` vuelve a `false` y PR-73-001 falla hasta que se aplique `npm run test:base-local` (o el `update` equivalente). Está documentado en `docs/supabase-setup.md`.

## Consultas para Randy

1. **BE-008:** ¿se muestran `notas` o el estado del pago en una agendada? Hoy van en `null` (ver arriba).
2. **BE-017:** ¿se acepta el reencolado por el puerto `OutboxRequeue` en `audit` como respeto del mandato del outbox?
3. **BE-002:** `totalPersonal` de la lista no cuenta las cuentas anonimizadas y el detalle de empresa sí. ¿Se unifica?
4. **BE-009 y reservas:** `q` exige 2 caracteres en pagos y tickets pero reservas acepta 1. ¿Se unifica? Cambiar reservas es un cambio de contrato.
5. **BE-009 y BE-010:** un `q` formado solo por `%` es 400 (se trata como texto literal y no coincide con nada útil).
6. **BE-016:** decisiones de privacidad de la etiqueta de la bitácora (registros anonimizados o borrados no muestran datos personales).
7. **BE-010:** las etiquetas legibles de los tipos de ticket se tomaron del prototipo.
8. **BE-016:** costo de una consulta más por tipo de entidad en la bitácora (ver "Rendimiento de las listas"). **Aprobado el 16-dic-2026**; se mantienen las consultas por tipo, sin unificarlas.
