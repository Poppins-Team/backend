import fs from 'node:fs';
import path from 'node:path';
import { REQUIREMENTS, type TaggedTest } from './requirements.js';

export interface CpSection {
  id: string;
  type: string;
  description: string;
  requirements: string;
  file: string;
  result: string;
  duration: string;
}

export function cpToDigits(cp: string): string {
  const clean = cp.replace(/^CP/i, '').trim();
  if (clean.includes('.')) {
    const parts = clean.split('.');
    const p0 = parts[0] ?? '';
    const p1 = parts[1] ?? '';
    if (p0 && p1) {
      return p0.padStart(1, '0') + p1.padStart(1, '0');
    }
  }
  if (clean.length === 1) {
    return '0' + clean;
  }
  return clean;
}

export function determineTestType(file: string): string {
  const normalized = file.replace(/\\/g, '/');
  if (normalized.startsWith('tests/')) {
    const parts = normalized.split('/');
    if (parts.length >= 2) {
      const folder = parts[1] ?? '';
      // Las carpetas van en inglés; la etiqueta que se escribe en el registro de pruebas sigue en español.
      const tags: Record<string, string> = {
        unit: 'unitaria', integration: 'integracion', api: 'api', security: 'seguridad',
        architecture: 'arquitectura', concurrency: 'concurrency_conflict', load: 'carga',
      };
      const tag = tags[folder];
      if (tag) return tag;
    }
  }
  return 'otra';
}

function escapeTable(text: string): string {
  return text.replace(/\|/g, '\\|');
}

export function buildSection(
  cp: string,
  title: string,
  hashGit: string,
  date: string,
  run: string,
  tests: Array<{
    id: string;
    descripcion: string;
    etiquetas: string[];
    archivo: string;
    estado: 'passed' | 'failed' | 'skipped';
    duracionMs: number;
  }>,
  defects: string,
  metrics: string,
  data: string
): string {
  const lines: string[] = [];
  const runIdStr = run ? run : '—';
  lines.push(`### ${cp} — ${title} · sobre ${hashGit} · ${date} · corrida ${runIdStr}`);
  lines.push('');
  lines.push('| ID | Tipo | Qué verifica | Requisitos | Archivo | Resultado | Duración |');
  lines.push('|---|---|---|---|---|---|---|');

  const sortedTests = [...tests].sort((a, b) => a.id.localeCompare(b.id));

  for (const p of sortedTests) {
    const type = determineTestType(p.archivo);
    let resIcon = '⏭️ omitida';
    if (p.estado === 'passed') resIcon = '✅ pasa';
    else if (p.estado === 'failed') resIcon = '❌ falla';

    const reqsStr = p.etiquetas.join(', ');
    lines.push(
      `| ${p.id} | ${type} | ${escapeTable(p.descripcion)} | ${escapeTable(reqsStr)} | ${escapeTable(p.archivo)} | ${resIcon} | ${p.duracionMs} ms |`
    );
  }

  lines.push('');
  lines.push(`**Defectos encontrados y corregidos:** ${defects.trim() ? defects.trimEnd() : 'ninguno'}`);
  // Una tabla de defectos necesita una línea en blanco detrás para que el siguiente párrafo no se lea como fila.
  if (defects.includes('\n')) lines.push('');
  lines.push(`**Métricas del checkpoint:** ${metrics || '—'}`);
  lines.push(`**Datos de prueba que quedaron:** ${data || 'ninguno'}`);

  return lines.join('\n');
}

/**
 * Matriz requisito → pruebas. Junta las secciones ya registradas con las etiquetas de la corrida actual (`actuales`):
 * así una etiqueta agregada después a una prueba vieja cuenta. Siempre lista los requisitos del catálogo (CP9.1):
 * sin prueba (❌), medidos por una métrica de `verify` o fuera de esta orden, con su motivo.
 */
