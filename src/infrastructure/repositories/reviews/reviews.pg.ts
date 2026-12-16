import type { Pool } from 'pg';
import type { Transaction } from '../../../domain/common/unit-of-work.js';
import type { AdminReviewFilter, NewReview, ReviewModeration, Reviews, ReviewTag, ReviewView } from '../../../domain/reviews/repositories/reviews.js';
import { orderClause } from '../../../shared/list-query.js';
import type { Mandate } from '../../../shared/mandate.js';
import { PgRepository } from '../pg-repository.js';

/** `resena` y `resena_etiqueta` (módulo reviews, §5.3). La reputación de la empresa la recalcula el trigger (ER §4.3). */
export const MANDATE: Mandate = 'LE';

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
  motivo_reporte: string | null;
  fecha_reporte: Date | null;
}

const SELECT_REVIEW = `
  select rs.id_resena, rs.id_reserva, r.id_empresa, e.nombre_comercial, rs.calificacion, rs.comentario,
         rs.estado_moderacion, rs.fecha_creacion, rs.motivo_reporte, rs.fecha_reporte,
         array(select re.etiqueta::text from public.resena_etiqueta re where re.id_resena = rs.id_resena order by re.etiqueta) as etiquetas
    from public.resena rs
    join public.reserva r on r.id_reserva = rs.id_reserva
    join public.empresa e on e.id_empresa = r.id_empresa`;

const toView = (row: ReviewRow): ReviewView => ({
  reviewId: row.id_resena, bookingId: row.id_reserva, companyId: row.id_empresa, companyName: row.nombre_comercial,
  rating: row.calificacion, comment: row.comentario, tags: row.etiquetas ?? [], moderation: row.estado_moderacion, createdAt: row.fecha_creacion,
  ...(row.motivo_reporte ? { reportReason: row.motivo_reporte } : {}), ...(row.fecha_reporte ? { reportedAt: row.fecha_reporte } : {}),
});

export class ReviewsPg extends PgRepository implements Reviews, ReviewModeration {
  constructor(pool: Pool) {
    super(pool);
  }

  async insert(review: NewReview, tx: Transaction): Promise<{ reviewId: string } | null> {
    // `on conflict do nothing`: una segunda reseña no aborta la transacción; el servicio responde 409.
    const r = await this.query<{ id_resena: string }>(tx,
      `insert into public.resena (id_reserva, calificacion, comentario) values ($1, $2, $3)
       on conflict (id_reserva) do nothing returning id_resena`, [review.bookingId, review.rating, review.comment]);
    const reviewId = r.rows[0]?.id_resena;
    if (!reviewId) return null;
    if (review.tags.length > 0) {
      await this.query(tx,
        'insert into public.resena_etiqueta (id_resena, etiqueta) select $1, unnest($2::public.etiqueta_resena[])', [reviewId, [...review.tags]]);
    }
    return { reviewId };
  }

  async getForHousehold(householdId: string, reviewId: string, tx?: Transaction): Promise<ReviewView | null> {
    const row = (await this.query<ReviewRow>(tx, `${SELECT_REVIEW} where rs.id_resena = $2 and r.id_usuario = $1`, [householdId, reviewId])).rows[0];
    return row ? toView(row) : null;
  }

  async report(companyId: string, reviewId: string, tx: Transaction, reason?: string): Promise<'reported' | 'not_found' | 'not_visible'> {
    const current = (await this.query<{ estado_moderacion: string }>(tx,
      `select rs.estado_moderacion from public.resena rs join public.reserva r on r.id_reserva = rs.id_reserva
        where rs.id_resena = $2 and r.id_empresa = $1 for update of rs`, [companyId, reviewId])).rows[0];
    if (!current) return 'not_found';
    if (current.estado_moderacion !== 'visible') return 'not_visible';
    await this.query(tx,
      "update public.resena set estado_moderacion = 'reportada', motivo_reporte = $2, fecha_reporte = now() where id_resena = $1 and estado_moderacion = 'visible'", [reviewId, reason ?? null]);
    return 'reported';
  }

