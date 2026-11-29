import type { Pool } from 'pg';
import type { Transaction } from '../../../domain/common/unit-of-work.js';
import type { NewPaymentMethod, PaymentMethod, PaymentMethods, PaymentMethodType } from '../../../domain/payments/repositories/payment-methods.js';
import type { Mandate } from '../../../shared/mandate.js';
import type { FieldCipher } from '../../db/field-cipher.js';
import { PgRepository } from '../pg-repository.js';

/** Métodos de pago (módulo payments, §5.3). Toda consulta lleva `id_usuario` (RS-07). */
export const MANDATE: Mandate = 'LE';

/** Contextos del cifrado (RS-15): un valor cifrado para una columna no se descifra en otra. */
export const TOKEN_CONTEXT = 'metodo_pago.token_pasarela';
export const LAST_DIGITS_CONTEXT = 'metodo_pago.ultimos_digitos';

interface Row {
  id_metodo_pago: string;
  metodo_pago_tipo: PaymentMethodType;
  ultimos_digitos: string | null;
  vencimiento: string | null;
  marca: PaymentMethod['brand'];
  es_predeterminado: boolean;
  fecha_creacion: Date;
}

/** Nunca se selecciona `token_pasarela`: no sale de la base por ninguna lectura (RS-15). */
const COLUMNS = 'id_metodo_pago, metodo_pago_tipo, ultimos_digitos, marca, vencimiento, es_predeterminado, fecha_creacion';

export class PaymentMethodsPg extends PgRepository implements PaymentMethods {
  constructor(pool: Pool, private readonly cipher: FieldCipher) {
    super(pool);
  }

  private toMethod(r: Row): PaymentMethod {
    return {
      paymentMethodId: r.id_metodo_pago, type: r.metodo_pago_tipo,
      lastDigits: r.ultimos_digitos === null ? null : this.cipher.decrypt(r.ultimos_digitos, LAST_DIGITS_CONTEXT),
      brand: r.marca, expiry: r.vencimiento, isDefault: r.es_predeterminado, createdAt: r.fecha_creacion,
    };
  }

  async list(userId: string): Promise<PaymentMethod[]> {
    const r = await this.query<Row>(undefined,
      `select ${COLUMNS} from public.metodo_pago where id_usuario = $1 order by es_predeterminado desc, fecha_creacion, id_metodo_pago`, [userId]);
    return r.rows.map((row) => this.toMethod(row));
  }

  async get(userId: string, paymentMethodId: string): Promise<PaymentMethod | null> {
    const r = await this.query<Row>(undefined,
      `select ${COLUMNS} from public.metodo_pago where id_usuario = $1 and id_metodo_pago = $2`, [userId, paymentMethodId]);
    return r.rows[0] ? this.toMethod(r.rows[0]) : null;
  }

  async add(userId: string, m: NewPaymentMethod, tx: Transaction): Promise<string> {
    const r = await this.query<{ id: string }>(tx,
      `insert into public.metodo_pago (id_usuario, metodo_pago_tipo, ultimos_digitos, vencimiento, token_pasarela, es_predeterminado, marca)
       values ($1, $2::public.metodo_pago_tipo, $3, $4, $5, $6, $7) returning id_metodo_pago as id`,
      [userId, m.type, this.cipher.encrypt(m.lastDigits, LAST_DIGITS_CONTEXT), m.expiry ?? null,
        this.cipher.encrypt(m.gatewayToken, TOKEN_CONTEXT), m.isDefault, m.brand ?? null]);
    return r.rows[0]!.id;
  }

  async count(userId: string, tx: Transaction): Promise<number> {
    const r = await this.query<{ n: number }>(tx, 'select count(*)::int as n from public.metodo_pago where id_usuario = $1', [userId]);
    return r.rows[0]?.n ?? 0;
  }

  async clearDefault(userId: string, tx: Transaction): Promise<void> {
    await this.query(tx, 'update public.metodo_pago set es_predeterminado = false where id_usuario = $1 and es_predeterminado', [userId]);
  }

  async setDefault(userId: string, paymentMethodId: string, tx: Transaction): Promise<boolean> {
    const r = await this.query(tx,
      'update public.metodo_pago set es_predeterminado = true where id_usuario = $1 and id_metodo_pago = $2', [userId, paymentMethodId]);
    return (r.rowCount ?? 0) > 0;
  }

  async gatewayToken(userId: string, paymentMethodId: string): Promise<{ type: PaymentMethodType; token: string } | null> {
    const row = (await this.query<{ metodo_pago_tipo: PaymentMethodType; token_pasarela: string | null }>(undefined,
      'select metodo_pago_tipo, token_pasarela from public.metodo_pago where id_usuario = $1 and id_metodo_pago = $2', [userId, paymentMethodId])).rows[0];
    if (!row?.token_pasarela) return null;
    return { type: row.metodo_pago_tipo, token: this.cipher.decrypt(row.token_pasarela, TOKEN_CONTEXT) };
  }

  async delete(userId: string, paymentMethodId: string, tx: Transaction): Promise<boolean> {
    const r = await this.query(tx, 'delete from public.metodo_pago where id_usuario = $1 and id_metodo_pago = $2', [userId, paymentMethodId]);
    return (r.rowCount ?? 0) > 0;
  }
}
