import fs from 'node:fs';
import path from 'node:path';
import { openApiText } from './support/openapi.js';

/** Escribe `docs/openapi.yaml` a partir de los esquemas zod (D-12). */
const destination = path.resolve(process.cwd(), 'docs', 'openapi.yaml');
fs.mkdirSync(path.dirname(destination), { recursive: true });
fs.writeFileSync(destination, openApiText(), 'utf8');
console.log(`OpenAPI escrito en ${path.relative(process.cwd(), destination)}`);
