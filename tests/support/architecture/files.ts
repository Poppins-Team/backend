import * as fs from 'fs';
import * as path from 'path';

export function listarArchivosTs(dir: string): string[] {
  let results: string[] = [];
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        results = results.concat(listarArchivosTs(fullPath));
      } else if (entry.name.endsWith('.ts')) {
        results.push(fullPath.replace(/\\/g, '/'));
      }
    }
  } catch {
    // Directorio inaccesible
    return [];
  }
  return results;
}
