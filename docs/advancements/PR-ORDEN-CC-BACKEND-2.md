# PR a `dev` — ORDEN-CC-BACKEND-2 (B0 a B6)

## Qué incluye
- **B1** pruebas fuera de producción (base local de Supabase, registro de esquema, limpieza única, refresco de demo).
- **B2** catálogo (códigos, estados, ofertas activas, nombres congelados).
- **B3** permisos por nivel de administrador, filtros, búsqueda `q` y orden en las listas.
- **B4** reasignar sin exigir la recepción; suspender empresa (`politicaReservas`: `cancelar` o `mantener`) y personal (`forzar`); reservas atrasadas con `requiere_revision`; recálculo y aviso de SLA.
- **B5** motivo del reporte de reseñas, foto del personal, cupos solapados (`slot_overlap`) con `advertencia`, normalización de sectores, cuenta bancaria cifrada y enmascarada, teléfonos del hogar (máx. 5), `estadoDisponibilidad` y `observacionesVerificacion` en `GET /yo`, `empresa` en `GET /hogar/pagos`, reseñas públicas, política de privacidad versionada (`consent_required`), filtros de `GET /empresa/reservas`.
- **Retirado:** `POST /personal/documentos` (DEC-10); la empresa reenvía con `POST /empresa/personal/{id}/documentos`.
- Todo campo nuevo de respuesta es opcional (regla 3). `GET /empresa/perfil` deja de devolver `numeroCuenta` y devuelve `numeroCuentaEnmascarado`.

## Migraciones, en este orden en el proyecto principal
M-000b, M-012, M-013, M-014, M-015, M-016, M-017, M-018, M-019, M-020 (cada una con su reversa en `db/migrations/reverse/`). Solo con la orden expresa de Randy.

## Para Randy
1. Antes de M-018: consulta de solapes de cupos (la migración falla si existen). Antes de M-019: tickets sin autor o con dos autores y verificaciones pendientes duplicadas.
2. Después de desplegar: `npm run encrypt-bank-accounts -- --dry-run` y luego sin `--dry-run` (usa `ENCRYPTION_KEY`).
3. Variable nueva opcional `PRIVACY_POLICY_VERSION` (por defecto `1.0`). Subirla obliga a re-aceptar a hogares, personal y responsables que aceptaron una anterior.
4. Activar Leaked password protection en el panel (`docs/supabase-setup.md`).

## Para Alan y José
Copiar el contrato nuevo (`docs/openapi.yaml`) y actualizar `contrato/ORIGEN.md` con el commit de este PR.

## Pruebas
Ver `docs/advancements/TESTS-PERFORMED.md` (PB-09 a PB-30). `tsc` limpio; `eslint` solo reporta dos errores previos (`no-useless-assignment`); en la base local reiniciada falla `PR-73-001` (Realtime acepta canales públicos), problema del entorno.
