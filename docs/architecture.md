# Arquitectura del Backend de Poppins

## Visión General
Poppins es un sistema monolito modular en capas, diseñado con TypeScript y Node.js, estructurado para garantizar límites estrictos entre el dominio de negocio, la aplicación, la infraestructura y las interfaces externas.

## Tabla de Capas y Dependencias

| Capa | Puede importar | No puede importar | Acceso a datos |
|---|---|---|---|
| `interfaces/http` | contratos de `application` y `application/use-cases.ts`, `shared`, sus `schemas`; `domain` solo tipos | `infrastructure`, `composition`, `pg`, `@supabase/*` | Ninguno |
| `application` | `domain`, `shared`, contratos de otros módulos | `infrastructure`, `interfaces`, `express`, `pg`, `@supabase/*`, repositorios de otro módulo | Solo por puertos inyectados de su módulo |
| `domain` | `shared` | todo lo demás | Ninguno: define las interfaces |
| `infrastructure` | `domain`, `shared`, `pg`, `@supabase/*`, SDK | `application`, `interfaces` | Directo: única capa que lo tiene |
| `composition` | todo | — | Instancia y entrega |
| `worker.ts` | `composition`, `application` | `infrastructure` directa | A través de casos de uso |

## Estructura de Carpetas de `src/`

| Carpeta / Módulo | Descripción |
|---|---|
| `src/shared/` | Utilidades transversales, tipos comunes y definiciones del mandato. |
| `src/domain/` | Entidades puras, objetos de valor y puertos (interfaces de repositorio). |
| `src/application/` | Casos de uso, contratos entre módulos y lógica de orquestación. |
| `src/infrastructure/` | Adaptadores concretos, repositorios PostgreSQL, cliente de Supabase y drivers. |
| `src/interfaces/` | Controladores HTTP, rutas, middlewares y esquemas de validación. |
| `src/composition/` | Contenedor de dependencias e instancias globales. |
| `src/config/` | Variables de entorno y configuración de arranque. |

## Flujo de una Petición HTTP
1. `app.ts` / servidor inicializa Express.
2. La petición llega al router de la versión v1 correspondiente (`src/interfaces/http/routes/...`).
3. El router invoca al controlador HTTP.
4. El controlador valida la entrada y llama al caso de uso pertinente en `src/application/` mediante su contrato.
5. El caso de uso ejecuta la lógica de negocio utilizando los puertos del dominio (`src/domain/`).
6. La infraestructura resuelve los puertos mediante los adaptadores y repositorios PostgreSQL (`src/infrastructure/repositories/...`), unidos centralmente en `src/composition/container.ts`.

## Ejemplo Real: Módulo de Salud
`GET /api/v1/salud` atraviesa todas las capas. Sus archivos reales:

| Capa | Archivo | Papel |
|---|---|---|
| compartido | `src/shared/clock.ts` | Puerto `Reloj` |
| dominio | `src/domain/health/health-status.ts` | Tipos `EstadoSalud` y regla pura `combinarEstados` |
| dominio | `src/domain/health/ports.ts` | Puerto `SondaComponente` |
| aplicación | `src/application/health/check-health.ts` | Caso de uso `crearConsultarSalud` |
| aplicación | `src/application/health/contract.ts` | Contrato publicado: `ConsultarSalud` |
| aplicación | `src/application/use-cases.ts` | Agregado `CasosDeUso` que recibe la capa de interfaces |
| infraestructura | `src/infrastructure/adapters/process-probe.ts`, `system-clock.ts` | Adaptadores de los puertos |
| composición | `src/composition/container.ts` | Une puertos con adaptadores (`crearContenedor`) |
| interfaces | `src/interfaces/http/controllers/health/health-controller.ts` | Controlador delgado |
| interfaces | `src/interfaces/http/routes/v1/health.ts`, `routes/v1/index.ts` | Rutas y router v1 |
| arranque | `src/app.ts` (sin `listen`, para pruebas), `src/server.ts` | App de Express y arranque |

Pruebas: `tests/unit/health/check-health.test.ts` (reloj y sondas falsas) y `tests/api/health.test.ts` (supertest).

## Módulos del Sistema
- `identidad`
- `catalogo`
- `reservas`
- `pagos`
- `seguimiento`
- `resenas`
- `soporte`
- `operacion_empresa`
- `administracion`
- `notificaciones`
- `reportes`
- `auditoria`

## Cómo Agregar un Módulo (Paso a Paso)

1. **Dominio:** Crear `src/domain/<m>/` con las entidades, objetos de valor y las interfaces de repositorio en `src/domain/<m>/repositories/`.
2. **Aplicación:** Crear `src/application/<m>/` con los casos de uso y el archivo `contract.ts` para exponer capacidades a otros módulos.
3. **Infraestructura:** Crear `src/infrastructure/repositories/<m>/*.pg.ts` implementando los repositorios del dominio, asegurando incluir `export const MANDATO`.
4. **Composición:** Registrar las dependencias del nuevo módulo en el contenedor de composición (`src/composition/container.ts`).
5. **Interfaces:** Añadir esquemas de validación, controladores y rutas HTTP bajo `src/interfaces/http/`.
6. **Pruebas:** Escribir las pruebas unitarias, de integración o arquitectura correspondientes, asegurando etiquetarlas con los IDs `PR-…` requeridos.
