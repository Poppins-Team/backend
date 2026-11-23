import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Centavos } from '../../shared/money.js';
import { Conflicto, NoAutenticado, ServicioExternoNoDisponible } from '../../shared/errors.js';
import type { Reloj } from '../../shared/clock.js';
import type {
  DatosReembolso,
  DatosSesionPago,
  EstadoTransaccion,
  NotificacionVerificada,
  PasarelaPago,
  SesionPago,
} from '../../domain/payments/payment-gateway.js';

/**
 * Pasarela simulada (D-13). Se comporta como una pasarela con página alojada:
 * - `crearSesion` devuelve la URL de su página (`/api/v1/pasarela-simulada/pagar/<ref>`, CP3.4);
 * - al resolverse un pago, emite una notificación firmada con HMAC-SHA256: cabecera `t=<unix>,v1=<hex>` sobre
 *   `<t>.<cuerpo>`, con tolerancia de 5 minutos contra repeticiones;
 * - responde consultas de servidor a servidor y reembolsos idempotentes.
 * El estado vive en memoria del proceso (una sola instancia en el piloto). Nunca recibe números de tarjeta.
 */
export const CABECERA_FIRMA = 'x-pasarela-firma';

export type ComportamientoPasarela = 'normal' | 'sin_respuesta';

interface Transaccion {
  monto: Centavos;
  resultado: 'pendiente' | 'aprobado' | 'rechazado';
  fecha: Date | null;
  expira: Date;
  reembolsado: Centavos;
  reembolsos: Map<string, Centavos>;
}

export interface OpcionesPasarelaSimulada {
  secretoFirma: string;
  /** URL pública de la API, para armar la URL de la página alojada. */
  urlBaseApi: string;
  reloj: Reloj;
  toleranciaSegundos?: number;
  vigenciaMinutos?: number;
}

export class PasarelaSimulada implements PasarelaPago {
  private readonly transacciones = new Map<string, Transaccion>();
  /** Bóveda simulada: token → últimos 4 dígitos. La página de tokenización nunca recibe el número completo. */
  private readonly tokens = new Map<string, string>();
  private comportamiento: ComportamientoPasarela = 'normal';
  private readonly tolerancia: number;
  private readonly vigenciaMs: number;

  constructor(private readonly opciones: OpcionesPasarelaSimulada) {
    if (opciones.secretoFirma.length < 32) throw new RangeError('El secreto de firma debe tener al menos 32 caracteres');
    this.tolerancia = opciones.toleranciaSegundos ?? 300;
    this.vigenciaMs = (opciones.vigenciaMinutos ?? 25) * 60_000;
  }

  // ---------------------------------------------------------------- puerto

  async crearSesion(datos: DatosSesionPago): Promise<SesionPago> {
    this.exigirRespuesta();
    const existente = this.transacciones.get(datos.referencia);
    if (existente && existente.monto !== datos.monto) {
      throw new Conflicto('La referencia ya existe con otro monto', 'referencia_repetida');
    }
    const tx = existente ?? {
      monto: datos.monto,
      resultado: 'pendiente' as const,
      fecha: null,
      expira: new Date(this.opciones.reloj.ahora().getTime() + this.vigenciaMs),
      reembolsado: 0,
      reembolsos: new Map<string, Centavos>(),
    };
    this.transacciones.set(datos.referencia, tx);
    return {
      referencia: datos.referencia,
      urlPagina: `${this.opciones.urlBaseApi}/api/v1/pasarela-simulada/pagar/${encodeURIComponent(datos.referencia)}`,
      expira: tx.expira,
    };
  }

  verificarNotificacion(cuerpoCrudo: string, cabeceraFirma: string | undefined): NotificacionVerificada {
    const invalida = () => new NoAutenticado('Notificación con firma inválida', 'firma_invalida');
    const partes = Object.fromEntries((cabeceraFirma ?? '').split(',').map((p) => p.trim().split('=', 2) as [string, string]));
    const t = Number(partes.t);
    const v1 = partes.v1 ?? '';
    if (!Number.isInteger(t) || !/^[0-9a-f]{64}$/.test(v1)) throw invalida();
    const ahora = Math.floor(this.opciones.reloj.ahora().getTime() / 1000);
    if (Math.abs(ahora - t) > this.tolerancia) throw invalida();
    const esperada = Buffer.from(this.firmarCon(t, cuerpoCrudo), 'hex');
    const recibida = Buffer.from(v1, 'hex');
    if (esperada.length !== recibida.length || !timingSafeEqual(esperada, recibida)) throw invalida();

    let datos: unknown;
    try {
      datos = JSON.parse(cuerpoCrudo);
    } catch {
      throw invalida();
    }
    const { referencia, resultado } = (datos ?? {}) as { referencia?: unknown; resultado?: unknown };
    if (typeof referencia !== 'string' || (resultado !== 'aprobado' && resultado !== 'rechazado')) throw invalida();
    return { referencia, resultado };
  }

