import type { Pool } from 'pg';
import type { Transaccion } from '../../../domain/common/unit-of-work.js';
import type { NewReview, ReviewModeration, Reviews, ReviewTag, ReviewView } from '../../../domain/reviews/repositories/reviews.js';
import type { Mandato } from '../../../shared/mandate.js';
import { RepositorioPg } from '../pg-repository.js';

/** `resena` y `resena_etiqueta` (módulo reviews, §5.3). La reputación de la empresa la recalcula el trigger (ER §4.3). */
export const MANDATO: Mandato = 'LE';

interface ReviewRow {
  id_resena: string;
  id_reserva: string;
  id_empresa: string;
  nombre_comercial: string;
  calificacion: number;
  comentario: string | null;
  estado_moderacion: ReviewView['moderation'];
  fecha_creacion: Date;
  etiquetas: ReviewTag[] | null;
}

const SELECT_REVIEW = `
  select rs.id_resena, rs.id_reserva, r.id_empresa, e.nombre_comercial, rs.calificacion, rs.comentario,
         rs.estado_moderacion, rs.fecha_creacion,
         array(select re.etiqueta::text from public.resena_etiqueta re where re.id_resena = rs.id_resena order by re.etiqueta) as etiquetas
    from public.resena rs
    join public.reserva r on r.id_reserva = rs.id_reserva
    join public.empresa e on e.id_empresa = r.id_empresa`;

const toView = (row: ReviewRow): ReviewView => ({
  reviewId: row.id_resena, bookingId: row.id_reserva, companyId: row.id_empresa, companyName: row.nombre_comercial,
  rating: row.calificacion, comment: row.comentario, tags: row.etiquetas ?? [], moderation: row.estado_moderacion, createdAt: row.fecha_creacion,
});

export class ReviewsPg extends RepositorioPg implements Reviews, ReviewModeration {
  constructor(pool: Pool) {
    super(pool);
  }

  async insert(review: NewReview, tx: Transaccion): Promise<{ reviewId: string } | null> {
    // `on conflict do nothing`: una segunda reseña no aborta la transacción; el servicio responde 409.
    const r = await this.consultar<{ id_resena: string }>(tx,
      `insert into public.resena (id_reserva, calificacion, comentario) values ($1, $2, $3)
       on conflict (id_reserva) do nothing returning id_resena`, [review.bookingId, review.rating, review.comment]);
    const reviewId = r.rows[0]?.id_resena;
    if (!reviewId) return null;
    if (review.tags.length > 0) {
      await this.consultar(tx,
        'insert into public.resena_etiqueta (id_resena, etiqueta) select $1, unnest($2::public.etiqueta_resena[])', [reviewId, [...review.tags]]);
    }
    return { reviewId };
  }

  async getForHousehold(householdId: string, reviewId: string, tx?: Transaccion): Promise<ReviewView | null> {
    const row = (await this.consultar<ReviewRow>(tx, `${SELECT_REVIEW} where rs.id_resena = $2 and r.id_usuario = $1`, [householdId, reviewId])).rows[0];
    return row ? toView(row) : null;
  }

  async report(companyId: string, reviewId: string, tx: Transaccion): Promise<'reported' | 'not_found' | 'not_visible'> {
    const current = (await this.consultar<{ estado_moderacion: string }>(tx,
      `select rs.estado_moderacion from public.resena rs join public.reserva r on r.id_reserva = rs.id_reserva
        where rs.id_resena = $2 and r.id_empresa = $1 for update of rs`, [companyId, reviewId])).rows[0];
    if (!current) return 'not_found';
    if (current.estado_moderacion !== 'visible') return 'not_visible';
    await this.consultar(tx, "update public.resena set estado_moderacion = 'reportada' where id_resena = $1 and estado_moderacion = 'visible'", [reviewId]);
    return 'reported';
  }

  async listForAdmin(filter: { moderation?: ReviewView['moderation'] }, page: { limit: number; offset: number }): Promise<{ items: ReviewView[]; total: number }> {
    const where = 'where ($1::public.estado_moderacion_resena is null or rs.estado_moderacion = $1::public.estado_moderacion_resena)';
    const [rows, count] = await Promise.all([
      this.consultar<ReviewRow>(undefined, `${SELECT_REVIEW} ${where} order by rs.fecha_creacion desc, rs.id_resena limit $2 offset $3`,
        [filter.moderation ?? null, page.limit, page.offset]),
      this.consultar<{ n: number }>(undefined, `select count(*)::int as n from public.resena rs ${where}`, [filter.moderation ?? null]),
    ]);
    return { items: rows.rows.map(toView), total: count.rows[0]?.n ?? 0 };
  }

  async getForAdmin(reviewId: string, tx?: Transaccion): Promise<ReviewView | null> {
    const row = (await this.consultar<ReviewRow>(tx, `${SELECT_REVIEW} where rs.id_resena = $1`, [reviewId])).rows[0];
    return row ? toView(row) : null;
  }

  async moderate(reviewId: string, state: 'visible' | 'oculta', tx: Transaccion): Promise<boolean> {
    const r = await this.consultar(tx,
      'update public.resena set estado_moderacion = $2::public.estado_moderacion_resena where id_resena = $1', [reviewId, state]);
    return (r.rowCount ?? 0) > 0;
  }

  async listForHousehold(householdId: string, page: { limit: number; offset: number }): Promise<{ items: ReviewView[]; total: number }> {
    const [rows, count] = await Promise.all([
      this.consultar<ReviewRow>(undefined,
        `${SELECT_REVIEW} where r.id_usuario = $1 order by rs.fecha_creacion desc, rs.id_resena limit $2 offset $3`, [householdId, page.limit, page.offset]),
      this.consultar<{ n: number }>(undefined,
        'select count(*)::int as n from public.resena rs join public.reserva r on r.id_reserva = rs.id_reserva where r.id_usuario = $1', [householdId]),
    ]);
    return { items: rows.rows.map(toView), total: count.rows[0]?.n ?? 0 };
  }
}
