# BE-018: comisión en la lista de empresas del administrador

Texto para el PR a `dev`. Claude no hace push ni abre PRs.

Rama `feature/empresa-ajuste` (desde `dev` 5026f59), en lugar de la `feature/be-018-comision-lista` que nombra la orden. Código, contrato y pruebas en 93acb53; esta nota y el registro de pruebas en el commit siguiente.

## Cambio

| Endpoint | Lo nuevo | Permiso |
|---|---|---|
| GET /admin/empresas | `elementos[].tasaComision`: `number` o `null` (porcentaje propio de la empresa; `null` = comisión general) | view_companies (los cuatro niveles), aal2 |

- Es aditivo. No cambian los filtros, el orden ni la paginación. Sin migraciones: usa la columna `empresa.tasa_comision`.
- El detalle `GET /admin/empresas/{id}` devuelve `tasaComision` con el mismo valor. Ahora lo hereda del resumen (una sola lectura y una sola clave en el esquema).
- `docs/openapi.yaml` regenerado: el esquema de la lista gana `tasaComision`; en el del detalle la clave solo cambia de posición.
- Portal (M08): copiar el contrato nuevo (`contrato/openapi.yaml` y `npm run contrato:tipos`) y agregar la columna «Comisión».

## Pruebas (base local, Supabase CLI)

- Nuevas (CP12.6): PR-126-001 (el esquema de la lista exige número o `null`) y PR-126-002 (empresa con 12.5 y empresa sin tasa; la lista coincide con el detalle).
- `npm run verify`: **461 de 461**, con tsc, eslint, secretos (S17) y las filas A y S en OK. `npm run depcruise` sin violaciones (380 módulos).
- Batería completa sin carga: **721 de 722 pasan y 1 omitida** (PR-13-017, por la guarda DEC-14: solo corre contra una base que no sea local).
- En la primera corrida fallaron dos pruebas que no tocan este cambio; las dos pasaron al repetirlas:
  - PR-73-001 (Realtime): la Supabase local tenía desactivado "solo canales privados". Se reaplicó con `npm run test:base-local`.
  - PR-11-002 (capas): `dependency-cruiser` no devolvió JSON mientras corrían tres procesos a la vez.
- No se corrieron las pruebas de carga ni `verify --full`.

## Para revisar

`BE-018` ya estaba en uso como etiqueta de requisito: PR-135-004 (BACKEND-2, `GET /hogar/pagos` y reseñas públicas) lleva `[BE-018, BE-019]`. Por eso la matriz de `TESTS-PERFORMED.md` muestra las tres pruebas juntas en la fila `BE-018`. No se renombró nada.
