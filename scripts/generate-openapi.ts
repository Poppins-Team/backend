import fs from 'node:fs';
import path from 'node:path';
import { textoOpenApi } from './support/openapi.js';

/** Escribe `docs/openapi.yaml` a partir de los esquemas zod (D-12). */
const destino = path.resolve(process.cwd(), 'docs', 'openapi.yaml');
fs.mkdirSync(path.dirname(destino), { recursive: true });
fs.writeFileSync(destino, textoOpenApi(), 'utf8');
console.log(`OpenAPI escrito en ${path.relative(process.cwd(), destino)}`);