export function regenerateMatrix(markdownContent: string, current: readonly TaggedTest[] = []): string {
  const lines = markdownContent.split('\n');
  const resultsMap = new Map<string, { requisitos: string[]; pasa: boolean; esFallaExplicita: boolean }>();

  for (const line of lines) {
    const trimLine = line.trim();
    if (trimLine.startsWith('|') && trimLine.includes('PR-')) {
      const cells = trimLine.split('|').map((c) => c.trim());
      const c1 = cells[1] ?? '';
      if (cells.length >= 7 && c1.startsWith('PR-')) {
        const id = c1;
        const reqsRaw = cells[4] ?? '';
        const reqs = reqsRaw ? reqsRaw.split(',').map((r) => r.trim()).filter(Boolean) : [];
        const resStr = cells[6] ?? '';
        const passes = resStr.includes('✅');
        const isExplicitFailure = resStr.includes('❌');

        resultsMap.set(id, { requisitos: reqs, pasa: passes, esFallaExplicita: isExplicitFailure });
      }
    }
  }

  const retestNoteRegex = /-\s*(PR-\d{2,3}-\d{3})\s*(✅|❌)/g;
  let match: RegExpExecArray | null;
  while ((match = retestNoteRegex.exec(markdownContent)) !== null) {
    const id = match[1] ?? '';
    const icon = match[2] ?? '';
    const prev = resultsMap.get(id);
    if (prev && id && icon) {
      if (icon === '✅') {
        prev.pasa = true;
        prev.esFallaExplicita = false;
      } else if (icon === '❌') {
        prev.pasa = false;
        prev.esFallaExplicita = true;
      }
    }
  }

  // La corrida actual manda: sus etiquetas y su resultado reemplazan a los de la sección donde se registró la prueba.
  for (const p of current) {
    const prev = resultsMap.get(p.id);
    const passes = p.status === 'passed';
    const requirements = [...new Set([...(prev?.requisitos ?? []), ...p.tags])];
    resultsMap.set(p.id, { requisitos: requirements, pasa: passes, esFallaExplicita: p.status === 'failed' });
  }

  const reqTestsMap = new Map<string, { ids: Set<string>; pasaTodo: boolean; algunaFalla: boolean }>();

  for (const [id, info] of resultsMap.entries()) {
    for (const req of info.requisitos) {
      if (!req) continue;
      if (!reqTestsMap.has(req)) {
        reqTestsMap.set(req, { ids: new Set(), pasaTodo: true, algunaFalla: false });
      }
      const entry = reqTestsMap.get(req);
      if (entry) {
        entry.ids.add(id);
        if (!info.pasa) {
          entry.pasaTodo = false;
        }
        if (info.esFallaExplicita || !info.pasa) {
          entry.algunaFalla = true;
        }
      }
    }
  }

  function weightPrefix(req: string): number {
    if (req.startsWith('RF-')) return 1;
    if (req.startsWith('RNF-')) return 2;
    if (req.startsWith('RD-')) return 3;
    if (req.startsWith('RS-')) return 4;
    if (req.startsWith('RN-')) return 5;
    return 6;
  }

  // Requisitos del catálogo que no tienen prueba: también van en la matriz, con su estado.
  const specialRows = new Map<string, string>();
  for (const r of REQUIREMENTS) {
    if (reqTestsMap.has(r.id)) continue;
    if (r.scope.type === 'backend') specialRows.set(r.id, `| ${r.id} | — | ❌ sin prueba |`);
    else if (r.scope.type === 'metric') specialRows.set(r.id, `| ${r.id} | métrica ${r.scope.metric}: ${r.scope.detail} | ✅ |`);
    else specialRows.set(r.id, `| ${r.id} | — (fuera de esta orden: ${r.scope.reason}) | ➖ |`);
  }

  const sortedReqs = Array.from(new Set([...reqTestsMap.keys(), ...specialRows.keys()])).sort((a, b) => {
    const weightA = weightPrefix(a);
    const weightB = weightPrefix(b);
    if (weightA !== weightB) return weightA - weightB;
    return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  });

  const matrixLines: string[] = [];
  matrixLines.push('## Matriz requisito → pruebas');
  matrixLines.push('');
  matrixLines.push('| Requisito | Pruebas | Estado |');
  matrixLines.push('|---|---|---|');

  for (const req of sortedReqs) {
    const special = specialRows.get(req);
    if (special) {
      matrixLines.push(special);
      continue;
    }
    const entry = reqTestsMap.get(req);
    if (entry) {
      const idList = Array.from(entry.ids).sort((a, b) =>
        a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
      );
      const idsStr = idList.join(', ');
      let statusIcon = '🟡';
      if (entry.pasaTodo) {
        statusIcon = '✅';
      } else if (entry.algunaFalla) {
        statusIcon = '❌';
      }
      matrixLines.push(`| ${req} | ${idsStr} | ${statusIcon} |`);
    }
  }

  const newMatrixText = matrixLines.join('\n') + '\n';
  const regexMatrix = /## Matriz requisito → pruebas\n[\s\S]*?(?=\n## |$)/;
  if (regexMatrix.test(markdownContent)) {
    return markdownContent.replace(regexMatrix, newMatrixText);
  } else {
    if (markdownContent.includes('## Registro por checkpoint')) {
      return markdownContent.replace('## Registro por checkpoint', newMatrixText + '\n\n## Registro por checkpoint');
    }
    return markdownContent + '\n\n' + newMatrixText;
  }
}