  async consultar(referencia: string): Promise<EstadoTransaccion> {
    this.exigirRespuesta();
    const tx = this.transacciones.get(referencia);
    if (!tx) throw new Conflicto('La pasarela no conoce esa referencia', 'referencia_desconocida');
    return { referencia, resultado: tx.resultado, monto: tx.monto, fecha: tx.fecha };
  }

  async reembolsar(datos: DatosReembolso): Promise<{ resultado: 'aprobado' | 'rechazado'; referenciaReembolso: string }> {
    this.exigirRespuesta();
    const tx = this.transacciones.get(datos.referencia);
    if (!tx || tx.resultado !== 'aprobado') return { resultado: 'rechazado', referenciaReembolso: datos.referenciaReembolso };
    if (tx.reembolsos.has(datos.referenciaReembolso)) {
      // Idempotente: la misma referencia de reembolso no reembolsa dos veces.
      return { resultado: 'aprobado', referenciaReembolso: datos.referenciaReembolso };
    }
    if (!Number.isSafeInteger(datos.monto) || datos.monto <= 0 || tx.reembolsado + datos.monto > tx.monto) {
      return { resultado: 'rechazado', referenciaReembolso: datos.referenciaReembolso };
    }
    tx.reembolsos.set(datos.referenciaReembolso, datos.monto);
    tx.reembolsado += datos.monto;
    return { resultado: 'aprobado', referenciaReembolso: datos.referenciaReembolso };
  }

  async consultarToken(token: string): Promise<{ ultimosDigitos: string } | null> {
    this.exigirRespuesta();
    const ultimos = this.tokens.get(token);
    return ultimos === undefined ? null : { ultimosDigitos: ultimos };
  }

  // ---------------------------------------------------------------- control (página simulada y pruebas)

  /** Página de tokenización simulada (CP3.2): guarda los últimos 4 dígitos y devuelve un token opaco. */
  tokenizar(ultimosDigitos: string): string {
    if (!/^\d{4}$/.test(ultimosDigitos)) throw new RangeError('Se esperan 4 dígitos');
    const token = `tok_sim_${randomBytes(12).toString('hex')}`;
    this.tokens.set(token, ultimosDigitos);
    return token;
  }

  /**
   * Resuelve un pago como lo haría el hogar en la página alojada y devuelve la notificación firmada que la pasarela
   * enviaría a `POST /pagos/notificacion`.
   */
  resolver(referencia: string, resultado: 'aprobado' | 'rechazado'): { cuerpo: string; firma: string } {
    const tx = this.transacciones.get(referencia);
    if (!tx) throw new Conflicto('La pasarela no conoce esa referencia', 'referencia_desconocida');
    if (tx.resultado === 'pendiente') {
      tx.resultado = resultado;
      tx.fecha = this.opciones.reloj.ahora();
    }
    const cuerpo = JSON.stringify({ referencia, resultado: tx.resultado, fecha: tx.fecha?.toISOString() });
    return { cuerpo, firma: this.firmar(cuerpo) };
  }

  /** Firma un cuerpo con la hora actual del reloj (formato de la cabecera `x-pasarela-firma`). */
  firmar(cuerpo: string): string {
    const t = Math.floor(this.opciones.reloj.ahora().getTime() / 1000);
    return `t=${t},v1=${this.firmarCon(t, cuerpo)}`;
  }

  /** `sin_respuesta`: crearSesion, consultar y reembolsar fallan como si la pasarela no contestara. */
  fijarComportamiento(c: ComportamientoPasarela): void {
    this.comportamiento = c;
  }

  // ---------------------------------------------------------------- interno

  private firmarCon(t: number, cuerpo: string): string {
    return createHmac('sha256', this.opciones.secretoFirma).update(`${t}.${cuerpo}`, 'utf8').digest('hex');
  }

  private exigirRespuesta(): void {
    if (this.comportamiento === 'sin_respuesta') {
      throw new ServicioExternoNoDisponible('La pasarela de pago no respondió', 'pasarela_no_disponible');
    }
  }
}
