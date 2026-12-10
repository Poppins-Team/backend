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
- [x] **G2.** Sectores (PB-33, PB-34, PB-35), salvo la aplicación de G2.3.
  - La migración M-022: tabla `sector` y `id_sector` en `zona_empresa` y `direccion`.
  - Las rutas `GET/POST /admin/sectores`, `GET/PATCH/DELETE /admin/sectores/{id}` y la pública `GET /catalogo/sectores`.
  - `idSector` opcional en las direcciones del hogar, en las zonas de la empresa y en el registro de empresa.
  - La comparación une la zona y la dirección por `id_sector` cuando ambas lo tienen; si no, sigue con el texto normalizado.
  - El script `npm run sectors-from-text`: `--propose` (solo lectura) y `--apply <csv> --confirm` (transaccional).
- [ ] **G2.3.** Detenido: falta que Randy apruebe la lista de sectores (ver "Consultas para Randy").
- [ ] **G3 a G9.** Pendientes.

## Migraciones, en orden de aplicación

Solo con la orden expresa de Randy. Cada una tiene su reversa en `db/migrations/reverse/`.

1. `M-021_created_by_admin.sql` (en la orden: `M-021_creado_por_administrador.sql`). Agrega `creado_por_administrador` en `usuario`, `empresa`, `responsable_empresa`, `personal`, `reserva`, `ticket_soporte` e `incidencia`, y `bitacora_auditoria.motivo` (5 a 500 caracteres).
   **Se aplica antes de publicar el backend:** `GET /admin/bitacora` ya lee la columna `motivo`.
2. `M-022_sector.sql`. Crea `sector` (nombre y provincia únicos sin distinguir mayúsculas ni espacios, RLS y permisos para `poppins_api`) y agrega `id_sector` (nulo) en `zona_empresa` y `direccion`.
   **Se aplica antes de publicar el backend:** las consultas de direcciones, zonas y comparación ya leen `id_sector`. Después, el paso G2.3 con la lista aprobada.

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

## Contrato (OpenAPI)

- **G1:** nuevo campo opcional `motivo` en los elementos de `GET /admin/bitacora`. No cambia ningún campo existente.
- **G2 (lo necesita José para M7):**
  - Rutas nuevas: `GET/POST /admin/sectores`, `GET/PATCH/DELETE /admin/sectores/{id}` y `GET /catalogo/sectores`.
  - Esquemas nuevos: `NuevoSector`, `CambioSector`, `MotivoAdministrador`, `SectorAdmin`, `PaginaSectores` y `Sectores`.
  - Respuestas: `Direccion` y `ZonaEmpresa` traen `idSector` (nulo si no hay vínculo).
  - Peticiones: `NuevaDireccion`, `NuevaZona` y las zonas del registro de empresa aceptan `idSector`. Con él, `sector` (dirección) y `zona` y `provincia` (zona) dejan de ser obligatorios. Sin él, siguen siéndolo.

## Pruebas (base local, Supabase CLI)

| Gate | tsc | eslint | Unitarias | API | Arquitectura | Seguridad | Concurrencia | Integración | Total |
|---|---|---|---|---|---|---|---|---|---|
| G0 (línea base) | limpio | limpio | — | — | — | — | — | — | 578 pasan, 1 omitida, 1 falla (120 archivos) |
| G1 | limpio | limpio | 327 | 27 | 14 | 16 | 3 | 198 + 1 omitida | 585 pasan, 1 omitida, 0 fallan (122 archivos) |
| G2 | limpio | limpio | 331 | 27 | 14 | 16 | 3 | 200 + 1 omitida | 591 pasan, 1 omitida, 0 fallan (124 archivos) |

En G2 la batería se corrió por partes (unitarias, API, arquitectura, seguridad y concurrencia; después la integración en tres tandas), porque las corridas largas en segundo plano se cortaban. Las cuentas por carpeta salen de los reportes JSON de cada parte.

## Consultas para Randy

1. Confirmar que las migraciones de BACKEND-2 (M-000b, M-012 a M-020) están aplicadas en "Database".
2. **G2.3, lista de sectores.** Después de aplicar M-022:
   1. `npm run sectors-from-text -- --propose --out tmp/sectores-propuesta.csv` (solo lee). El CSV trae una fila por sector propuesto, con los textos que agrupa y cuántas zonas y direcciones usan cada uno.
   2. Revisar y corregir el CSV: se pueden cambiar `nombre` y `provincia`, o borrar filas. La columna `normalizado` no se toca, porque con ella se vinculan las zonas y direcciones. La columna `revisar` marca los grupos dudosos.
   3. `npm run sectors-from-text -- --apply tmp/sectores-propuesta.csv` muestra lo que haría sin cambiar nada; con `--confirm` lo aplica en una transacción.
   - Con los datos de demostración de la base local salen 19 sectores (12 en Distrito Nacional, 3 en Santo Domingo y 4 en Santiago) y ningún texto sin sector.
