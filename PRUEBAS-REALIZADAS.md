# Pruebas realizadas — Backend Poppins (ORDEN-CC-BACKEND-1)

Resumen: 28 pruebas · 28 pasan · 4 defectos encontrados y corregidos · cobertura 84.21 % líneas
Última actualización: CP1.1 · sobre 080bb2d · 2026-11-21

## Matriz requisito → pruebas

| Requisito | Pruebas | Estado |
|---|---|---|
| RS-06 | PR-00-003, PR-00-004 | ✅ |
| RS-09 | PR-00-001 | ✅ |
| RS-14 | PR-00-001, PR-00-007 | ✅ |
| RS-21 | PR-00-004, PR-00-006 | ✅ |
| §2 (sin DDL) | PR-00-006 | ✅ |
| §8.3 | PR-11-018, PR-11-019, PR-11-020 | ✅ |
| A1 | PR-11-001, PR-11-002, PR-11-003, PR-11-013, PR-11-014, PR-11-015, PR-11-016, PR-11-017 | ✅ |
| A2 | PR-11-001, PR-11-002, PR-11-003 | ✅ |
| A3 | PR-11-004, PR-11-005, PR-11-008, PR-11-009 | ✅ |
| A4 | PR-11-006, PR-11-009, PR-11-010, PR-11-012 | ✅ |
| A5 | PR-11-007, PR-11-011 | ✅ |
| A6 | PR-11-001, PR-11-002, PR-11-003 | ✅ |
| D-3 | PR-00-001 | ✅ |
| D-40 | PR-00-005 | ✅ |
| ER v2.1 | PR-00-002 | ✅ |
| Q1 | PR-11-021 | ✅ |

## Registro por checkpoint

### CP0 — Diagnóstico, entorno y archivos de control · 2026-11-20 · sin corrida (diagnóstico, sin escribir datos)

Pruebas de diagnóstico hechas antes de que exista la batería de vitest:
- PR-00-002 a PR-00-005: consultas `SELECT` a los catálogos de PostgreSQL por el conector de Supabase (sesión de administración, solo lectura).
- PR-00-001, PR-00-006 y PR-00-007: script de un solo uso con `pg` 8, conectado como `poppins_api` por el pooler
  (`aws-1-ca-central-1`, modo sesión, puerto 5432). Las sentencias de escritura se ejecutaron con `where false` y dentro
  de una transacción revertida: no se modificó nada.

Cuando existan `registrar-pruebas` (CP1.1) y el pool de CP1.3, estas pruebas se repiten como pruebas automáticas y se
añade aquí la nota de re-prueba.

| ID | Tipo | Qué verifica | Requisitos | Archivo | Resultado | Duración |
|---|---|---|---|---|---|---|
| PR-00-001 | manual-asistida | `poppins_api` inicia sesión por el pooler con TLS. Con el almacén del sistema la cadena se rechaza (`SELF_SIGNED_CERT_IN_CHAIN`); hace falta el CA de Supabase | RS-09, RS-14, D-3 | — | 🟡 pasa la conexión con TLS; la verificación con el CA queda para CP1.3 (falta `certs/prod-ca-2021.crt`) | — |
| PR-00-002 | manual-asistida | Existen 34 tablas en `public`, 23 enums, `trg_reserva_validar`, `trg_resena_validar`, `trg_resena_reputacion` y 18 triggers de `fecha_actualizacion` | ER v2.1 | — | ✅ pasa | — |
| PR-00-003 | manual-asistida | RLS activo en las 34 tablas; las 35 políticas son solo para `poppins_api` | RS-06 | — | ✅ pasa | — |
| PR-00-004 | manual-asistida | `anon` y `authenticated` sin privilegios sobre tablas de `public`; `poppins_api` solo tiene SELECT e INSERT en `bitacora_auditoria` | RS-06, RS-21 | — | ✅ pasa | — |
| PR-00-005 | manual-asistida | `tipo_evento_notificacion` incluye `reserva_cancelada`, `reembolso_procesado`, `ticket_abierto` y `verificacion_pendiente` | D-40 | — | ✅ pasa | — |
| PR-00-006 | manual-asistida | Como `poppins_api`: UPDATE y DELETE en `bitacora_auditoria` y `CREATE TABLE` son negados (`42501`) | RS-21, §2 (sin DDL) | — | ✅ pasa | — |
| PR-00-007 | manual-asistida | El pooler rechaza una conexión sin SSL | RS-14 | — | ⚠️ hallazgo: la acepta. Es configuración de Supabase ("Enforce SSL"), anotada como pendiente para Randy. El backend siempre exigirá SSL verificado del lado del cliente (CP1.3) | — |

