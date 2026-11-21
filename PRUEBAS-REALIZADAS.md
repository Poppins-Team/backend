# Pruebas realizadas — Backend Poppins (ORDEN-CC-BACKEND-1)

Resumen: 7 pruebas · 6 pasan · 1 hallazgo de configuración (pendiente en Supabase) · 0 defectos de código · cobertura — (sin código todavía)
Última actualización: CP0 · 2026-11-20

## Matriz requisito → pruebas

| Requisito | Pruebas | Estado |
|---|---|---|
| RS-09 / RS-14 (conexión `poppins_api` con SSL) | PR-00-001, PR-00-007 | 🟡 conecta con TLS; verificación del certificado pendiente del CA (se exige en CP1.3); SSL no obligatorio en el servidor |
| RS-06 (RLS y sin acceso de `anon`/`authenticated`) | PR-00-003, PR-00-004 | ✅ |
| RS-21 (bitácora solo inserción) | PR-00-004, PR-00-006 | ✅ |
| ER v2.1 (esquema montado) | PR-00-002 | ✅ |
| D-40 (enum de notificaciones) | PR-00-005 | ✅ |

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
