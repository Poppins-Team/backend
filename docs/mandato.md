# Mandato Arquitectónico y Reglas de Dominio

## Matriz de Mandato por Capa

| Capa | Puede importar | No puede importar | Acceso a datos |
|---|---|---|---|
| `interfaces/http` | contratos de `aplicacion` y `aplicacion/casos-de-uso.ts`, `compartido`, sus `esquemas`; `dominio` solo tipos | `infraestructura`, `composicion`, `pg`, `@supabase/*` | Ninguno |
| `aplicacion` | `dominio`, `compartido`, contratos de otros módulos | `infraestructura`, `interfaces`, `express`, `pg`, `@supabase/*`, repositorios de otro módulo | Solo por puertos inyectados de su módulo |
| `dominio` | `compartido` | todo lo demás | Ninguno: define las interfaces |
| `infraestructura` | `dominio`, `compartido`, `pg`, `@supabase/*`, SDK | `aplicacion`, `interfaces` | Directo: única capa que lo tiene |
| `composicion` | todo | — | Instancia y entrega |
| `worker.ts` | `composicion`, `aplicacion` | `infraestructura` directa | A través de casos de uso |

## Mandatos LE / I / L
- **LE (Lectura y Escritura):** Permite realizar consultas (`SELECT`) y modificaciones (`INSERT`, `UPDATE`, `DELETE`) sobre las tablas asignadas al módulo dueño.
- **I (Inserción):** Permite exclusivamente registrar eventos o registros nuevos (como en la bitácora de auditoría).
- **L (Lectura):** Permite consultar tablas de otros módulos de forma acotada y segura.

## 5 Reglas Fundamentales del Mandato
1. Cada tabla tiene un solo módulo dueño; solo sus repositorios LE o I escriben en ella.
2. Un caso de uso que necesita datos de otro módulo llama al `contrato.ts` de ese módulo, nunca a su repositorio.
3. Las lecturas que cruzan muchas tablas usan repositorios L del módulo que las consume.
4. Las operaciones atómicas sobre varias tablas pasan por la Unidad de Trabajo; los repositorios no abren transacciones.
5. El SQL solo existe en `src/infraestructura/repositorios/**`, siempre parametrizado.

## Mapa de Dueños de Tablas
El mapa completo de dueños de tablas se encuentra definido en code en `src/composicion/duenos-tablas.ts`. Resumen por módulo:
- **identidad:** `usuario`, `telefono_usuario`, `direccion`, `responsable_empresa`, `personal`, `telefono_personal`, `administrador`, `interno.consentimiento`
- **catalogo:** `empresa`, `zona_empresa`, `categoria_servicio`, `servicio_adicional`, `servicio_empresa`, `empresa_servicio_adicional`, `cupo`, `personal_categoria`, `horario_personal`
- **reservas:** `reserva`, `reserva_servicio_adicional`, `evidencia_reserva`, `interno.idempotencia`
- **pagos:** `pago`, `metodo_pago`, `interno.intento_pago`
- **seguimiento:** `seguimiento`
- **resenas:** `resena`, `resena_etiqueta`
- **soporte:** `incidencia`, `ticket_soporte`, `mensaje_ticket`
- **notificaciones:** `notificacion`, `preferencia_notificacion`
- **administracion:** `verificacion_empresa`, `documento_verificacion_empresa`, `verificacion_personal`, `documento_verificacion_personal`
- **auditoria:** `bitacora_auditoria` (**I**), `interno.outbox` (se inserta desde cualquier caso de uso por el puerto `RegistroEventos`; solo el worker la marca)
- **operacion_empresa**, **reportes:** sin tablas propias; solo repositorios **L** y contratos.

`empresa.calificacion_promedio` y `empresa.total_resenas` los escribe solo el trigger de la base. `cupo.cupos_ocupados`
solo lo cambian `ocupar()` / `liberar()` del repositorio de cupos de `catalogo`, llamados desde `reservas` por el contrato de `catalogo`.

## Cómo declara su mandato un repositorio

Cada implementación vive en `src/infraestructura/repositorios/<modulo>/<nombre>.pg.ts`, donde `<modulo>` es uno de los
módulos de `MODULOS` (`src/composicion/duenos-tablas.ts`), y declara su mandato con una constante exportada:

```ts
import type { Mandato } from '../../../compartido/mandato.js';
export const MANDATO: Mandato = 'I';
```

Sin esa línea, la prueba PR-11-006 falla.

## Regla de dependency-cruiser → métrica

| Regla de `.dependency-cruiser.cjs` | Métrica | Qué impide |
|---|---|---|
| `no-sin-resolver` | A1 | imports que no se resuelven (sin esto, las demás reglas no se pueden evaluar) |
| `no-circular` | A1 | dependencias circulares |
| `A1-interfaces-sin-infraestructura` | A1 | `interfaces` → `infraestructura` o `composicion` |
| `A1-interfaces-dominio-solo-tipos` | A1 | `interfaces` → `dominio` salvo `import type` |
| `A1-interfaces-aplicacion-solo-contratos` | A1 | `interfaces` → `aplicacion` salvo `contrato.ts` y `casos-de-uso.ts` |
| `A1-aplicacion-capas` | A1 | `aplicacion` → `infraestructura`, `interfaces`, `composicion`, `configuracion` |
| `A1-aplicacion-sin-frameworks` | A1 | `aplicacion` → `express`, `pg`, `@supabase/*` |
| `A1-dominio-puro` | A1 | `dominio` → cualquier cosa fuera de `dominio` y `compartido` (incluidos paquetes npm y módulos `node:`) |
| `A1-compartido-puro` | A1 | `compartido` → cualquier cosa salvo `compartido` y módulos `node:` |
| `A1-infraestructura-capas` | A1 | `infraestructura` → `aplicacion`, `interfaces`, `composicion` |
| `A1-configuracion-capas` | A1 | `configuracion` → otras capas de `src/` salvo `compartido` |
| `A1-worker-sin-infraestructura` | A1 | `worker.ts` → `infraestructura` o `interfaces` |
| `A2-pg-supabase-solo-infraestructura` | A2 | `pg` / `@supabase/*` fuera de `infraestructura` |
| `A6-aplicacion-contratos-entre-modulos` | A6 | `aplicacion/<m>` → otro módulo de aplicación salvo su `contrato.ts` |
| `A6-casos-de-uso-solo-contratos` | A6 | `aplicacion/casos-de-uso.ts` → algo que no sea un `contrato.ts` |
| `A6-sin-repositorios-ajenos` | A6 | `aplicacion/<m>` → `dominio/<otro>/repositorios/` |

Las pruebas PR-11-001 a PR-11-003 (`tests/arquitectura/capas.test.ts`) corren estas reglas sobre `src/` y plantan
violaciones a propósito para demostrar que se detectan.

## Verificación de A3–A5
Las métricas A3, A4 y A5 se verifican mediante análisis estático y pruebas automatizadas en `tests/arquitectura/mandato-sql.test.ts`, asegurando que:
- Cada tabla tenga un único dueño claro (A3).
- Se respete estrictamente el mandato LE/I/L (A4).
- No exista código SQL fuera de la capa de repositorios de infraestructura (`src/infraestructura/repositorios/**`) (A5).
