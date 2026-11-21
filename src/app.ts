import express from 'express';
import type { CasosDeUso } from './aplicacion/casos-de-uso.js';
import { crearRouterV1 } from './interfaces/http/rutas/v1/index.js';

export function crearApp(casos: CasosDeUso): import('express').Application {
  const app = express();
  app.disable('x-powered-by');
  app.use('/api/v1', crearRouterV1(casos));
  return app;
}