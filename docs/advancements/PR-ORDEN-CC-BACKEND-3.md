# ORDEN-CC-BACKEND-3: gestión total del backoffice, sectores y reprogramación

Texto para el PR a `dev`. Claude no hace push ni abre PRs: el trabajo queda en una rama local, con un commit por gate, para que Randy lo suba.

## Ramas

| Rama | Desde | Gates | Estado |
|---|---|---|---|
| `feature/parte2` | `main` con #26 a #30 | G0, G1, G2 | Publicada: PR #31 a `dev`, en `main` con 665f222 |
| `feature/parte3` | `dev` (a14b18f) | G3, G4 | Publicada: PR #33 y #35 a `dev`, en `main` con los PR #34 y #36 |
| `feature/newest1` | `main` (caf1bdf) | G5, G6, G7, G8, G9 | Local, un commit por gate (G5 a G8 aprobados). G7 se hizo en `feature/backend3-g7` y se pasó a esta rama por avance rápido (mismo commit) |

## Checkpoints

- [x] **G0.** Diagnóstico y rama.
  - Línea base sobre `main`: 578 pasan, 1 omitida, 1 falla.
  - La que fallaba era PB-04 (`b2-catalog.test.ts`), que todavía esperaba que `GET /catalogo/categorias` no trajera `precioReferencialCentavos`. El PR #29 restauró ese campo; la prueba se corrigió para esperar `null`.
  - Que las migraciones de BACKEND-2 estén en "Database" no se comprobó desde aquí: no se ejecuta nada contra esa base. Lo confirma Randy.
- [x] **G1.** Base común de la gestión (PB-31, PB-32).
  - La migración M-021.
  - La ayuda `adminWrite(capacidad)`: rol, niveles, `aal2`, sesión activa y `motivo`.
  - Las seis capacidades nuevas.
  - El motivo en la bitácora.
  - La regla de borrado `deletionVerdict` con su `409 has_history`.
- [x] **G2.** Sectores (PB-33, PB-34, PB-35), salvo la aplicación de G2.3.
  - La migración M-022: tabla `sector` y `id_sector` en `zona_empresa` y `direccion`.
  - Las rutas `GET/POST /admin/sectores`, `GET/PATCH/DELETE /admin/sectores/{id}` y la pública `GET /catalogo/sectores`.
  - `idSector` opcional en las direcciones del hogar, en las zonas de la empresa y en el registro de empresa.
  - La comparación une la zona y la dirección por `id_sector` cuando ambas lo tienen; si no, sigue con el texto normalizado.
  - El script `npm run sectors-from-text`: `--propose` (solo lectura) y `--apply <csv> --confirm` (transaccional).
- [x] **G2.3.** Randy aprobó la lista y la aplicó en "Database": 20 sectores, 78 zonas y 108 direcciones enlazadas. Dos direcciones de "Los Frailes" quedaron sin sector a propósito, porque su ciudad apuntaba a otra provincia. Con los datos reales el script propuso 21 sectores (19 con los de demostración).
- [x] **G3.** Hogares (PB-36, PB-37).
  - `POST /admin/cuentas/hogar`: alta sin contraseña; Auth envía el correo para fijarla, el mismo de la recuperación (D-1).
  - `PATCH /admin/cuentas/hogar/{id}`: nombres, apellidos, teléfono principal y correo (el correo por el cambio de credenciales).
  - Direcciones y teléfonos: `GET`, `POST`, `PATCH` y `DELETE` bajo `/admin/cuentas/hogar/{id}`, con `idSector` en las direcciones.
  - Métodos de pago: `GET` (tipo, marca, últimos 4 dígitos y vencimiento) y `DELETE`. No se crean desde el administrador.
  - El detalle `GET /admin/cuentas/hogar/{id}` (la ruta de cuentas que ya existía) agrega `direcciones` y `telefonos`; el conteo de reservas ya venía en `totalReservas`.
- [x] **G4.** Empresas y responsables (PB-38, PB-39, PB-40).
  - `POST /admin/empresas`: alta asistida con razón social, RNC, nombre comercial, contacto, dirección fiscal, zonas por `idSector` y el responsable principal sin contraseña (D-1). Queda pendiente, como en el registro público, y sin verificación hasta que lleguen los documentos.
  - `POST /admin/empresas/{id}/verificacion/documentos`: los tres documentos a nombre de la empresa; abre la verificación y avisa a operaciones (`verificacion_pendiente`).
  - `PATCH /admin/empresas/{id}`: todos los datos, también razón social, RNC, correo empresarial y dirección fiscal. La cuenta bancaria se escribe completa y se guarda cifrada (DEC-11).
  - `PUT /admin/empresas/{id}/logo`.
  - Zonas (`GET`, `POST`, `PATCH`, `DELETE`), servicios y adicionales (`GET`, `PUT`, `DELETE`), cupos (`GET`, `POST`, `PATCH`, `DELETE`) y responsables (`GET` y `POST`) bajo `/admin/empresas/{id}`, con los mismos casos de uso y reglas que la empresa.
  - `PATCH /admin/responsables/{id}`: nombres, apellidos y teléfono. Suspender, reactivar y borrar siguen por `/admin/cuentas/responsable/{id}`.
- [x] **G5.** Personal (PB-41).
  - `POST /admin/empresas/{id}/personal`: alta con zona, categorías y horario semanal; la cuenta nace sin contraseña (D-1) y el personal, pendiente de verificación. La zona debe ser de la empresa de `:id` (si no, `400 invalid_zone`).
  - `PATCH /admin/personal/{id}`: nombres, apellidos, zona, disponibilidad, categorías y horario. Una zona de otra empresa responde `409 staff_company_change`: no se cambia de empresa a una trabajadora; se da de baja en una y de alta en la otra.
  - `PUT /admin/personal/{id}/foto` y `POST /admin/personal/{id}/documentos`, con `motivo` como campo de texto del multipart (como en G4).
  - Lecturas: `GET /admin/empresas/{id}/personal` y `GET /admin/personal/{id}` (ver decisión 21).
  - Suspender, reactivar, borrar y cambiar credenciales siguen por `/admin/cuentas/personal/{id}`.
- [x] **G6.** Reservas (PB-42, PB-43, PB-44, PB-45).
  - `POST /admin/reservas` (D-2): agenda a nombre del hogar con el caso de uso del hogar (retención de 25 minutos, precios congelados) y abre el cobro con un método que el hogar ya guardó. Exige el ticket de la solicitud, abierto por ese hogar, y la cabecera `Idempotency-Key`. La reserva queda con `creado_por_administrador`.
  - `POST /admin/reservas/{id}/asignar` y `/reasignar`: el caso de uso de la empresa, con sus validaciones. Lectura nueva: `GET /admin/reservas/{id}/personal-sugerido` (ver decisión 30).
  - `POST /admin/reservas/{id}/reprogramar` (D-3): cupo nuevo de la misma empresa con lugar, el mismo precio, el ticket del hogar o de la empresa, y avisos al hogar, a la empresa y al personal.
  - `POST /admin/reservas/{id}/resolver-revision`: `completar` con `horaFinReal`, o `cancelar` con `montoReembolsoCentavos`; quita la marca.
  - `PATCH /admin/reservas/{id}`: las instrucciones del servicio. Las notas internas no tienen columna (consulta 8).
  - `POST /admin/reservas/{id}/cancelar` pasa a `adminWrite('manage_bookings')`: motivo de 5 a 500 caracteres y en la bitácora (decisión 33).
  - No hizo falta ninguna migración.
