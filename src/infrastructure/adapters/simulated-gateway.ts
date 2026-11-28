import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Cents } from '../../shared/money.js';
import { Conflict, Unauthenticated, ExternalServiceUnavailable } from '../../shared/errors.js';
import type { Clock } from '../../shared/clock.js';
import type {
  RefundData,
  PaymentSessionData,
  TransactionStatus,
  VerifiedNotification,
  PaymentGateway,
  PaymentSession,
} from '../../domain/payments/payment-gateway.js';

/**
 * Pasarela simulada (D-13). Se comporta como una pasarela con página alojada:
 * - `createSession` devuelve la URL de su página (`/api/v1/pasarela-simulada/pagar/<ref>`, CP3.4);
 * - al resolverse un pago, emite una notificación firmada con HMAC-SHA256: cabecera `t=<unix>,v1=<hex>` sobre
 *   `<t>.<cuerpo>`, con tolerancia de 5 minutos contra repeticiones;
 * - responde consultas de servidor a servidor y reembolsos idempotentes.
 * El estado vive en memoria del proceso (una sola instancia en el piloto). Nunca recibe números de tarjeta.
 */
export const SIGNATURE_HEADER = 'x-pasarela-firma';

export type GatewayBehavior = 'normal' | 'sin_respuesta';

interface Transaction {
  amount: Cents;
  result: 'pendiente' | 'aprobado' | 'rechazado';
  date: Date | null;
  expiresAt: Date;
  refunded: Cents;
  refunds: Map<string, Cents>;
}

export interface SimulatedGatewayOptions {
  signatureSecret: string;
  /** URL pública de la API, para armar la URL de la página alojada. */
  urlBaseApi: string;
  clock: Clock;
  toleranceSeconds?: number;
  validityMinutes?: number;
}

export class SimulatedGateway implements PaymentGateway {
  private readonly transactions = new Map<string, Transaction>();
  /** Bóveda simulada: token → últimos 4 dígitos. La página de tokenización nunca recibe el número completo. */
  private readonly tokens = new Map<string, string>();
  private behavior: GatewayBehavior = 'normal';
  private readonly tolerance: number;
  private readonly validityMs: number;

  constructor(private readonly options: SimulatedGatewayOptions) {
    if (options.signatureSecret.length < 32) throw new RangeError('El secreto de firma debe tener al menos 32 caracteres');
    this.tolerance = options.toleranceSeconds ?? 300;
    this.validityMs = (options.validityMinutes ?? 25) * 60_000;
  }

  // ---------------------------------------------------------------- puerto

  async createSession(data: PaymentSessionData): Promise<PaymentSession> {
    this.requireResponse();
    const existing = this.transactions.get(data.reference);
    if (existing && existing.amount !== data.amount) {
      throw new Conflict('La referencia ya existe con otro monto', 'duplicate_reference');
    }
    const tx = existing ?? {
      amount: data.amount,
      result: 'pendiente' as const,
      date: null,
      expiresAt: new Date(this.options.clock.now().getTime() + this.validityMs),
      refunded: 0,
      refunds: new Map<string, Cents>(),
    };
    this.transactions.set(data.reference, tx);
    return {
      reference: data.reference,
      pageUrl: `${this.options.urlBaseApi}/api/v1/pasarela-simulada/pagar/${encodeURIComponent(data.reference)}`,
      expiresAt: tx.expiresAt,
    };
  }

  verifyNotification(rawBody: string, signatureHeader: string | undefined): VerifiedNotification {
    const invalid = () => new Unauthenticated('Notificación con firma inválida', 'invalid_signature');
    const parts = Object.fromEntries((signatureHeader ?? '').split(',').map((p) => p.trim().split('=', 2) as [string, string]));
    const t = Number(parts.t);
    const v1 = parts.v1 ?? '';
    if (!Number.isInteger(t) || !/^[0-9a-f]{64}$/.test(v1)) throw invalid();
    const now = Math.floor(this.options.clock.now().getTime() / 1000);
    if (Math.abs(now - t) > this.tolerance) throw invalid();
    const expected = Buffer.from(this.signWith(t, rawBody), 'hex');
    const received = Buffer.from(v1, 'hex');
    if (expected.length !== received.length || !timingSafeEqual(expected, received)) throw invalid();

    let data: unknown;
    try {
      data = JSON.parse(rawBody);
    } catch {
      throw invalid();
    }
    const { referencia: reference, resultado: result } = (data ?? {}) as { referencia?: unknown; resultado?: unknown };
    if (typeof reference !== 'string' || (result !== 'aprobado' && result !== 'rechazado')) throw invalid();
    return { reference, result };
  }

