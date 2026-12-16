# Mandato Arquitectónico y Reglas de Dominio

## Matriz de Mandato por Capa

| Capa | Puede importar | No puede importar | Acceso a datos |
|---|---|---|---|
| `interfaces/http` | contratos de `application` y `application/use-cases.ts`, `shared`, sus `schemas`; `domain` solo tipos | `infrastructure`, `composition`, `pg`, `@supabase/*` | Ninguno |
| `application` | `domain`, `shared`, contratos de otros módulos | `infrastructure`, `interfaces`, `express`, `pg`, `@supabase/*`, repositorios de otro módulo | Solo por puertos inyectados de su módulo |
| `domain` | `shared` | todo lo demás | Ninguno: define las interfaces |
| `infrastructure` | `domain`, `shared`, `pg`, `@supabase/*`, SDK | `application`, `interfaces` | Directo: única capa que lo tiene |
| `composition` | todo | — | Instancia y entrega |
| `worker.ts` | `composition`, `application` | `infrastructure` directa | A través de casos de uso |

## Mandatos LE / I / L
- **LE (Lectura y Escritura):** Permite realizar consultas (`SELECT`) y modificaciones (`INSERT`, `UPDATE`, `DELETE`) sobre las tablas asignadas al módulo dueño.
- **I (Inserción):** Permite exclusivamente registrar eventos o registros nuevos (como en la bitácora de auditoría).
- **L (Lectura):** Permite consultar tablas de otros módulos de forma acotada y segura.

## 5 Reglas Fundamentales del Mandato
1. Cada tabla tiene un solo módulo dueño; solo sus repositorios LE o I escriben en ella.
2. Un caso de uso que necesita datos de otro módulo llama al `contract.ts` de ese módulo, nunca a su repositorio.
3. Las lecturas que cruzan muchas tablas usan repositorios L del módulo que las consume.
4. Las operaciones atómicas sobre varias tablas pasan por la Unidad de Trabajo; los repositorios no abren transacciones.
5. El SQL solo existe en `src/infrastructure/repositories/**`, siempre parametrizado.

## Mapa de Dueños de Tablas
El mapa completo de dueños de tablas se encuentra definido en code en `src/composition/table-owners.ts`. Resumen por módulo:
- **identidad:** `usuario`, `telefono_usuario`, `direccion`, `responsable_empresa`, `personal`, `telefono_personal`, `administrador`, `interno.consentimiento`
- **catalogo:** `empresa`, `zona_empresa`, `categoria_servicio`, `servicio_adicional`, `servicio_empresa`, `empresa_servicio_adicional`, `cupo`, `personal_categoria`, `horario_personal`
- **reservas:** `reserva`, `reserva_servicio_adicional`, `evidencia_reserva`, `interno.idempotencia`
- **pagos:** `pago`, `metodo_pago`, `interno.intento_pago`, `interno.pasarela_simulada`
- **seguimiento:** `seguimiento`
- **resenas:** `resena`, `resena_etiqueta`
- **soporte:** `incidencia`, `ticket_soporte`, `mensaje_ticket`
- **notificaciones:** `notificacion`, `preferencia_notificacion`
- **administracion:** `verificacion_empresa`, `documento_verificacion_empresa`, `verificacion_personal`, `documento_verificacion_personal`
- **auditoria:** `bitacora_auditoria` (**I**), `interno.outbox` (se inserta desde cualquier caso de uso por el puerto `RegistroEventos`; solo el worker la marca, salvo el reencolado manual de un reembolso agotado por `OutboxRequeue`, BE-017)
- **operacion_empresa**, **reportes:** sin tablas propias; solo repositorios **L** y contratos.

`empresa.calificacion_promedio` y `empresa.total_resenas` los escribe solo el trigger de la base. `cupo.cupos_ocupados`
solo lo cambian `ocupar()` / `liberar()` del repositorio de cupos de `catalogo`, llamados desde `reservas` por el contrato de `catalogo`.

## Cómo declara su mandato un repositorio

Cada implementación vive en `src/infrastructure/repositories/<modulo>/<nombre>.pg.ts`, donde `<modulo>` es uno de los
módulos de `MODULOS` (`src/composition/table-owners.ts`), y declara su mandato con una constante exportada:

```ts
import type { Mandato } from '../../../shared/mandate.js';
export const MANDATO: Mandato = 'I';
```

Sin esa línea, la prueba PR-11-006 falla.

## Regla de dependency-cruiser → métrica

| Regla de `.dependency-cruiser.cjs` | Métrica | Qué impide |
|---|---|---|
| `no-unresolved` | A1 | imports que no se resuelven (sin esto, las demás reglas no se pueden evaluar) |
| `no-circular` | A1 | dependencias circulares |
| `A1-interfaces-no-infrastructure` | A1 | `interfaces` → `infrastructure` o `composition` |
| `A1-interfaces-domain-types-only` | A1 | `interfaces` → `domain` salvo `import type` |
| `A1-interfaces-application-contracts-only` | A1 | `interfaces` → `application` salvo `contract.ts` y `use-cases.ts` |
| `A1-application-layers` | A1 | `application` → `infrastructure`, `interfaces`, `composition`, `config` |
| `A1-application-no-frameworks` | A1 | `application` → `express`, `pg`, `@supabase/*` |
| `A1-pure-domain` | A1 | `domain` → cualquier cosa fuera de `domain` y `shared` (incluidos paquetes npm y módulos `node:`) |
| `A1-pure-shared` | A1 | `shared` → cualquier cosa salvo `shared` y módulos `node:` |
| `A1-infrastructure-layers` | A1 | `infrastructure` → `application`, `interfaces`, `composition` |
| `A1-config-layers` | A1 | `config` → otras capas de `src/` salvo `shared` |
| `A1-worker-no-infrastructure` | A1 | `worker.ts` → `infrastructure` o `interfaces` |
| `A2-pg-supabase-infrastructure-only` | A2 | `pg` / `@supabase/*` fuera de `infrastructure` |
| `A6-application-contracts-between-modules` | A6 | `application/<m>` → otro módulo de aplicación salvo su `contract.ts` |
| `A6-use-cases-contracts-only` | A6 | `application/use-cases.ts` → algo que no sea un `contract.ts` |
| `A6-no-foreign-repositories` | A6 | `application/<m>` → `domain/<otro>/repositories/` |

Las pruebas PR-11-001 a PR-11-003 (`tests/architecture/layers.test.ts`) corren estas reglas sobre `src/` y plantan
violaciones a propósito para demostrar que se detectan.

## Verificación de A3–A5
Las métricas A3, A4 y A5 se verifican mediante análisis estático y pruebas automatizadas en `tests/architecture/sql-mandate.test.ts`, asegurando que:
- Cada tabla tenga un único dueño claro (A3).
- Se respete estrictamente el mandato LE/I/L (A4).
- No exista código SQL fuera de la capa de repositorios de infraestructura (`src/infrastructure/repositories/**`) (A5).
