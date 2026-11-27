import fs from 'node:fs';
import path from 'node:path';
import { REQUISITOS, type PruebaConEtiquetas } from './requirements.js';

export interface SeccionCP {
  id: string;
  tipo: string;
  descripcion: string;
  requisitos: string;
  archivo: string;
  resultado: string;
  duracion: string;
}

export function cpADigitos(cp: string): string {
  const limpio = cp.replace(/^CP/i, '').trim();
  if (limpio.includes('.')) {
    const partes = limpio.split('.');
    const p0 = partes[0] ?? '';
    const p1 = partes[1] ?? '';
    if (p0 && p1) {
      return p0.padStart(1, '0') + p1.padStart(1, '0');
    }
  }
  if (limpio.length === 1) {
    return '0' + limpio;
  }
  return limpio;
}

export function determinarTipoPrueba(archivo: string): string {
  const normalizado = archivo.replace(/\\/g, '/');
  if (normalizado.startsWith('tests/')) {
    const partes = normalizado.split('/');
    if (partes.length >= 2) {
      const carpeta = partes[1] ?? '';
      // Las carpetas van en inglés; la etiqueta que se escribe en el registro de pruebas sigue en español.
      const etiquetas: Record<string, string> = {
        unit: 'unitaria', integration: 'integracion', api: 'api', security: 'seguridad',
        architecture: 'arquitectura', concurrency: 'concurrencia', load: 'carga',
      };
      const etiqueta = etiquetas[carpeta];
      if (etiqueta) return etiqueta;
    }
  }
  return 'otra';
}

function escaparTabla(texto: string): string {
  return texto.replace(/\|/g, '\\|');
}

export function armarSeccion(
  cp: string,
  titulo: string,
  hashGit: string,
  fecha: string,
  corrida: string,
  pruebas: Array<{
    id: string;
    descripcion: string;
    etiquetas: string[];
    archivo: string;
    estado: 'passed' | 'failed' | 'skipped';
    duracionMs: number;
  }>,
  defectos: string,
  metricas: string,
  datos: string
): string {
  const lineas: string[] = [];
  const idCorridaStr = corrida ? corrida : '—';
  lineas.push(`### ${cp} — ${titulo} · sobre ${hashGit} · ${fecha} · corrida ${idCorridaStr}`);
  lineas.push('');
  lineas.push('| ID | Tipo | Qué verifica | Requisitos | Archivo | Resultado | Duración |');
  lineas.push('|---|---|---|---|---|---|---|');

  const pruebasOrdenadas = [...pruebas].sort((a, b) => a.id.localeCompare(b.id));

  for (const p of pruebasOrdenadas) {
    const tipo = determinarTipoPrueba(p.archivo);
    let resIcono = '⏭️ omitida';
    if (p.estado === 'passed') resIcono = '✅ pasa';
    else if (p.estado === 'failed') resIcono = '❌ falla';

    const reqsStr = p.etiquetas.join(', ');
    lineas.push(
      `| ${p.id} | ${tipo} | ${escaparTabla(p.descripcion)} | ${escaparTabla(reqsStr)} | ${escaparTabla(p.archivo)} | ${resIcono} | ${p.duracionMs} ms |`
    );
  }

  lineas.push('');
  lineas.push(`**Defectos encontrados y corregidos:** ${defectos.trim() ? defectos.trimEnd() : 'ninguno'}`);
  // Una tabla de defectos necesita una línea en blanco detrás para que el siguiente párrafo no se lea como fila.
  if (defectos.includes('\n')) lineas.push('');
  lineas.push(`**Métricas del checkpoint:** ${metricas || '—'}`);
  lineas.push(`**Datos de prueba que quedaron:** ${datos || 'ninguno'}`);

  return lineas.join('\n');
}

/**
 * Matriz requisito → pruebas. Junta las secciones ya registradas con las etiquetas de la corrida actual (`actuales`):
 * así una etiqueta agregada después a una prueba vieja cuenta. Siempre lista los requisitos del catálogo (CP9.1):
 * sin prueba (❌), medidos por una métrica de `verificar` o fuera de esta orden, con su motivo.
 */
