# Arquitectura del Backend de Poppins

## Visión General
Poppins es un sistema monolito modular en capas, diseñado con TypeScript y Node.js, estructurado para garantizar límites estrictos entre el dominio de negocio, la aplicación, la infraestructura y las interfaces externas.

## Tabla de Capas y Dependencias

| Capa | Puede importar | No puede importar | Acceso a datos |
|---|---|---|---|
| `interfaces/http` | contratos de `aplicacion` y `aplicacion/casos-de-uso.ts`, `compartido`, sus `esquemas`; `dominio` solo tipos | `infraestructura`, `composicion`, `pg`, `@supabase/*` | Ninguno |
| `aplicacion` | `dominio`, `compartido`, contratos de otros módulos | `infraestructura`, `interfaces`, `express`, `pg`, `@supabase/*`, repositorios de otro módulo | Solo por puertos inyectados de su módulo |
| `dominio` | `compartido` | todo lo demás | Ninguno: define las interfaces |
| `infraestructura` | `dominio`, `compartido`, `pg`, `@supabase/*`, SDK | `aplicacion`, `interfaces` | Directo: única capa que lo tiene |
| `composicion` | todo | — | Instancia y entrega |
| `worker.ts` | `composicion`, `aplicacion` | `infraestructura` directa | A través de casos de uso |

## Estructura de Carpetas de `src/`

| Carpeta / Módulo | Descripción |
|---|---|
| `src/compartido/` | Utilidades transversales, tipos comunes y definiciones del mandato. |
| `src/dominio/` | Entidades puras, objetos de valor y puertos (interfaces de repositorio). |
| `src/aplicacion/` | Casos de uso, contratos entre módulos y lógica de orquestación. |
| `src/infraestructura/` | Adaptadores concretos, repositorios PostgreSQL, cliente de Supabase y drivers. |
| `src/interfaces/` | Controladores HTTP, rutas, middlewares y esquemas de validación. |
| `src/composicion/` | Contenedor de dependencias e instancias globales. |
| `src/configuracion/` | Variables de entorno y configuración de arranque. |

## Flujo de una Petición HTTP
1. `app.ts` / servidor inicializa Express.
2. La petición llega al router de la versión v1 correspondiente (`src/interfaces/http/rutas/...`).
3. El router invoca al controlador HTTP.
4. El controlador valida la entrada y llama al caso de uso pertinente en `src/aplicacion/` mediante su contrato.
5. El caso de uso ejecuta la lógica de negocio utilizando los puertos del dominio (`src/dominio/`).
6. La infraestructura resuelve los puertos mediante los adaptadores y repositorios PostgreSQL (`src/infraestructura/repositorios/...`), unidos centralmente en `src/composicion/contenedor.ts`.

## Ejemplo Real: Módulo de Salud
`GET /api/v1/salud` atraviesa todas las capas. Sus archivos reales:

| Capa | Archivo | Papel |
|---|---|---|
| compartido | `src/compartido/reloj.ts` | Puerto `Reloj` |
| dominio | `src/dominio/salud/estado-salud.ts` | Tipos `EstadoSalud` y regla pura `combinarEstados` |
| dominio | `src/dominio/salud/puertos.ts` | Puerto `SondaComponente` |
| aplicación | `src/aplicacion/salud/consultar-salud.ts` | Caso de uso `crearConsultarSalud` |
| aplicación | `src/aplicacion/salud/contrato.ts` | Contrato publicado: `ConsultarSalud` |
| aplicación | `src/aplicacion/casos-de-uso.ts` | Agregado `CasosDeUso` que recibe la capa de interfaces |
| infraestructura | `src/infraestructura/adaptadores/sonda-proceso.ts`, `reloj-sistema.ts` | Adaptadores de los puertos |
| composición | `src/composicion/contenedor.ts` | Une puertos con adaptadores (`crearContenedor`) |
| interfaces | `src/interfaces/http/controladores/salud/controlador-salud.ts` | Controlador delgado |
| interfaces | `src/interfaces/http/rutas/v1/salud.ts`, `rutas/v1/index.ts` | Rutas y router v1 |
| arranque | `src/app.ts` (sin `listen`, para pruebas), `src/servidor.ts` | App de Express y arranque |

Pruebas: `tests/unitarias/salud/consultar-salud.test.ts` (reloj y sondas falsas) y `tests/api/salud.test.ts` (supertest).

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

1. **Dominio:** Crear `src/dominio/<m>/` con las entidades, objetos de valor y las interfaces de repositorio en `src/dominio/<m>/repositorios/`.
2. **Aplicación:** Crear `src/aplicacion/<m>/` con los casos de uso y el archivo `contrato.ts` para exponer capacidades a otros módulos.
3. **Infraestructura:** Crear `src/infraestructura/repositorios/<m>/*.pg.ts` implementando los repositorios del dominio, asegurando incluir `export const MANDATO`.
4. **Composición:** Registrar las dependencias del nuevo módulo en el contenedor de composición (`src/composicion/contenedor.ts`).
5. **Interfaces:** Añadir esquemas de validación, controladores y rutas HTTP bajo `src/interfaces/http/`.
6. **Pruebas:** Escribir las pruebas unitarias, de integración o arquitectura correspondientes, asegurando etiquetarlas con los IDs `PR-…` requeridos.