- [x] **G7.** Tickets, incidencias, reseñas y avisos (PB-46, PB-47, PB-48).
  - `POST /admin/tickets`: a nombre de un hogar (`idUsuario`) o de un responsable (`idResponsable`), con tipo, prioridad, asunto, mensaje y reserva opcional; usa el caso de uso del hogar o de la empresa y deja `creado_por_administrador`.
  - `POST /admin/tickets/{id}/reabrir` (solo resueltos) y `PATCH /admin/tickets/{id}` (tipo y prioridad; recalcula `sla_vencimiento`).
  - `POST /admin/incidencias`: a nombre del personal asignado a la reserva, con el caso de uso del personal.
  - Moderar reseñas pide `motivo` (`visible` y `oculta` siguen igual).
  - `POST /admin/notificaciones` (`send_notifications`): a un hogar, responsable o personal, a los responsables de una empresa o a un rol; bandeja y push.
  - Evento `aviso_administrador`: agregado en `db/reference/poppins_notifications_enum.sql`, como el 27-nov (decisión 43). Lo aplica Randy en "Database".
  - Adenda: `GET /admin/empresas/{id}` trae `banco`, `numeroCuentaEnmascarado` y `logoUrl` opcionales.
  - No hizo falta ninguna migración.
- [x] **G8.** Ajustes de dinero (PB-49, PB-50).
  - `M-023_financial_adjustment.sql`: tabla `ajuste_financiero` y el valor `reserva_reprogramada` en `tipo_evento_notificacion` (consulta 7). Aplicada solo a la base local.
  - `GET` y `POST /admin/ajustes`, y `POST /admin/ajustes/{id}/anular` (`finance_adjustments`: superadmin y finanzas). Uno liquidado no se anula (`409 adjustment_settled`).
  - `POST /admin/liquidaciones` incluye los ajustes pendientes de las empresas de sus pagos y los devuelve en su detalle, con lo que se le paga a cada empresa.
  - La conciliación del día y el reporte de ingresos muestran los ajustes aparte.
  - El aviso de reprogramación se guarda como `reserva_reprogramada`.
  - Adenda: `GET /admin/empresas/{id}/personal` y `GET /admin/personal/{id}` pasan a `view_accounts`: finanzas ya no los lee.
- [x] **G9.** Contrato, pruebas y entrega (PB-51).
  - `npm run openapi`: todos los campos nuevos de respuestas existentes son opcionales. Una prueba nueva comprueba que el texto de niveles de cada ruta del administrador coincide con los niveles que exige.
  - Adenda: `GET /admin/empresas` y `GET /admin/empresas/{id}` dicen ahora `view_companies` (los cuatro niveles); decían "superadmin y operaciones".
  - Adenda: la respuesta de `POST /admin/liquidaciones` documenta que el total por empresa puede ser negativo.
  - Consulta 11: `POST /admin/liquidaciones` acepta `idsEmpresa` opcional.
  - PB-51: matriz de las 67 rutas del Anexo B con los cuatro niveles, los tres roles que no son administrador y un superadmin sin `aal2`.
  - Batería completa contra la base local, registrada en `docs/advancements/TESTS-PERFORMED.md`.
  - El aviso a Alan y José está al final de este documento.

## Migraciones, en orden de aplicación

Solo con la orden expresa de Randy. Cada una tiene su reversa en `db/migrations/reverse/`.

1. `M-021_created_by_admin.sql` (en la orden: `M-021_creado_por_administrador.sql`). Agrega `creado_por_administrador` en `usuario`, `empresa`, `responsable_empresa`, `personal`, `reserva`, `ticket_soporte` e `incidencia`, y `bitacora_auditoria.motivo` (5 a 500 caracteres).
   **Se aplica antes de publicar el backend:** `GET /admin/bitacora` ya lee la columna `motivo`.
2. `M-022_sector.sql`. Crea `sector` (nombre y provincia únicos sin distinguir mayúsculas ni espacios, RLS y permisos para `poppins_api`) y agrega `id_sector` (nulo) en `zona_empresa` y `direccion`.
   **Se aplica antes de publicar el backend:** las consultas de direcciones, zonas y comparación ya leen `id_sector`. Después, el paso G2.3 con la lista aprobada.
3. `M-023_financial_adjustment.sql` (en la orden: `M-023_ajuste_financiero.sql`). Crea `ajuste_financiero` (RLS y permisos para `poppins_api`, como `pago`) y agrega `reserva_reprogramada` a `tipo_evento_notificacion`. La reversa se niega si hay ajustes liquidados o avisos `reserva_reprogramada`; el valor del enum se queda sin usar.
   **Se aplica antes de publicar el backend:** la liquidación, la conciliación, el reporte de ingresos y la regla de borrado de empresas ya leen `ajuste_financiero`, y el worker guarda los avisos de reprogramación con el tipo nuevo.

**Orden para publicar:** M-021, M-022, el paso G2.3 (ya hecho), el valor `aviso_administrador` y M-023. Después, el backend.

**No es migración, pero también va antes de publicar G7:** `alter type public.tipo_evento_notificacion add value if not exists 'aviso_administrador';`, que está en `db/reference/poppins_notifications_enum.sql`. Sin el valor, el worker no puede guardar el aviso y el evento queda reintentándose en la outbox.

## Decisiones tomadas (para revisión de Randy)

1. **El motivo va en una columna nueva de la bitácora.** La bitácora no tenía dónde guardarlo: el motivo de las acciones anteriores solo llegaba al log. Se agregó `motivo` en la misma M-021. `GET /admin/bitacora` lo devuelve como campo opcional `motivo`.
2. **`motivo` viaja en el cuerpo, también en `DELETE` y en los multipart** (como campo de texto). El middleware lo valida y lo quita del cuerpo antes del controlador. Así cada ruta del administrador reutiliza el esquema estricto de la empresa o del hogar (§3.1).
3. **Toda escritura `adminWrite` es sensible.** Antes de atenderla se consulta la sesión en Auth.
4. **La regla de borrado cubre las entidades nuevas.** Hoy cubre `empresa` y en G2 se suma `sector`.
   - Las cuentas siguen con su regla: con historial se anonimizan (D-22).
   - Las zonas y los cupos de una empresa conservan sus códigos propios (`zone_has_staff`, `slot_has_bookings`), porque el administrador usa los mismos casos de uso que la empresa.
