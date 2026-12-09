# ORDEN-CC-BACKEND-3: gestión total del backoffice, sectores y reprogramación

Texto para el PR a `dev`. Claude no hace push ni abre PRs: cada bloque queda en su rama local, con un commit por gate, para que Randy lo suba.

## Ramas (desde `main` con #26 a #30)

| Rama | Gates |
|---|---|
| `feature/backoffice-management-base` | G0, G1 |
| `feature/backoffice-sectors` (sale de la anterior) | G2 |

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
- [ ] **G2.** Sectores. Se detiene en G2.3 hasta que Randy apruebe la lista de sectores.
- [ ] **G3 a G9.** Pendientes.

## Migraciones, en orden de aplicación

Solo con la orden expresa de Randy. Cada una tiene su reversa en `db/migrations/reverse/`.

1. `M-021_created_by_admin.sql` (en la orden: `M-021_creado_por_administrador.sql`). Agrega `creado_por_administrador` en `usuario`, `empresa`, `responsable_empresa`, `personal`, `reserva`, `ticket_soporte` e `incidencia`, y `bitacora_auditoria.motivo` (5 a 500 caracteres).
   **Se aplica antes de publicar el backend:** `GET /admin/bitacora` ya lee la columna `motivo`.

## Decisiones tomadas (para revisión de Randy)

1. **El motivo va en una columna nueva de la bitácora.** La bitácora no tenía dónde guardarlo: el motivo de las acciones anteriores solo llegaba al log. Se agregó `motivo` en la misma M-021. `GET /admin/bitacora` lo devuelve como campo opcional `motivo`.
2. **`motivo` viaja en el cuerpo, también en `DELETE` y en los multipart** (como campo de texto). El middleware lo valida y lo quita del cuerpo antes del controlador. Así cada ruta del administrador reutiliza el esquema estricto de la empresa o del hogar (§3.1).
3. **Toda escritura `adminWrite` es sensible.** Antes de atenderla se consulta la sesión en Auth.
4. **La regla de borrado cubre las entidades nuevas.** Hoy cubre `empresa` y en G2 se suma `sector`.
   - Las cuentas siguen con su regla: con historial se anonimizan (D-22).
   - Las zonas y los cupos de una empresa conservan sus códigos propios (`zone_has_staff`, `slot_has_bookings`), porque el administrador usa los mismos casos de uso que la empresa.
5. **Los nombres de archivo y el código están en inglés.** Por ejemplo `M-021_created_by_admin.sql` o `deletionVerdict` (en la orden, `puedeBorrarse`). Las tablas y columnas conservan los nombres del ER.

## Contrato (OpenAPI)

- **G1:** nuevo campo opcional `motivo` en los elementos de `GET /admin/bitacora`. No cambia ningún campo existente.

## Pruebas (base local, Supabase CLI)

| Gate | tsc | eslint | Unitarias | API | Arquitectura | Seguridad | Concurrencia | Integración | Total |
|---|---|---|---|---|---|---|---|---|---|
| G0 (línea base) | limpio | limpio | — | — | — | — | — | — | 578 pasan, 1 omitida, 1 falla (120 archivos) |
| G1 | limpio | limpio | 327 | 27 | 14 | 16 | 3 | 198 + 1 omitida | 585 pasan, 1 omitida, 0 fallan (122 archivos) |

## Consultas para Randy

1. Confirmar que las migraciones de BACKEND-2 (M-000b, M-012 a M-020) están aplicadas en "Database".
