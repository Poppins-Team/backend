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
          options.logger.info({ tarea: name, resultado: result as Record<string, unknown> }, 'vuelta del worker');
        } catch (err) {
          options.logger.error({ tarea: name, err }, 'falló una vuelta del worker');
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