5. **Los nombres de archivo y el código están en inglés.** Por ejemplo `M-021_created_by_admin.sql` o `deletionVerdict` (en la orden, `puedeBorrarse`). Las tablas y columnas conservan los nombres del ER.
6. **`idSector` manda sobre el texto.** Si llega `idSector`, el texto de `sector` (dirección) o de `zona` y `provincia` (zona) se toma del catálogo; un sector inexistente o inactivo responde `404 sector_not_found`. Si se cambia el texto sin `idSector`, el vínculo se borra (`id_sector` queda nulo) para no dejar un texto y un sector que no coinciden.
7. **`GET /admin/sectores` pide `manage_sectors`** (superadmin y operaciones), igual que las escrituras. La lista pública `GET /catalogo/sectores` solo trae los activos.
8. **Borrar un sector con zonas o direcciones vinculadas responde `409 has_history`**; la alternativa es desactivarlo (`PATCH` con `activo: false`).
9. **La propuesta de G2.3 descarta los textos que no son sectores**: provincias y ciudades enteras (por ejemplo "Santo Domingo" o "Santiago"). Al agrupar se quitan prefijos como "Ensanche" o "Reparto"; el nombre propuesto es la forma más usada del texto original.
10. **El administrador actúa "a nombre de" con los mismos casos de uso (G3, §3.1).** Los servicios de direcciones, teléfonos, métodos de pago y perfil reciben un `onBehalf` opcional con el hogar y el motivo. Con él, el dueño del dato es ese hogar y la bitácora se escribe en la misma transacción, con el valor anterior, el nuevo y el motivo. Sin él, todo sigue igual para el hogar. G4 y G5 usarán lo mismo para empresas, responsables y personal.
11. **Alta sin contraseña (D-1).** La credencial se crea sin contraseña y con el correo confirmado; después se llama a `resetPasswordForEmail` de Supabase Auth, que envía la plantilla *Reset Password* hacia `/cuenta/restablecer` del portal. Si ese envío falla, la cuenta queda creada y la respuesta trae `correoEnviado: false`; la persona puede pedir el mismo correo con "olvidé mi contraseña". La política de cuentas permite ahora que superadmin y operaciones creen hogares, responsables y personal; la ruta exige además `manage_households` (o la capacidad de G4 y G5).
12. **El alta de hogar pide `versionPolitica`**, igual que el alta de administradores: el consentimiento queda con el canal `alta_por_administrador`.
13. **La bitácora guarda datos personales de contacto en los valores** (nombres, teléfono, calle y correo), porque §3.4 pide el valor anterior y el nuevo, y solo la lee el superadmin. Nunca guarda la contraseña ni los últimos dígitos de la tarjeta: de un método de pago borrado queda el tipo, la marca y si era el predeterminado.
14. **Borrar una dirección es físico** (ver consulta 3).
15. **Lo mismo "a nombre de" para la empresa (G4).** Los casos de uso de perfil, logo, zonas, servicios, adicionales, verificación, cupos y responsables reciben un `onBehalf` con la empresa y el motivo, y dejan la bitácora en la misma transacción. En las rutas, los controladores de la empresa son los mismos: solo cambia de dónde sale la empresa (`:id` y la comprobación de que existe, `404 company_not_found`). Primero se valida el cuerpo y después se busca la empresa: un campo no previsto es 400 aunque la empresa no exista.
16. **El alta asistida va por el servicio de cuentas.** La empresa y sus zonas se crean en la misma transacción que el perfil del responsable, justo antes de él; si algo falla, no queda ni empresa ni credencial. Un RNC o correo empresarial repetido responde `409 duplicate_company` (el administrador no necesita el mensaje neutro del registro público).
17. **Las zonas del alta asistida van solo por `idSector`**, como dice la orden. Después, las rutas de zonas aceptan también texto, igual que para la empresa.
18. **Razón social y RNC quedan resaltados con una fila propia en la bitácora** (`editar_datos_legales_empresa`); el resto del perfil va en `editar_empresa`. El número de cuenta nunca se escribe en la bitácora: solo consta `[cifrado]` si hay uno.
19. **Las subidas del administrador llevan `motivo` como campo de texto del multipart.** En OpenAPI se documenta así y la batería de seguridad lo usa como ejemplo.
20. **El alta de personal desde el administrador va sin documentos (G5).** Es JSON, como el alta asistida de empresa: la cédula y los antecedentes se suben después con `POST /admin/personal/{id}/documentos`, que abre la verificación y avisa a operaciones. Mientras tanto el personal está `pendiente` y no es asignable. La empresa sigue adjuntándolos en su propia alta (D-31).
21. **Se agregan dos lecturas que la orden no lista**: `GET /admin/empresas/{id}/personal` y `GET /admin/personal/{id}` (con categorías, horario y verificaciones). Sin ellas el portal no puede cargar lo que va a editar; `GET /admin/cuentas/personal/{id}` no trae categorías ni horario. Usan `view_companies`, como las demás lecturas de la empresa en G4.
22. **Cambiar de empresa: 409 solo desde el administrador.** El administrador ve todas las empresas, así que una zona de otra es un intento de cambiar de empresa (`409 staff_company_change`, con el mensaje "dele de baja en esta y de alta en la otra"). Para la empresa sigue siendo `400 invalid_zone`: no debe saber que esa zona existe en otra empresa (RS-07). Una zona inexistente es `400 invalid_zone` para los dos.
23. **La bitácora del personal** guarda en `crear_cuenta` los nombres, el correo, la empresa y la zona; en `editar_personal`, el antes y el después de los campos cambiados (también categorías y horario); en `subir_documentos_personal`, solo los tipos; y en `cambiar_foto_personal`, nada más que la acción. Nunca rutas de archivos, el documento de identidad ni contraseñas.
24. **El cobro de una reserva del administrador (D-2) abre la sesión de pago con el método guardado, igual que cuando el hogar paga con uno.** El puerto de la pasarela no tiene un cobro directo sin la página alojada: la reserva queda `agendada` con su retención de 25 minutos y se confirma con la notificación firmada, como siempre. La respuesta trae `sesionPago` (`referencia`, `urlPago`, `expira`). Ver consulta 5.
25. **La empresa sale del cupo**: el cuerpo de D-2 no trae `idEmpresa`. Todo lo demás es el cuerpo del hogar (`adicionales`, `cantidadHabitaciones` y `notas` opcionales) más `idUsuario`, `idMetodoPago` e `idTicket`. La misma `Idempotency-Key` devuelve la misma reserva y la misma sesión. La clave se guarda aparte de las del hogar (ruta `POST /admin/reservas`) y el hogar entra en la huella: la misma clave para otro hogar es `409 idempotency_mismatch`.
26. **Validaciones de D-2 antes de tocar el cupo**, en este orden:
    - hogar inexistente: `404 household_not_found`; hogar no activo: `409 household_inactive`;
    - ticket inexistente: `404 ticket_not_found`; ticket que no abrió ese hogar: `409 ticket_not_related`;
    - hogar sin métodos guardados: `409 no_saved_payment_method`; método de otro hogar: `404 payment_method_not_found`.

    Si algo falla, no queda reserva ni retención. El estado del ticket no se restringe.