export function regenerarMatriz(contenidoMarkdown: string, actuales: readonly PruebaConEtiquetas[] = []): string {
  const lineas = contenidoMarkdown.split('\n');
  const mapaResultados = new Map<string, { requisitos: string[]; pasa: boolean; esFallaExplicita: boolean }>();

  for (const linea of lineas) {
    const trimLine = linea.trim();
    if (trimLine.startsWith('|') && trimLine.includes('PR-')) {
      const celdas = trimLine.split('|').map((c) => c.trim());
      const c1 = celdas[1] ?? '';
      if (celdas.length >= 7 && c1.startsWith('PR-')) {
        const id = c1;
        const reqsRaw = celdas[4] ?? '';
        const reqs = reqsRaw ? reqsRaw.split(',').map((r) => r.trim()).filter(Boolean) : [];
        const resStr = celdas[6] ?? '';
        const pasa = resStr.includes('✅');
        const esFallaExplicita = resStr.includes('❌');

        mapaResultados.set(id, { requisitos: reqs, pasa, esFallaExplicita });
      }
    }
  }

  const regexNotaRePrueba = /-\s*(PR-\d{2,3}-\d{3})\s*(✅|❌)/g;
  let match: RegExpExecArray | null;
  while ((match = regexNotaRePrueba.exec(contenidoMarkdown)) !== null) {
    const id = match[1] ?? '';
    const icono = match[2] ?? '';
    const prev = mapaResultados.get(id);
    if (prev && id && icono) {
      if (icono === '✅') {
        prev.pasa = true;
        prev.esFallaExplicita = false;
      } else if (icono === '❌') {
        prev.pasa = false;
        prev.esFallaExplicita = true;
      }
    }
  }

  // La corrida actual manda: sus etiquetas y su resultado reemplazan a los de la sección donde se registró la prueba.
  for (const p of actuales) {
    const prev = mapaResultados.get(p.id);
    const pasa = p.estado === 'passed';
    const requisitos = [...new Set([...(prev?.requisitos ?? []), ...p.etiquetas])];
    mapaResultados.set(p.id, { requisitos, pasa, esFallaExplicita: p.estado === 'failed' });
  }

  const mapaReqPruebas = new Map<string, { ids: Set<string>; pasaTodo: boolean; algunaFalla: boolean }>();

  for (const [id, info] of mapaResultados.entries()) {
    for (const req of info.requisitos) {
      if (!req) continue;
      if (!mapaReqPruebas.has(req)) {
        mapaReqPruebas.set(req, { ids: new Set(), pasaTodo: true, algunaFalla: false });
      }
      const entry = mapaReqPruebas.get(req);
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

  function prefijoPeso(req: string): number {
    if (req.startsWith('RF-')) return 1;
    if (req.startsWith('RNF-')) return 2;
    if (req.startsWith('RD-')) return 3;
    if (req.startsWith('RS-')) return 4;
    if (req.startsWith('RN-')) return 5;
    return 6;
  }

  // Requisitos del catálogo que no tienen prueba: también van en la matriz, con su estado.
  const filasEspeciales = new Map<string, string>();
  for (const r of REQUISITOS) {
    if (mapaReqPruebas.has(r.id)) continue;
    if (r.alcance.tipo === 'backend') filasEspeciales.set(r.id, `| ${r.id} | — | ❌ sin prueba |`);
    else if (r.alcance.tipo === 'metrica') filasEspeciales.set(r.id, `| ${r.id} | métrica ${r.alcance.metrica}: ${r.alcance.detalle} | ✅ |`);
    else filasEspeciales.set(r.id, `| ${r.id} | — (fuera de esta orden: ${r.alcance.motivo}) | ➖ |`);
  }

  const reqsOrdenados = Array.from(new Set([...mapaReqPruebas.keys(), ...filasEspeciales.keys()])).sort((a, b) => {
    const pesoA = prefijoPeso(a);
    const pesoB = prefijoPeso(b);
    if (pesoA !== pesoB) return pesoA - pesoB;
    return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  });

  const lineasMatriz: string[] = [];
  lineasMatriz.push('## Matriz requisito → pruebas');
  lineasMatriz.push('');
  lineasMatriz.push('| Requisito | Pruebas | Estado |');
  lineasMatriz.push('|---|---|---|');

  for (const req of reqsOrdenados) {
    const especial = filasEspeciales.get(req);
    if (especial) {
      lineasMatriz.push(especial);
      continue;
    }
    const entry = mapaReqPruebas.get(req);
    if (entry) {
      const idsLista = Array.from(entry.ids).sort((a, b) =>
        a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
      );
      const idsStr = idsLista.join(', ');
      let estadoIcono = '🟡';
      if (entry.pasaTodo) {
        estadoIcono = '✅';
      } else if (entry.algunaFalla) {
        estadoIcono = '❌';
      }
      lineasMatriz.push(`| ${req} | ${idsStr} | ${estadoIcono} |`);
    }
  }

  const textoMatrizNuevo = lineasMatriz.join('\n') + '\n';
  const regexMatriz = /## Matriz requisito → pruebas\n[\s\S]*?(?=\n## |$)/;
  if (regexMatriz.test(contenidoMarkdown)) {
    return contenidoMarkdown.replace(regexMatriz, textoMatrizNuevo);
  } else {
    if (contenidoMarkdown.includes('## Registro por checkpoint')) {
      return contenidoMarkdown.replace('## Registro por checkpoint', textoMatrizNuevo + '\n\n## Registro por checkpoint');
    }
    return contenidoMarkdown + '\n\n' + textoMatrizNuevo;
  }
}

export function regenerarCabecera(
  contenidoMarkdown: string,
  cpUltimo: string,
  hashGit: string,
  fecha: string
): string {
  const lineas = contenidoMarkdown.split('\n');
  const mapaResultados = new Map<string, { pasa: boolean }>();
  // Defectos distintos: un mismo DEF-xx-yy aparece también en la matriz y en las tablas de re-prueba (CP8.3, CP9.1).
  const defectos = new Set<string>();

  for (const linea of lineas) {
    const trimLine = linea.trim();
    const def = /^\| (DEF-\d+-\d+)\b/.exec(trimLine);
    if (def?.[1]) defectos.add(def[1]);
    if (trimLine.startsWith('|') && trimLine.includes('PR-')) {
      const celdas = trimLine.split('|').map((c) => c.trim());
      const c1 = celdas[1] ?? '';
      if (celdas.length >= 7 && c1.startsWith('PR-')) {
        const id = c1;
        const resStr = celdas[6] ?? '';
        const pasa = resStr.includes('✅');
        mapaResultados.set(id, { pasa });
      }
    }
  }

  const regexNotaRePrueba = /-\s*(PR-\d{2,3}-\d{3})\s*(✅|❌)/g;
  let match: RegExpExecArray | null;
  while ((match = regexNotaRePrueba.exec(contenidoMarkdown)) !== null) {
    const id = match[1] ?? '';
    const icono = match[2] ?? '';
    const prev = mapaResultados.get(id);
    if (prev && id && icono) {
      prev.pasa = icono === '✅';
    }
  }

  const n = mapaResultados.size;
  let p = 0;
  for (const info of mapaResultados.values()) {
    if (info.pasa) p++;
  }

  let pctCobertura = '—';
  const rutaCoverage = path.join(process.cwd(), 'coverage', 'coverage-summary.json');
  if (fs.existsSync(rutaCoverage)) {
    try {
      const covData = JSON.parse(fs.readFileSync(rutaCoverage, 'utf8'));
      if (covData && covData.total && covData.total.lines && typeof covData.total.lines.pct === 'number') {
        pctCobertura = `${covData.total.lines.pct}`;
      }
    } catch {
      // Ignorar
    }
  }

  const lineaResumen = `Resumen: ${n} pruebas · ${p} pasan · ${defectos.size} defectos encontrados y corregidos · cobertura ${pctCobertura} % líneas`;
  const lineaUltima = `Última actualización: ${cpUltimo} · sobre ${hashGit} · ${fecha}`;

  let nuevo = contenidoMarkdown;
  if (/^Resumen:.*$/m.test(nuevo)) {
    nuevo = nuevo.replace(/^Resumen:.*$/m, lineaResumen);
  }
  if (/^Última actualización:.*$/m.test(nuevo)) {
    nuevo = nuevo.replace(/^Última actualización:.*$/m, lineaUltima);
  }

  return nuevo;
}
