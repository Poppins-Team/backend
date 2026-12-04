import express from 'express';
import { createApp } from './src/app.js';
import { createContainer } from './src/composition/container.js';
import { loadConfig } from './src/config/config.js';

/**
 * Entrada para Vercel (docs/vercel-deploy.md): exporta la app en lugar de abrir un puerto. En local y en un servidor
 * propio se sigue usando `src/server.ts` (`npm run dev` / `npm start`). Vercel busca este archivo antes que `src/` y
 * exige que importe `express`.
 * Si falta una variable, `loadConfig` lanza nombrándola, sin mostrar valores.
 */
const app = express();
app.disable('x-powered-by');
app.use(createApp(createContainer(loadConfig(process.env))));

export default app;