**Defectos encontrados y corregidos:** ninguno (no hay código todavía).
**Métricas del checkpoint:** S17 — escaneo manual del contenido versionado: 0 secretos; `.env` ignorado; gitleaks se instala en CP1.1.
**Datos de prueba que quedaron:** ninguno.

**Notas de re-prueba (2026-11-20, tras `certs/prod-ca-2021.crt` y "Enforce SSL" activado por Randy):**
- PR-00-001 ✅ pasa: `poppins_api` conecta con verificación del certificado contra el CA de Supabase (`rejectUnauthorized: true`), `pg_stat_ssl.ssl = true`, TLSv1.3.
- PR-00-006 ✅ sigue pasando con la conexión verificada.
- PR-00-007 ✅ pasa: una conexión sin SSL es rechazada (`ESSLREQUIRED`).

### CP1.1 — Esqueleto en capas y mandato verificable · sobre 080bb2d · 2026-11-21 · corrida —

| ID | Tipo | Qué verifica | Requisitos | Archivo | Resultado | Duración |
|---|---|---|---|---|---|---|
| PR-11-001 | arquitectura | el código de src no viola capas, mandato ni contratos entre módulos | A1, A2, A6 | tests/arquitectura/capas.test.ts | ✅ pasa | 1110 ms |
| PR-11-002 | arquitectura | una violación plantada en interfaces, aplicacion y dominio hace fallar A1, A2 y A6 | A1, A2, A6 | tests/arquitectura/capas.test.ts | ✅ pasa | 1095 ms |
| PR-11-003 | arquitectura | al quitar la violación plantada el código vuelve a 0 violaciones | A1, A2, A6 | tests/arquitectura/capas.test.ts | ✅ pasa | 1012 ms |
| PR-11-004 | arquitectura | el mapa de dueños cubre exactamente las 34 tablas del esquema y las 4 de interno | A3 | tests/arquitectura/mandato-sql.test.ts | ✅ pasa | 6 ms |
| PR-11-005 | arquitectura | ningún repositorio escribe en una tabla de otro módulo | A3 | tests/arquitectura/mandato-sql.test.ts | ✅ pasa | 1 ms |
| PR-11-006 | arquitectura | cada repositorio declara su mandato; los I no actualizan ni borran y los L no escriben | A4 | tests/arquitectura/mandato-sql.test.ts | ✅ pasa | 1 ms |
| PR-11-007 | arquitectura | no hay SQL fuera de infraestructura/repositorios | A5 | tests/arquitectura/mandato-sql.test.ts | ✅ pasa | 10 ms |
| PR-11-008 | arquitectura | el escáner extrae las tablas de create table con y sin esquema | A3 | tests/arquitectura/escaner-sql.test.ts | ✅ pasa | 3 ms |
| PR-11-009 | arquitectura | el escáner detecta insert, update y delete con esquema public e interno | A3, A4 | tests/arquitectura/escaner-sql.test.ts | ✅ pasa | 2 ms |
| PR-11-010 | arquitectura | un repositorio I con UPDATE y uno L con INSERT se reportan como incumplimiento | A4 | tests/arquitectura/escaner-sql.test.ts | ✅ pasa | 1 ms |
| PR-11-011 | arquitectura | contieneSql detecta SQL en un controlador y no confunde texto normal | A5 | tests/arquitectura/escaner-sql.test.ts | ✅ pasa | 1 ms |
| PR-11-012 | arquitectura | extraerMandato lee el mandato declarado y devuelve null si falta | A4 | tests/arquitectura/escaner-sql.test.ts | ✅ pasa | 0 ms |
| PR-11-013 | unitaria | con todas las sondas ok el estado es ok y la fecha sale del reloj | A1 | tests/unitarias/salud/consultar-salud.test.ts | ✅ pasa | 4 ms |
| PR-11-014 | unitaria | una sonda que falla o lanza deja el estado degradado sin lanzar | A1 | tests/unitarias/salud/consultar-salud.test.ts | ✅ pasa | 1 ms |
| PR-11-015 | unitaria | combinarEstados sin componentes es ok | A1 | tests/unitarias/salud/consultar-salud.test.ts | ✅ pasa | 0 ms |
| PR-11-016 | api | GET /api/v1/salud responde 200 con estado ok y sin X-Powered-By | A1 | tests/api/salud.test.ts | ✅ pasa | 29 ms |
| PR-11-017 | api | una ruta inexistente no expone X-Powered-By | A1 | tests/api/salud.test.ts | ✅ pasa | 10 ms |
| PR-11-018 | unitaria | registrar-pruebas arma la sección con filas ordenadas, tipo por carpeta y resultado | §8.3 | tests/unitarias/scripts/registro.test.ts | ✅ pasa | 14 ms |
| PR-11-019 | unitaria | la matriz se regenera con todas las secciones y respeta las notas de re-prueba | §8.3 | tests/unitarias/scripts/registro.test.ts | ✅ pasa | 4 ms |
| PR-11-020 | unitaria | cpADigitos convierte CP0, CP1.1 y CP9.1 en 00, 11 y 91 | §8.3 | tests/unitarias/scripts/registro.test.ts | ✅ pasa | 1 ms |
| PR-11-021 | unitaria | leerReporte separa las pruebas que no siguen la convención de nombre | Q1 | tests/unitarias/scripts/registro.test.ts | ✅ pasa | 6 ms |