27. **Tickets de D-3.** Vale un ticket abierto por el hogar de la reserva o por un responsable de su empresa. Si el ticket está ligado a una reserva, tiene que ser esta. Sin `idTicket`: 400. Inexistente: `404 ticket_not_found`. Ajeno: `409 ticket_not_related`.
28. **D-3, "vuelve a `agendada`", se implementó como `confirmada` sin personal.** En este backend `agendada` es "sin pagar": el worker la cancela al vencer la retención (`retencion_vencida`) y la empresa no la ve ni la asigna (solo asigna en `confirmada`). Devolver a `agendada` una reserva pagada la cancelaría sola. Por eso se quita el personal (`id_personal`, `id_responsable`, `fecha_asignacion` y `fecha_confirmacion_recepcion` en nulo) y queda en el estado en que la empresa asigna. La respuesta trae `personalRetirado: true`. Ver consulta 6.
29. **"El personal no puede en el horario nuevo"** quiere decir que su horario semanal no cubre la franja del cupo nuevo o que otra reserva suya se le cruza. Es el mismo criterio de horario que el personal sugerido. Reprogramar no toca la marca de revisión.
30. **Asignar y reasignar desde el administrador usan el caso de uso de la empresa** con `onBehalf` (la empresa de la reserva y el motivo): mismas validaciones y los mismos códigos (`staff_of_other_company`, `staff_busy`, `booking_already_assigned`…). `id_responsable` queda nulo, porque no asignó un responsable; quién lo hizo queda en la bitácora. Una reserva `agendada` responde `409 booking_not_assignable`. Se agrega la lectura `GET /admin/reservas/{id}/personal-sugerido` (`view_bookings`, todos los niveles): sin ella el portal no sabe a quién sugerir.
31. **Resolver la revisión.**
    - `completar`: desde `confirmada`, `en_camino` o `en_ejecucion`. `horaFinReal` no puede ser futura y debe ser posterior a `hora_inicio_real` (o a la hora de la reserva si no la tiene). Emite `servicio_completado`.
    - `cancelar`: `montoReembolsoCentavos` va de 0 a lo cobrado. Lo demás queda retenido para la empresa, con la comisión recalculada sobre lo retenido (la misma liquidación de §7.4). Emite `reserva_cancelada` y `reembolso_requerido`.
    - El campo se llama `montoReembolsoCentavos` y no `montoReembolso`, como en la orden, porque todos los montos de la API llevan el sufijo `Centavos`.
    - Sin la marca: `409 booking_not_in_review`.
32. **`PATCH /admin/reservas/{id}` solo edita `instrucciones`**, que es `reserva.notas`: las indicaciones del hogar que ve el personal. No se edita en `completada` ni en `cancelada` (`409 booking_closed`). Ver consulta 8.
33. **Cancelar pasa a `adminWrite`.** Por el Anexo B y §3.4, el motivo ahora es de 5 a 500 caracteres (antes 3 a 500) y va a la columna `motivo` de la bitácora, con el estado anterior y el reembolso. Un motivo de 3 o 4 caracteres, que antes pasaba, ahora es 400.
34. **La bitácora de las reservas** guarda:

    | Acción | Qué guarda |
    |---|---|
    | `crear_reserva` | hogar, empresa, cupo, categoría, adicionales, total y ticket |
    | `asignar_personal` y `reasignar_personal` | el personal antes y después |
    | `reprogramar_reserva` | cupo, hora y personal antes y después (el ticket va al log) |
    | `resolver_revision_reserva` | la acción, el estado, y la hora de fin o el reembolso |
    | `editar_reserva` | el texto de las instrucciones antes y después |
    | `cancelar_reserva` | el estado y el reembolso |

    Nunca guarda datos de tarjeta ni tokens.
35. **Tickets a nombre de otro con el caso de uso del dueño (G7, §3.1).** `POST /admin/tickets` llama al caso de uso del hogar o al de la empresa con un `onBehalf` (el hogar o el responsable, el motivo y la prioridad). Por eso:
    - las reglas son las mismas: la reserva debe ser del hogar o de la empresa del responsable (`404 booking_not_found`) y un hogar no abre `solicitud_categoria` (400);
    - se encola el mismo `ticket_abierto`;
    - el ticket queda con `creado_por_administrador`, y la bitácora (`crear_ticket`) se escribe en la misma transacción.

    Un hogar o un responsable inexistente responde `404 household_not_found` o `404 manager_not_found`. No se exige que la cuenta esté activa: soporte puede abrir un ticket por un hogar suspendido.
36. **La prioridad es obligatoria y la elige el administrador.** No sale del tipo, como en D-38. El SLA se calcula con las horas de esa prioridad.
37. **El asunto no tiene columna**: abre el primer mensaje, separado del texto por una línea en blanco (`asunto` + salto de línea doble + `mensaje`). Ver consulta 9.
38. **Reabrir.**
    - Solo un ticket `resuelto`; los demás estados responden `409 ticket_not_resolved`.
    - Vuelve a `abierto`, o a `en_proceso` si ya tiene un administrador asignado.
    - Se borran la resolución y su fecha; la bitácora (`reabrir_ticket`) guarda la resolución anterior.
    - El SLA no cambia y no se envía aviso.
39. **Cambiar tipo y prioridad.**
    - Un ticket resuelto responde `409 ticket_resolved`.
    - El vencimiento se recalcula como en DEC-07: `fecha_creacion` más las horas de la prioridad nueva, o nulo si esa prioridad no tiene horas. Si el vencimiento cambia, se borra el aviso de SLA ya enviado.
    - Pasar a `solicitud_categoria` un ticket de hogar responde 400.
    - La bitácora (`editar_ticket`) guarda tipo, prioridad y vencimiento, antes y después.
40. **Incidencias con el caso de uso del personal.** El personal es el asignado a la reserva; sin personal, `409 staff_not_assigned`. Rigen sus mismas reglas: solo `en_camino` o `en_ejecucion` (`409 incident_not_allowed`). Se encola `incidencia_reportada`, queda `creado_por_administrador` y la bitácora `crear_incidencia`.
41. **Moderar reseñas pasa a `adminWrite('support_operations')`**: el motivo va de 5 a 500 caracteres y la bitácora guarda el estado anterior y el nuevo. Sin motivo, 400.
42. **Avisos manuales por la outbox.** `POST /admin/notificaciones` encola un evento `aviso_administrador` y responde `202` con `estado: en_cola`; el worker lo entrega con el mismo `notificar` que los demás avisos: bandeja y, si hay dispositivo, push.
    - Destinos:
      - `usuario` es un hogar; `responsable` y `personal`, una cuenta de esos roles. Una cuenta indicada recibe el aviso aunque esté suspendida.
      - `empresa`: sus responsables activos.
      - `rol`: todas las cuentas activas con credencial de ese rol.
    - Una cuenta o empresa inexistente responde 404 sin encolar nada.
    - El hogar no puede silenciarlo: es de los avisos que no configura.
    - El título y el mensaje van en el `payload` del evento, porque no hay otra tabla donde guardarlos. No son datos sensibles.
    - La bandeja guarda `título: mensaje` (ver consulta 10); el push lleva el título y el mensaje por separado.
    - La bitácora (`enviar_aviso`) guarda el título y el destino.
