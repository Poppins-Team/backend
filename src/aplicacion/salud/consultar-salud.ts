import type { Reloj } from '../../compartido/reloj.js';
import type { SondaComponente } from '../../dominio/salud/puertos.js';
import { combinarEstados, type EstadoComponente } from '../../dominio/salud/estado-salud.js';
import type { ConsultarSalud, EstadoSalud } from './contrato.js';

export interface DependenciasConsultarSalud {
  sondas: readonly SondaComponente[];
  reloj: Reloj;
  /** Tiempo máximo por sonda; si se supera, el componente cuenta como 'falla'. Por defecto 2000 ms. */
  limiteMs?: number;
}

async function comprobarConLimite(sonda: SondaComponente, limiteMs: number): Promise<boolean> {
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  const vencida = new Promise<boolean>((resolver) => {
    temporizador = setTimeout(() => resolver(false), limiteMs);
  });
  try {
    return await Promise.race([sonda.comprobar(), vencida]);
  } finally {
    clearTimeout(temporizador);
  }
}

/** Nunca lanza: una sonda que devuelve false, lanza o vence cuenta como 'falla'. */
export function crearConsultarSalud(dep: DependenciasConsultarSalud): ConsultarSalud {
  const limiteMs = dep.limiteMs ?? 2000;
  return async (): Promise<EstadoSalud> => {
    const resultados = await Promise.allSettled(dep.sondas.map((s) => comprobarConLimite(s, limiteMs)));

    const componentes: Record<string, EstadoComponente> = {};
    resultados.forEach((res, index) => {
      const sonda = dep.sondas[index];
      if (!sonda) return;
      const ok = res.status === 'fulfilled' && res.value === true;
      componentes[sonda.nombre] = ok ? 'ok' : 'falla';
    });

    return {
      estado: combinarEstados(componentes),
      componentes,
      fecha: dep.reloj.ahora().toISOString(),
    };
  };
}