**Defectos encontrados y corregidos:**

| Defecto | Prueba que lo detectó | Causa | Corrección (commit) | Re-prueba |
|---|---|---|---|---|
| DEF-11-01 | PR-11-004, PR-11-008, PR-11-009 | Se compiló con `noEmit: false` y quedaron 25 `.js` junto a los `.ts`; vitest y dependency-cruiser cargaban el código viejo | `.js` borrados; `tsconfig.json` con `noEmit: true`; solo `npm run build` emite (a `dist/`) | ✅ PR-11-004, PR-11-008, PR-11-009 pasan |
| DEF-11-02 | PR-11-009 | `extraerEscrituras` no capturaba el esquema: `update interno.outbox` se leía como tabla `interno` | Expresiones con nombre calificado y normalización (`public.` se quita, `interno.` se conserva) | ✅ PR-11-009 pasa |
| DEF-11-03 | PR-11-004 (revisión) | La prueba se daba por buena si no podía leer el esquema (prueba debilitada) | Exige leer el esquema y 34 tablas exactas | ✅ PR-11-004 pasa |
| DEF-11-04 | criterio `verificar --rapido` | `scripts/apoyo/vitest-json.ts` usaba `require()` en ESM y `main().catch` ocultaba el error: salía con 1 sin imprimir nada | Imports ESM; el error se imprime antes de salir | ✅ `verificar --rapido` y `--completo` salen con 0 |

**Métricas del checkpoint:** A1 8/8 · A2 3/3 · A3 4/4 · A4 4/4 · A5 2/2 · A6 3/3 · Q1 21/21 · Q3 tsc 0, eslint 0 · Q2 84.2 % · S17 0 hallazgos · S20 0 críticas/altas
**Datos de prueba que quedaron:** ninguno