43. **`aviso_administrador` sigue el precedente del 27-nov.** El valor está en `db/reference/poppins_notifications_enum.sql`, que la base local aplica después del esquema; aquí solo se aplicó a la base local. En "Database" lo agrega Randy (§7 de la orden).
44. **Adenda: banco, cuenta y logo en `GET /admin/empresas/{id}`.**
    - Salen del caso de uso de perfil de la empresa, a su nombre y sin motivo, porque es una lectura.
    - El número de cuenta se enmascara como en DEC-11 (`•••• 1234`) y nunca sale completo.
    - `logoUrl` es la URL firmada y temporal.
    - Solo los trae ese detalle; las respuestas de certificar, rechazar, suspender y reactivar no cambian.
45. **Todas las escrituras de G7 llevan `motivo`**, también los avisos, porque las declara `adminWrite`, como las de G3 a G6.
46. **M-023 agrega a la tabla de la orden** referencias a `empresa`, `reserva` y `administrador`, y dos CHECK: el motivo de 5 a 500 caracteres (§3.4) y "un ajuste anulado no puede estar liquidado" (`ck_ajuste_anulado_no_liquidado`), que es la segunda barrera de "uno liquidado no se anula". Las columnas y sus tipos son los de la orden.
47. **Cargo y abono se leen desde la empresa.** Un cargo descuenta del neto que se le paga; un abono lo suma. Ver consulta 12.
48. **El motivo del ajuste es el `motivo` del administrador**, el mismo que va a la bitácora (`crear_ajuste`). El cuerpo no trae otro campo de motivo. El de la anulación queda solo en la bitácora (`anular_ajuste`, con el valor anterior y el nuevo); la tabla no tiene columna para él.
49. **Qué ajustes entran en una liquidación.** `POST /admin/liquidaciones` sigue recibiendo `idsPago`. Liquida, en la misma transacción, todos los ajustes pendientes y sin anular de las empresas de esos pagos (bloqueados, para que nadie los anule a la vez). Si un pago no es liquidable, la liquidación es 409 y no se liquida ni pago ni ajuste. Cada ajuste deja `liquidar_ajuste` en la bitácora. La ruta conserva su capacidad (`finance_operations`) y no pide `motivo`, porque no es una ruta nueva del Anexo B. Ver consulta 11.
50. **El detalle de la liquidación** agrega `ajustes` (los liquidados) y `empresas`: por empresa, el neto de sus pagos, los cargos, los abonos y `totalCentavos` (neto − cargos + abonos). El total puede ser negativo.
51. **"La conciliación y los reportes los muestran aparte".** La conciliación del día agrega `ajustes`: los creados ese día en la zona del negocio, también los anulados, con su marca. No pasan por la pasarela ni cuentan en `revisados`. El reporte de ingresos agrega `ajustes` (cantidad y monto de cargos y de abonos sin anular, por fecha de creación) y no los suma a `totales`, que siguen siendo cobros. En CSV van en un bloque propio al final.
52. **`GET /admin/ajustes` también pide `finance_adjustments`**, porque el Anexo B dice `/admin/ajustes*`. Filtra por empresa, reserva, tipo, estado de liquidación, anulado y rango de creación, y viene paginada, de los más recientes a los más antiguos. No hay `GET /admin/ajustes/{id}`: la orden no lo pide.
53. **Validaciones al crear.** Empresa inexistente: `404 company_not_found`. Reserva inexistente: `404 booking_not_found`. Reserva de otra empresa: `400 booking_company_mismatch`. El monto va de 1 a 100.000.000 centavos, como el reembolso.
54. **Una empresa con ajustes no se borra** (§3.6): `ajuste_financiero` entra en su historial y la alternativa sigue siendo suspenderla.
55. **`poppins_api` tiene `delete` sobre `ajuste_financiero`, igual que sobre `pago`.** Que un ajuste no se borre lo asegura la API: no hay ruta ni repositorio que lo haga. La limpieza de las pruebas lo necesita en la base local.
56. **`reserva_reprogramada` no se puede silenciar.** Entra con los avisos que el hogar no configura (como `aviso_administrador`), porque un cambio de fecha y hora tiene que llegar. Antes, en G6, se silenciaba con la preferencia de `reserva_confirmada`. La lista de preferencias del hogar no cambia.
57. **Adenda de G8: leer el personal pasa a `view_accounts`** (superadmin, operaciones y soporte). Esto cambia la decisión 21: finanzas recibe 403 en las dos lecturas. Las escrituras siguen en `manage_staff`.
58. **`idsEmpresa` en la liquidación (consulta 11).** `POST /admin/liquidaciones` acepta `idsPago`, `idsEmpresa` o los dos; sin ninguno, 400. Las empresas de `idsEmpresa` suman sus ajustes pendientes aunque no tengan pagos en esa liquidación, y salen en `empresas` con `pagos: 0`. Una empresa que no existe es `404 company_not_found` y no se liquida nada. `idsPago` pasa de obligatorio a opcional, lo que no rompe a ningún cliente que ya lo envía.
59. **Total negativo (consulta 12).** Se devuelve tal cual en `empresas[].totalCentavos`, la liquidación sigue y el saldo se cobra fuera del sistema. El contrato lo dice en el resumen de la ruta y en la descripción del campo.
60. **El texto de niveles del contrato se prueba.** `tests/unit/interfaces/openapi-levels.test.ts` compara, en cada ruta del administrador, los niveles que dice el resumen del contrato con los que exige la ruta. Solo encontró las dos de la adenda (`GET /admin/empresas` y `/admin/empresas/{id}`). Las lecturas de empresas dicen ahora "view_companies: los cuatro niveles".
61. **Cómo prueba PB-51 el 2xx.** Los niveles esperados están escritos a mano en la prueba, sacados del Anexo B y no de `ADMIN_CAPABILITIES`; así, si alguien cambia una capacidad, la prueba falla. A cada ruta se le cambia el controlador por uno que responde 200 y se le quitan los middlewares previos (límite de uso y subida). La autenticación, la autorización, la sesión activa y el motivo son los reales del router, así que el 2xx depende solo de la autorización. La prueba también comprueba que la tabla cubra exactamente las rutas nuevas de la orden que hay en el router: una ruta nueva sin fila en la tabla la hace fallar.

## Contrato (OpenAPI)