export function regenerateHeader(
  markdownContent: string,
  lastCp: string,
  hashGit: string,
  date: string
): string {
  const lines = markdownContent.split('\n');
  const resultsMap = new Map<string, { pasa: boolean }>();
  // Defectos distintos: un mismo DEF-xx-yy aparece también en la matriz y en las tablas de re-prueba (CP8.3, CP9.1).
  const defects = new Set<string>();

  for (const line of lines) {
    const trimLine = line.trim();
    const def = /^\| (DEF-\d+-\d+)\b/.exec(trimLine);
    if (def?.[1]) defects.add(def[1]);
    if (trimLine.startsWith('|') && trimLine.includes('PR-')) {
      const cells = trimLine.split('|').map((c) => c.trim());
      const c1 = cells[1] ?? '';
      if (cells.length >= 7 && c1.startsWith('PR-')) {
        const id = c1;
        const resStr = cells[6] ?? '';
        const passes = resStr.includes('✅');
        resultsMap.set(id, { pasa: passes });
      }
    }
  }

  const retestNoteRegex = /-\s*(PR-\d{2,3}-\d{3})\s*(✅|❌)/g;
  let match: RegExpExecArray | null;
  while ((match = retestNoteRegex.exec(markdownContent)) !== null) {
    const id = match[1] ?? '';
    const icon = match[2] ?? '';
    const prev = resultsMap.get(id);
    if (prev && id && icon) {
      prev.pasa = icon === '✅';
    }
  }

  const n = resultsMap.size;
  let p = 0;
  for (const info of resultsMap.values()) {
    if (info.pasa) p++;
  }

  let pctCoverage = '—';
  const coveragePath = path.join(process.cwd(), 'coverage', 'coverage-summary.json');
  if (fs.existsSync(coveragePath)) {
    try {
      const covData = JSON.parse(fs.readFileSync(coveragePath, 'utf8'));
      if (covData && covData.total && covData.total.lines && typeof covData.total.lines.pct === 'number') {
        pctCoverage = `${covData.total.lines.pct}`;
      }
    } catch {
      // Ignorar
    }
  }

  const summaryLine = `Resumen: ${n} pruebas · ${p} pasan · ${defects.size} defectos encontrados y corregidos · cobertura ${pctCoverage} % líneas`;
  const lastLine = `Última actualización: ${lastCp} · sobre ${hashGit} · ${date}`;

  let updated = markdownContent;
  if (/^Resumen:.*$/m.test(updated)) {
    updated = updated.replace(/^Resumen:.*$/m, summaryLine);
  }
  if (/^Última actualización:.*$/m.test(updated)) {
    updated = updated.replace(/^Última actualización:.*$/m, lastLine);
  }

  return updated;
}