  async listForAdmin(filter: AdminReviewFilter, page: { limit: number; offset: number }): Promise<{ items: ReviewView[]; total: number; summary: { average: number | null } }> {
    const where = `where ($1::public.estado_moderacion_resena is null or rs.estado_moderacion = $1::public.estado_moderacion_resena)
                     and ($2::uuid is null or r.id_empresa = $2::uuid)
                     and ($3::integer is null or rs.calificacion = $3::integer)
                     and ($4::timestamptz is null or rs.fecha_creacion >= $4::timestamptz)
                     and ($5::timestamptz is null or rs.fecha_creacion < $5::timestamptz)`;
    const params = [filter.moderation ?? null, filter.companyId ?? null, filter.rating ?? null, filter.from ?? null, filter.to ?? null];
    const order = orderClause({ createdAt: 'rs.fecha_creacion', rating: 'rs.calificacion' }, filter.sort, filter.direction,
      'rs.fecha_creacion desc, rs.id_resena', 'rs.id_resena');
    const [rows, stats] = await Promise.all([
      this.query<ReviewRow>(undefined, `${SELECT_REVIEW} ${where} order by ${order} limit $6 offset $7`, [...params, page.limit, page.offset]),
      this.query<{ n: number; promedio: string | null }>(undefined,
        `select count(*)::int as n, round(avg(rs.calificacion)::numeric, 2) as promedio from public.resena rs join public.reserva r on r.id_reserva = rs.id_reserva ${where}`, params),
    ]);
    return { items: rows.rows.map(toView), total: stats.rows[0]?.n ?? 0, summary: { average: stats.rows[0]?.promedio ? Number(stats.rows[0].promedio) : null } };
  }

  async getForAdmin(reviewId: string, tx?: Transaction): Promise<ReviewView | null> {
    const row = (await this.query<ReviewRow>(tx, `${SELECT_REVIEW} where rs.id_resena = $1`, [reviewId])).rows[0];
    return row ? toView(row) : null;
  }

  async moderate(reviewId: string, state: 'visible' | 'oculta', tx: Transaction): Promise<boolean> {
    const r = await this.query(tx,
      'update public.resena set estado_moderacion = $2::public.estado_moderacion_resena where id_resena = $1', [reviewId, state]);
    return (r.rowCount ?? 0) > 0;
  }

  async listPublicForCompany(companyId: string, page: { limit: number; offset: number }): Promise<{ items: ReviewView[]; total: number } | null> {
    const certified = await this.query(undefined, "select 1 from public.empresa where id_empresa = $1 and estado_operativo = 'certificada'", [companyId]);
    if (certified.rowCount === 0) return null;
    const visible = "rs.estado_moderacion in ('visible', 'reportada')";
    const [rows, count] = await Promise.all([
      this.query<ReviewRow>(undefined,
        `${SELECT_REVIEW} where r.id_empresa = $1 and ${visible} order by rs.fecha_creacion desc, rs.id_resena limit $2 offset $3`, [companyId, page.limit, page.offset]),
      this.query<{ n: number }>(undefined,
        `select count(*)::int as n from public.resena rs join public.reserva r on r.id_reserva = rs.id_reserva where r.id_empresa = $1 and ${visible}`, [companyId]),
    ]);
    return { items: rows.rows.map(toView), total: count.rows[0]?.n ?? 0 };
  }

  async listForHousehold(householdId: string, page: { limit: number; offset: number }): Promise<{ items: ReviewView[]; total: number }> {
    const [rows, count] = await Promise.all([
      this.query<ReviewRow>(undefined,
        `${SELECT_REVIEW} where r.id_usuario = $1 order by rs.fecha_creacion desc, rs.id_resena limit $2 offset $3`, [householdId, page.limit, page.offset]),
      this.query<{ n: number }>(undefined,
        'select count(*)::int as n from public.resena rs join public.reserva r on r.id_reserva = rs.id_reserva where r.id_usuario = $1', [householdId]),
    ]);
    return { items: rows.rows.map(toView), total: count.rows[0]?.n ?? 0 };
  }
}
