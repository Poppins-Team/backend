import type { Clock } from '../../shared/clock.js';
import type { ComponentProbe } from '../../domain/health/ports.js';
import { combineStatuses, type ComponentStatus } from '../../domain/health/health-status.js';
import type { HealthQuery, HealthStatus } from './contract.js';

export interface HealthQueryDependencies {
  probes: readonly ComponentProbe[];
  clock: Clock;
  /** Tiempo máximo por sonda; si se supera, el componente cuenta como 'falla'. Por defecto 2000 ms. */
  timeoutMs?: number;
}

async function checkWithTimeout(probe: ComponentProbe, timeoutMs: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });
  try {
    return await Promise.race([probe.check(), expired]);
  } finally {
    clearTimeout(timer);
  }
}

/** Nunca lanza: una sonda que devuelve false, lanza o vence cuenta como 'falla'. */
export function createHealthQuery(dep: HealthQueryDependencies): HealthQuery {
  const timeoutMs = dep.timeoutMs ?? 2000;
  return async (): Promise<HealthStatus> => {
    const results = await Promise.allSettled(dep.probes.map((s) => checkWithTimeout(s, timeoutMs)));

    const components: Record<string, ComponentStatus> = {};
    results.forEach((res, index) => {
      const probe = dep.probes[index];
      if (!probe) return;
      const ok = res.status === 'fulfilled' && res.value === true;
      components[probe.name] = ok ? 'ok' : 'falla';
    });

    return {
      estado: combineStatuses(components),
      componentes: components,
      fecha: dep.clock.now().toISOString(),
    };
  };
}