- **G1:** nuevo campo opcional `motivo` en los elementos de `GET /admin/bitacora`. No cambia ningún campo existente.
- **G2 (lo necesita José para M7):**
  - Rutas nuevas: `GET/POST /admin/sectores`, `GET/PATCH/DELETE /admin/sectores/{id}` y `GET /catalogo/sectores`.
  - Esquemas nuevos: `NuevoSector`, `CambioSector`, `MotivoAdministrador`, `SectorAdmin`, `PaginaSectores` y `Sectores`.
  - Respuestas: `Direccion` y `ZonaEmpresa` traen `idSector` (nulo si no hay vínculo).
  - Peticiones: `NuevaDireccion`, `NuevaZona` y las zonas del registro de empresa aceptan `idSector`. Con él, `sector` (dirección) y `zona` y `provincia` (zona) dejan de ser obligatorios. Sin él, siguen siéndolo.
- **G3 (para Alan, ORDEN-ALAN-WEB-5):**
  - Rutas nuevas: `POST /admin/cuentas/hogar`, `PATCH /admin/cuentas/hogar/{id}`; `GET` y `POST /admin/cuentas/hogar/{id}/direcciones`, `PATCH` y `DELETE .../direcciones/{idDireccion}`; lo mismo para `telefonos` (`{idTelefono}`); `GET .../metodos-pago` y `DELETE .../metodos-pago/{idMetodoPago}`.
  - Esquemas nuevos: `NuevoHogarAdmin`, `CambioHogarAdmin`, `HogarCreado`, `NuevaDireccionAdmin`, `CambioDireccionAdmin`, `NuevoTelefonoAdmin`, `CambioTelefonoAdmin`, `MetodoPagoAdmin` y `ListaMetodosPagoAdmin`.
  - `Cuenta` (detalle de `GET /admin/cuentas/{rol}/{id}`) trae, solo para hogares, `direcciones` y `telefonos` opcionales.
- **G4 (para Alan, ORDEN-ALAN-WEB-5):**
  - Rutas nuevas: `POST /admin/empresas`; `PATCH /admin/empresas/{id}`; `PUT .../logo` y `POST .../verificacion/documentos` (multipart con `motivo` como campo de texto); `GET` y `POST .../zonas`, `PATCH` y `DELETE .../zonas/{idZona}`; `GET .../servicios`, `PUT` y `DELETE .../servicios/{idCategoria}`; `GET .../servicios-adicionales`, `PUT` y `DELETE .../servicios-adicionales/{idServicioAdicional}`; `GET` y `POST .../cupos`, `PATCH` y `DELETE .../cupos/{idCupo}`; `GET` y `POST .../responsables`; `PATCH /admin/responsables/{id}`.
  - Esquemas nuevos: `NuevaEmpresaAdmin`, `EmpresaCreada`, `CambioEmpresaAdmin`, `NuevaZonaAdmin`, `CambioZonaAdmin`, `PrecioServicioAdmin`, `PrecioAdicionalAdmin`, `NuevoCupoAdmin`, `CambioCupoAdmin`, `InvitarResponsableAdmin`, `ResponsableInvitado` y `CambioResponsableAdmin`.
  - Las respuestas son las de la empresa (`PerfilEmpresa`, `ZonaEmpresa`, `ServicioEmpresa`, `AdicionalEmpresa`, `CupoEmpresa`, `PaginaCupos`, `Responsable`, `ListaResponsables`); `PATCH /admin/responsables/{id}` devuelve `Cuenta`.
  - Lecturas: todos los niveles (`view_companies`). Escrituras: superadmin y operaciones (`manage_companies`).
- **G5 (para Alan, ORDEN-ALAN-WEB-5):**
  - Rutas nuevas: `GET` y `POST /admin/empresas/{id}/personal`; `GET` y `PATCH /admin/personal/{id}`; `PUT /admin/personal/{id}/foto` y `POST /admin/personal/{id}/documentos` (multipart con `motivo` como campo de texto).
  - Esquemas nuevos: `NuevoPersonalAdmin` (el de la empresa sin `contrasena`, más `motivo`), `CambioPersonalAdmin` y `PersonalCreado` (`DetallePersonal` más `correoEnviado`).
  - Las demás respuestas son las de la empresa (`Personal`, `ListaPersonal`, `DetallePersonal`).
  - Lecturas: todos los niveles (`view_companies`). Escrituras: superadmin y operaciones (`manage_staff`).
- **G6 (para Alan, ORDEN-ALAN-WEB-5):**
  - Rutas nuevas:
    - `POST /admin/reservas`, con la cabecera `Idempotency-Key` obligatoria;
    - `PATCH /admin/reservas/{id}`;
    - `GET /admin/reservas/{id}/personal-sugerido`;
    - `POST /admin/reservas/{id}/asignar`, `/reasignar`, `/reprogramar` y `/resolver-revision`.
  - Esquemas nuevos:
    - peticiones: `NuevaReservaAdmin`, `AsignarPersonalAdmin`, `ReprogramarReservaAdmin`, `ResolverRevisionAdmin` (unión por `accion`) y `CambioReservaAdmin`;
    - respuestas: `ReservaAdminCreada` (`ReservaAdmin` más `sesionPago`), `PersonalSugeridoAdmin`, `ReservaAdminReprogramada` (más `personalRetirado`) y `ReservaAdminRevisada` (más `reembolsoCentavos`).
  - Las demás escrituras devuelven `ReservaAdmin`, el mismo detalle de `GET /admin/reservas/{id}`.
  - Cambio en una ruta existente: `POST /admin/reservas/{id}/cancelar` pide ahora un `motivo` de 5 a 500 caracteres (antes 3) y responde 400 sin él. La respuesta no cambia.
  - Lecturas: todos los niveles (`view_bookings`). Escrituras: superadmin y operaciones (`manage_bookings`).
  - Un aviso de reprogramación llegaba con `tipo: reserva_confirmada`; desde G8 llega con `tipo: reserva_reprogramada` (consulta 7).
- **G7 (para Alan, ORDEN-ALAN-WEB-5; los avisos, también para José):**
  - Rutas nuevas:
    - `POST /admin/tickets`, `POST /admin/tickets/{id}/reabrir` y `PATCH /admin/tickets/{id}`;
    - `POST /admin/incidencias`;
    - `POST /admin/notificaciones`, que responde `202`.
  - Esquemas nuevos:
    - peticiones: `NuevoTicketAdmin` (exactamente uno de `idUsuario` e `idResponsable`), `CambioTicketAdmin` (al menos uno de `tipo` y `prioridad`), `NuevaIncidenciaAdmin` y `AvisoAdmin` (`destino` con `idDestino`, o `rol` si el destino es `rol`); reabrir usa `MotivoAdministrador`;
    - respuestas: `AvisoAdminEnviado`. Las demás devuelven `TicketAdmin` e `IncidenciaAdmin`.
  - Cambios en rutas existentes:
    - `POST /admin/resenas/{id}/moderar` pide `motivo` (5 a 500) y responde 400 sin él. El esquema `ModerarResena` lo incluye.
    - `GET /notificaciones` puede traer `tipo: aviso_administrador`; su `mensaje` es `título: mensaje`.
    - Adenda: `EmpresaAdmin` (`GET /admin/empresas/{id}`) trae `banco`, `numeroCuentaEnmascarado` y `logoUrl` opcionales.
  - Niveles: tickets, incidencias y moderación, superadmin, operaciones y soporte (`support_operations`); avisos, los mismos (`send_notifications`).
