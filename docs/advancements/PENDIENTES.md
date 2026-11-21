# Pendientes — Backend Poppins

Tareas acordadas con Randy que todavía no se hacen. Cada una dice desde cuándo está pendiente y qué abarca.

## 1. Revertir variables y funciones a inglés

- **Desde:** 2026-11-21 (instrucción de Randy).
- **Regla nueva:** todo el código se escribe en inglés. Esto reemplaza la regla §3.8 de ORDEN-CC-BACKEND-1
  ("todo el código propio en español").
- **Desde ahora:** el código nuevo ya se escribe en inglés.
- **Pendiente:** traducir el código escrito antes de esta regla, es decir los checkpoints CP1.1 a CP1.4 en `src/`,
  `scripts/` y `tests/`. Incluye:
  - nombres de variables, funciones, clases, tipos e interfaces;
  - nombres de archivos y carpetas (por ejemplo `aplicacion/` → `application/`, `consultar-salud.ts` → `check-health.ts`);
  - comentarios y mensajes de log.
- **Lo que no cambia:**
  - nombres de tablas, columnas y enums de la base de datos: son los del Diagrama ER v2.1 y el esquema no se toca;
  - textos que ve el usuario final, como los mensajes de error de la API (los clientes son hispanohablantes).
    Randy debe confirmar esta excepción.
- **Cómo hacerlo:**
  - en un solo checkpoint de refactor y en su propia rama;
  - con `npm run verificar -- --completo` antes y después, sin cambiar ninguna prueba salvo sus nombres de archivo;
  - los IDs `PR-…` de las pruebas se conservan para no romper `PRUEBAS-REALIZADAS.md`;
  - hay que actualizar también `docs/arquitectura.md`, `docs/mandato.md`, el mapa de capas de
    `.dependency-cruiser.cjs` y el escáner de las pruebas de arquitectura, que usan los nombres de carpeta.
- **Cuándo:** cuando Randy lo indique.