  async query(reference: string): Promise<TransactionStatus> {
    this.requireResponse();
    const tx = this.transactions.get(reference);
    if (!tx) throw new Conflict('La pasarela no conoce esa referencia', 'unknown_reference');
    return { reference, result: tx.result, amount: tx.amount, date: tx.date };
  }

  async refund(data: RefundData): Promise<{ result: 'aprobado' | 'rechazado'; refundReference: string }> {
    this.requireResponse();
    const tx = this.transactions.get(data.reference);
    if (!tx || tx.result !== 'aprobado') return { result: 'rechazado', refundReference: data.refundReference };
    if (tx.refunds.has(data.refundReference)) {
      // Idempotente: la misma referencia de reembolso no reembolsa dos veces.
      return { result: 'aprobado', refundReference: data.refundReference };
    }
    if (!Number.isSafeInteger(data.amount) || data.amount <= 0 || tx.refunded + data.amount > tx.amount) {
      return { result: 'rechazado', refundReference: data.refundReference };
    }
    tx.refunds.set(data.refundReference, data.amount);
    tx.refunded += data.amount;
    return { result: 'aprobado', refundReference: data.refundReference };
  }

  async queryToken(token: string): Promise<{ lastDigits: string } | null> {
    this.requireResponse();
    const last = this.tokens.get(token);
    return last === undefined ? null : { lastDigits: last };
  }

  // ---------------------------------------------------------------- control (página simulada y pruebas)

  /** Página de tokenización simulada (CP3.2): guarda los últimos 4 dígitos y devuelve un token opaco. */
  tokenize(lastDigits: string): string {
    if (!/^\d{4}$/.test(lastDigits)) throw new RangeError('Se esperan 4 dígitos');
    const token = `tok_sim_${randomBytes(12).toString('hex')}`;
    this.tokens.set(token, lastDigits);
    return token;
  }

  /**
   * Resuelve un pago como lo haría el hogar en la página alojada y devuelve la notificación firmada que la pasarela
   * enviaría a `POST /pagos/notificacion`.
   */
  resolve(reference: string, result: 'aprobado' | 'rechazado'): { cuerpo: string; firma: string } {
    const tx = this.transactions.get(reference);
    if (!tx) throw new Conflict('La pasarela no conoce esa referencia', 'unknown_reference');
    if (tx.result === 'pendiente') {
      tx.result = result;
      tx.date = this.options.clock.now();
    }
    const body = JSON.stringify({ referencia: reference, resultado: tx.result, fecha: tx.date?.toISOString() });
    return { cuerpo: body, firma: this.sign(body) };
  }

  /** Firma un cuerpo con la hora actual del reloj (formato de la cabecera `x-pasarela-firma`). */
  sign(body: string): string {
    const t = Math.floor(this.options.clock.now().getTime() / 1000);
    return `t=${t},v1=${this.signWith(t, body)}`;
  }

  /** `sin_respuesta`: crearSesion, consultar y reembolsar fallan como si la pasarela no contestara. */
  setBehavior(c: GatewayBehavior): void {
    this.behavior = c;
  }

  // ---------------------------------------------------------------- interno

  private signWith(t: number, body: string): string {
    return createHmac('sha256', this.options.signatureSecret).update(`${t}.${body}`, 'utf8').digest('hex');
  }

  private requireResponse(): void {
    if (this.behavior === 'sin_respuesta') {
      throw new ExternalServiceUnavailable('La pasarela de pago no respondió', 'gateway_unavailable');
    }
  }
}
