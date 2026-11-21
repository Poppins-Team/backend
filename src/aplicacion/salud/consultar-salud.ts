import type { Reloj } from '../../compartido/reloj.js';
import type { SondaComponente } from '../../dominio/salud/puertos.js';
import { combinarEstados, type EstadoComponente } from '../../dominio/salud/estado-salud.js';
import type { ConsultarSalud, EstadoSalud } from './contrato.js';

export interface DependenciasConsultarSalud {
  sondas: readonly SondaComponente[];
  reloj: Reloj;
}

export function crearConsultarSalud(dep: DependenciasConsultarSalud): ConsultarSalud {
  return async (): Promise<EstadoSalud> => {
    const resultados = await Promise.allSettled(
      dep.sondas.map((s) => s.comprobar())
    );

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