- **G8 (para Alan, ORDEN-ALAN-WEB-5; el tipo de aviso, también para José):**
  - Rutas nuevas: `GET` y `POST /admin/ajustes` y `POST /admin/ajustes/{id}/anular`, todas de superadmin y finanzas (`finance_adjustments`).
  - Esquemas nuevos:
    - peticiones: `NuevoAjuste` (con `motivo`) y `ConsultaAjustes`; anular usa `MotivoAdministrador`;
    - respuestas: `AjusteFinanciero` y `PaginaAjustes`.
  - Campos nuevos opcionales en respuestas existentes:
    - `ResultadoLiquidacion` (`POST /admin/liquidaciones`) trae `ajustes` y `empresas`;
    - `Conciliacion` (`GET /admin/pagos/conciliacion`) trae `ajustes`;
    - `Reporte` de ingresos trae `ajustes` (`cargos` y `abonos`, con cantidad y monto).
    - El CSV de ingresos agrega al final un bloque `grupo,clave,cantidad,monto_centavos`.
  - `GET /notificaciones` puede traer `tipo: reserva_reprogramada`.
  - Adenda: `GET /admin/empresas/{id}/personal` y `GET /admin/personal/{id}` pasan de todos los niveles a superadmin, operaciones y soporte (`view_accounts`). Finanzas recibe 403.
- **G9 (para Alan):**
  - `Liquidacion` (`POST /admin/liquidaciones`): `idsPago` pasa a opcional y se agrega `idsEmpresa` opcional; hay que enviar al menos uno. Responde 404 si una empresa de `idsEmpresa` no existe.
  - `ResultadoLiquidacion`: `empresas[].totalCentavos` puede ser negativo.
  - Solo cambian textos: `GET /admin/empresas` y `GET /admin/empresas/{id}` dicen `view_companies` (los cuatro niveles), que es lo que la ruta ya exigía.

## Pruebas (base local, Supabase CLI)

| Gate | tsc | eslint | Unitarias | API | Arquitectura | Seguridad | Concurrencia | Integración | Total |
|---|---|---|---|---|---|---|---|---|---|
| G0 (línea base) | limpio | limpio | — | — | — | — | — | — | 578 pasan, 1 omitida, 1 falla (120 archivos) |
| G1 | limpio | limpio | 327 | 27 | 14 | 16 | 3 | 198 + 1 omitida | 585 pasan, 1 omitida, 0 fallan (122 archivos) |
| G2 | limpio | limpio | 331 | 27 | 14 | 16 | 3 | 200 + 1 omitida | 591 pasan, 1 omitida, 0 fallan (124 archivos) |
| G3 | limpio | limpio | 328 | 30 | 14 | 16 | 3 | 202 + 1 omitida | 593 pasan, 1 omitida, 0 fallan (125 archivos) |
| G4 | limpio | limpio | 328 | 30 | 14 | 16 | 3 | 205 + 1 omitida | 596 pasan, 1 omitida, 0 fallan (126 archivos) |
| G5 | limpio | limpio | 328 | 30 | 14 | 16 | 3 | 206 + 1 omitida | 597 pasan, 1 omitida, 0 fallan (127 archivos) |
| G6 | limpio | limpio | 328 | 30 | 14 | 18 | 3 | 210 + 1 omitida | 603 pasan, 1 omitida, 0 fallan (129 archivos) |
| G7 | limpio | limpio | 328 | 32 | 14 | 18 | 3 | 214 + 1 omitida | 609 pasan, 1 omitida, 0 fallan (131 archivos) |
| G8 | limpio | limpio | 331 | 32 | 14 | 20 | 3 | 216 + 1 omitida | 616 pasan, 1 omitida, 0 fallan (134 archivos) |
| G9 | limpio | limpio | 333 | 32 | 14 | 23 | 3 | 217 + 1 omitida | 622 pasan, 1 omitida, 0 fallan (136 archivos) |

En G2 la batería se corrió por partes (unitarias, API, arquitectura, seguridad y concurrencia; después la integración en tres tandas), porque las corridas largas en segundo plano se cortaban. Las cuentas por carpeta salen de los reportes JSON de cada parte.

**Corrección de las unitarias de G1 y G2.** Las cifras de esas dos filas incluyen las 3 pruebas de `tests/unit/db/demo-seed.test.ts`, que está en `.gitignore` y no viene en un clone. En un clone limpio dan 324 (G1) y 328 (G2), y los totales, 582 y 588. Desde G3 las cifras ya no cuentan ese archivo.

## Consultas para Randy

1. Confirmar que las migraciones de BACKEND-2 (M-000b, M-012 a M-020) están aplicadas en "Database".
2. **G2.3, lista de sectores:** resuelta (ver Checkpoints).
3. **G3.3, borrar una dirección usada en reservas.** `direccion` no tiene columna de estado y `reserva` no la referencia: guarda su propia copia (`direccion_calle`, `direccion_sector`, `direccion_ciudad`), así que borrarla no cambia ninguna reserva. **Decisión de Randy (10-dic):** se queda el borrado físico, sin migración.
4. **G3.1, correo que no sale.** Si Auth no puede enviar el correo para fijar la contraseña, la cuenta queda creada y la respuesta trae `correoEnviado: false`; la persona usa "olvidé mi contraseña". **Decisión de Randy (10-dic):** no se agrega ruta de reenvío.
5. **G6, D-2: cobro directo con el método guardado.** **Decisión de Randy (11-dic):** se deja así. La pasarela (el puerto y el simulador) solo cobra a través de su página alojada. Con un método guardado se abre la sesión con su token, pero la confirmación llega por la notificación firmada. Si la pasarela real permite cobrar un token sin la página (cobro iniciado por el comercio), hace falta agregar esa operación al puerto. Mientras tanto la reserva del administrador queda `agendada` hasta que se complete el pago, igual que la del hogar (decisión 24).
6. **G6, D-3: "vuelve a `agendada`".** Se dejó `confirmada` sin personal (decisión 28), porque `agendada` es "sin pagar" y el worker la cancelaría al vencer la retención. **Decisión de Randy (11-dic):** confirmada.
7. **G6, aviso de reprogramación.** `tipo_evento_notificacion` no tiene un tipo `reserva_reprogramada`, y agregarlo exige una migración (en esta orden solo se permite M-023, en G8). El aviso se guarda y se envía como `reserva_confirmada`, con el título "Reserva reprogramada", y el hogar lo silencia con esa misma preferencia. **Decisión de Randy (11-dic):** `reserva_reprogramada` se agrega al enum en M-023 (G8); mientras tanto sigue como `reserva_confirmada`. **Hecho en G8:** M-023 agrega el valor y el aviso se guarda con él (decisión 56).
8. **G6, notas internas.** `reserva` no tiene columna para notas internas: solo `notas` (las instrucciones del hogar) y `notas_cierre` (las del personal). No se inventó dónde guardarlas, y agregar la columna sería una migración. `PATCH /admin/reservas/{id}` edita solo `instrucciones`. **Decisión de Randy (11-dic):** sin columna nueva por ahora.
9. **G7, asunto del ticket.** `ticket_soporte` no tiene columna `asunto`. Se guarda al principio del primer mensaje, separado por una línea en blanco (decisión 37), y el portal lo ve en el hilo. **Decisión de Randy (11-dic):** se deja como está.
10. **G7, título del aviso.** `notificacion` solo tiene `mensaje`. La bandeja guarda `título: mensaje`, y el push lleva el título aparte (decisión 42); esto vale para todos los avisos, no solo los de G7. **Decisión de Randy (11-dic):** se deja como está.
11. **G8, ajustes de una empresa sin pagos por liquidar.** La liquidación recibe `idsPago` y toma los ajustes de las empresas de esos pagos (decisión 49). Por eso, un ajuste de una empresa que no tiene pagos por liquidar espera hasta su próxima liquidación con algún pago, y un abono a una empresa que ya no recibe reservas no se liquida nunca. ¿Basta así, o se agrega a `POST /admin/liquidaciones` un campo opcional `idsEmpresa` para liquidar solo los ajustes de esas empresas? **Decisión de Randy (11-dic):** sí; hecho en G9 (decisión 58).
12. **G8, cargo y abono.** Se leyeron desde la empresa: un cargo descuenta de lo que se le paga y un abono lo suma (decisión 47). Si los cargos superan el neto de los pagos, el total de la empresa en esa liquidación sale negativo y el sistema no lo pasa a la siguiente: queda en el detalle de la respuesta y en los ajustes liquidados. ¿Es la lectura correcta, y cómo se cobra un saldo negativo? **Decisión de Randy (11-dic):** la lectura es correcta; un total negativo se devuelve tal cual, la liquidación sigue y el saldo se cobra fuera del sistema (decisión 59).

