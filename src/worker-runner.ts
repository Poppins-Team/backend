import type { Logger } from './shared/log.js';

/** Las tareas periódicas del worker (CP7.2). */
export interface WorkerTasks {
  processOutbox(): Promise<{ published: number; retried: number; failed: number }>;
  expireHolds(): Promise<{ confirmed: number; cancelled: number }>;
  purgeIdempotency(): Promise<number>;
}

export interface WorkerOptions {
  logger: Logger;
  /** Cada cuánto se revisa la outbox (P4: un evento sale en ≤ 5 s). */
  outboxEveryMs?: number;
  /** Programador de retenciones vencidas: cada minuto (P5: ≤ 2 min). */
  holdsEveryMs?: number;
  /** Limpieza de `interno.idempotencia` vencida. */
  purgeEveryMs?: number;
}

export interface WorkerTickResult {
  ok: boolean;
  /** Resultado de cada tarea; `null` si falló (el detalle va al log). */
  tasks: { outbox: unknown; holds: unknown; idempotency: unknown };
}

/**
 * Una sola vuelta de las tres tareas, para donde no puede haber un proceso siempre encendido (Vercel): la dispara
 * `POST /internal/worker/tick`. El fallo de una tarea no impide las demás.
 */
export async function runWorkerTick(tasks: WorkerTasks, options: Pick<WorkerOptions, 'logger'>): Promise<WorkerTickResult> {
  let ok = true;
  const attempt = async (name: string, task: () => Promise<unknown>): Promise<unknown> => {
    try {
      return await task();
    } catch (err) {
      ok = false;
      options.logger.error({ task: name, err }, 'worker tick failed');
      return null;
    }
  };
  const outbox = await attempt('outbox', () => tasks.processOutbox());
  const holds = await attempt('retenciones', () => tasks.expireHolds());
  const idempotency = await attempt('idempotencia', () => tasks.purgeIdempotency());
  return { ok, tasks: { outbox, holds, idempotency } };
}

export interface RunningWorker {
  /** Apagado ordenado: no arranca más vueltas y espera a que terminen las que están en curso. */
  stop(): Promise<void>;
}

/**
 * Corre las tareas en bucles independientes. Cada vuelta empieza cuando termina la anterior (nunca se solapan) y
 * un error se registra sin detener el bucle: un fallo externo nunca tumba el worker.
 */
export function startWorker(tasks: WorkerTasks, options: WorkerOptions): RunningWorker {
  let stopped = false;
  const timers = new Set<NodeJS.Timeout>();
  const running = new Set<Promise<void>>();

  function loop(name: string, everyMs: number, task: () => Promise<unknown>): void {
    const tick = (): void => {
      if (stopped) return;
      const run = (async () => {
        try {
          const result = await task();
          options.logger.info({ task: name, result: result as Record<string, unknown> }, 'worker tick');
        } catch (err) {
          options.logger.error({ task: name, err }, 'worker tick failed');
        }
      })();
      running.add(run);
      void run.finally(() => {
        running.delete(run);
        if (stopped) return;
        const t = setTimeout(() => { timers.delete(t); tick(); }, everyMs);
        timers.add(t);
      });
    };
    tick();
  }

  loop('outbox', options.outboxEveryMs ?? 1_000, () => tasks.processOutbox());
  loop('retenciones', options.holdsEveryMs ?? 60_000, () => tasks.expireHolds());
  loop('idempotencia', options.purgeEveryMs ?? 3_600_000, () => tasks.purgeIdempotency());

  return {
    async stop() {
      stopped = true;
      for (const t of timers) clearTimeout(t);
      timers.clear();
      await Promise.all([...running]);
    },
  };
}
