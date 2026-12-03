import { createHash, timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';
import { Unauthenticated } from '../../../../shared/errors.js';
import type { HttpOptions } from '../../options.js';

const digest = (value: string) => createHash('sha256').update(value, 'utf8').digest();

/**
 * `POST /internal/worker/tick`: una vuelta del worker, para donde no hay un proceso siempre encendido. La llama un
 * programador externo con `Authorization: Bearer <WORKER_TICK_SECRET>`; la comparación es en tiempo constante.
 * Responde 500 si alguna tarea falló, para que el programador lo registre.
 */
export function workerTickController(tick: NonNullable<HttpOptions['workerTick']>): RequestHandler {
  const expected = digest(`Bearer ${tick.secret}`);
  return async (req, res) => {
    if (!timingSafeEqual(digest(req.get('authorization') ?? ''), expected)) throw new Unauthenticated();
    const result = await tick.run();
    res.status(result.ok ? 200 : 500).json(result);
  };
}