### Huecos que dejó el portal (para otra orden)

Son pendientes del portal que quedaron fuera de esta orden; ninguno se tocó aquí.

13. **Notificaciones sin `idReserva` ni `idTicket`.** `GET /notificaciones` trae `tipo` y `mensaje`, pero no el recurso al que se refiere. El push sí lleva `idReserva` en los eventos de reserva (DC-13). Sin ese dato, la bandeja del portal no puede abrir la reserva o el ticket desde el aviso.
14. **`GET /admin/categorias` sin filtro ni paginación.** Devuelve todas las categorías de una vez. Hoy son pocas; si crecen, el portal necesitará `activa`, `q` y paginación como las demás listas.
15. **Pagos sin categoría.** `GET /admin/pagos` y su detalle no traen la categoría de la reserva, aunque el reporte de ingresos agrupa por ella. El portal no puede filtrar ni mostrar los pagos por categoría.
16. **`PUT /empresa/servicios/{id}` acepta una categoría retirada.** Una empresa (o el administrador a su nombre) puede ponerle precio a una categoría inactiva. Falta decidir si debe responder 409.
17. **No hay URL pública de la política.** El consentimiento guarda `versionPolitica`, pero ninguna ruta pública sirve el texto de esa versión para enlazarlo desde el registro y desde el aviso `consent_required`.

## Lista de sectores aprobada (G2.3)

Randy la aprobó y la aplicó en "Database" el 10-dic con `npm run sectors-from-text -- --apply`. Son 20 sectores, que enlazan 78 zonas y 108 direcciones. Las dos direcciones de "Los Frailes" quedaron sin sector a propósito: su ciudad apunta a otra provincia.

| Sector | Provincia | Zonas | Direcciones |
|---|---|---|---|
| Arroyo Hondo | Distrito Nacional | 3 | 10 |
| Bella Vista | Distrito Nacional | 7 | 7 |
| Ensanche Julieta | Distrito Nacional | 4 | 5 |
| Evaristo Morales | Distrito Nacional | 6 | 5 |
| Gazcue | Distrito Nacional | 6 | 9 |
| La Esperilla | Distrito Nacional | 6 | 5 |
| Los Cacicazgos | Distrito Nacional | 4 | 9 |
| Mirador Sur | Distrito Nacional | 4 | 5 |
| Naco | Distrito Nacional | 8 | 10 |
| Piantini | Distrito Nacional | 8 | 4 |
| Serrallés | Distrito Nacional | 4 | 5 |
| Zona Colonial | Distrito Nacional | 3 | 5 |
| Cerros de Gurabo | Santiago | 2 | 4 |
| Los Jardines Metropolitanos | Santiago | 2 | 4 |
| Reparto del Este | Santiago | 1 | 4 |
| Villa Olga | Santiago | 1 | 4 |
| Alma Rosa I | Santo Domingo | 3 | 6 |
| Ensanche Ozama | Santo Domingo | 3 | 3 |
| Los Frailes | Santo Domingo | 1 | 0 |
| Los Mina | Santo Domingo | 2 | 4 |

## Aviso para Alan y José

El contrato de esta orden está en `docs/openapi.yaml`. Cópienlo a sus repositorios cuando se publique el backend, es decir, después de que Randy aplique M-021, M-022, `aviso_administrador` y M-023 en "Database". La sección "Contrato (OpenAPI)" lista los cambios de cada gate.

**Alan (backoffice, ORDEN-ALAN-WEB-5):**
- Hay rutas nuevas de administrador para sectores, hogares, empresas, personal, reservas, tickets, incidencias, avisos y ajustes.
- Toda escritura nueva pide `motivo` (5 a 500 caracteres) en el cuerpo y `aal2`; en las subidas, `motivo` va como campo de texto del multipart.
- Cuatro rutas que ya usan cambiaron:
  - `POST /admin/reservas/{id}/cancelar` pide un motivo de al menos 5 caracteres;
  - `POST /admin/resenas/{id}/moderar` pide `motivo`;
  - `GET /admin/empresas/{id}/personal` y `GET /admin/personal/{id}` ya no las ve finanzas;
  - `POST /admin/liquidaciones` acepta `idsEmpresa` y su respuesta trae `ajustes` y `empresas`.
- Las capacidades de `GET /yo` deciden qué botones mostrar. La matriz de PB-51 es la referencia de qué nivel puede hacer qué.

**José (app, ORDEN-JOSE-MOVIL-2):**
- Para el selector de sectores (M7) usen `GET /catalogo/sectores?provincia&q`. Envíen `idSector` en las direcciones del hogar; el texto se sigue aceptando por ahora (D-4).
- La bandeja y el push pueden traer dos tipos nuevos:
  - `aviso_administrador`: el mensaje de la bandeja es `título: mensaje`;
  - `reserva_reprogramada`: lleva `idReserva` en el push y el hogar no lo puede silenciar.
- Si la app enumera los tipos de aviso, agreguen estos dos.
