# Pendientes — Backend Poppins

Tareas acordadas con Randy que todavía no se hacen. Cada una dice desde cuándo está pendiente y qué abarca.

## 1. Revertir variables y funciones a inglés

- **Desde:** 2026-11-21 (instrucción de Randy, precisada el mismo día).
- **Regla:** todo va en inglés, **excepto los mensajes de commit y los comentarios**. Reemplaza la regla §3.8 de
  ORDEN-CC-BACKEND-1 ("todo el código propio en español").
- **Desde ahora:** lo nuevo ya se escribe con esta regla.
- **Pendiente:** traducir lo escrito antes de la regla (CP0 a CP1.4). Incluye:
  - identificadores: variables, funciones, clases, tipos, interfaces, constantes, propiedades;
  - nombres de archivos y carpetas en `src/`, `scripts/` y `tests/`, por ejemplo `aplicacion/` → `application/`,
    `infraestructura/` → `infrastructure/`, `consultar-salud.ts` → `check-health.ts`;
  - nombres de los scripts de npm (`verificar` → `verify`, `registrar-pruebas` → `record-tests`, `limpiar-pruebas` →
    `clean-tests`);
  - variables de entorno propias (`PUERTO` → `PORT`, `NIVEL_LOG` → `LOG_LEVEL`, `CIFRADO_LLAVE` → `ENCRYPTION_KEY`,
    `CORS_ORIGENES` → `CORS_ORIGINS`…), en `.env.ejemplo` y en el `.env` de Randy;
  - nombres de archivos de documentación: `.env.ejemplo` → `.env.example`, `docs/arquitectura.md` →
    `docs/architecture.md`, `docs/mandato.md` → `docs/mandate.md`, `PROGRESO-BACKEND.md` → `BACKEND-PROGRESS.md`,
    `PRUEBAS-REALIZADAS.md` → `TESTS-PERFORMED.md`;
  - códigos de error estables de la API (`no_encontrado` → `not_found`…);
  - mensajes de log.
- **Lo que no cambia:**
  - mensajes de commit y comentarios (pueden seguir en español);
  - nombres de tablas, columnas y enums de la base: son los del Diagrama ER v2.1 y el esquema no se toca;
  - textos que ve el usuario final (por ejemplo `mensaje` de los errores de la API), porque los clientes son
    hispanohablantes. **Randy debe confirmarlo.**
  - el contenido de los documentos de `docs/` sigue en español; solo cambian los nombres de los archivos.
    **Randy debe confirmarlo.**
- **Cómo hacerlo:**
  - en un solo checkpoint de refactor, en su propia rama `feature/english-refactor`;
  - con `npm run verificar -- --completo` antes y después: mismas pruebas y mismos resultados;
  - los IDs `PR-…` de las pruebas se conservan para no romper el historial de pruebas;
  - actualizar también `.dependency-cruiser.cjs`, el escáner de las pruebas de arquitectura y los documentos, que
    usan los nombres de carpeta.
- **Cuándo:** cuando Randy lo indique.

## 2. Nombres de ramas

- **Desde:** 2026-11-21. Las ramas se llaman `feature/<cambio o nivel>` (en inglés).
- **Hecho:** `backend1/nivel-0-preparacion` → `feature/level-0-setup` y `backend1/nivel-1-cimientos` →
  `feature/level-1-foundations` (solo locales).
- **Pendiente:** nada; las próximas ramas ya usan este formato.
