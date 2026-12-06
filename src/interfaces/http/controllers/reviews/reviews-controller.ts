import type { RequestHandler } from 'express';
import type { ReviewService, ReviewView } from '../../../../application/reviews/contract.js';
import { resourceId } from '../../params.js';
import { getActor } from '../../request-context.js';
import { reviewsQuerySchema, newReviewSchema } from '../../schemas/reviews/reviews.schema.js';
import { parseBody, parseQuery } from '../../validation.js';

const toResponse = (r: ReviewView) => ({
  idResena: r.reviewId, idReserva: r.bookingId, empresa: { idEmpresa: r.companyId, nombreComercial: r.companyName },
  calificacion: r.rating, comentario: r.comment, etiquetas: r.tags, estadoModeracion: r.moderation, fecha: r.createdAt.toISOString(),
});

/** `POST /hogar/reservas/:id/resena` (RF-07). */
export function createReviewController(reviews: ReviewService): RequestHandler {
  return async (req, res) => {
    const id = resourceId(req);
    const b = parseBody(newReviewSchema, req);
    const review = await reviews.create(getActor(res), id, {
      rating: b.calificacion, tags: b.etiquetas, ...(b.comentario ? { comment: b.comentario } : {}),
    });
    res.status(201).json(toResponse(review));
  };
}

/** `GET /hogar/empresas/:id/resenas` (BE-019): sin datos del autor ni de la reserva. */
export function listCompanyReviewsController(reviews: ReviewService): RequestHandler {
  return async (req, res) => {
    const q = parseQuery(reviewsQuerySchema, req);
    const page = await reviews.listForCompany(resourceId(req), {
      ...(q.pagina !== undefined ? { page: q.pagina } : {}), ...(q.limite !== undefined ? { limit: q.limite } : {}),
    });
    res.json({
      elementos: page.items.map((r) => ({
        idResena: r.reviewId, calificacion: r.rating, comentario: r.comment, etiquetas: r.tags, estadoModeracion: r.moderation, fecha: r.createdAt.toISOString(),
      })),
      pagina: page.page, limite: page.limit, total: page.total,
    });
  };
}

/** `GET /hogar/resenas`: las reseñas que escribió el hogar. */
export function listReviewsController(reviews: ReviewService): RequestHandler {
  return async (req, res) => {
    const q = parseQuery(reviewsQuerySchema, req);
    const page = await reviews.list(getActor(res), {
      ...(q.pagina !== undefined ? { page: q.pagina } : {}), ...(q.limite !== undefined ? { limit: q.limite } : {}),
    });
    res.json({ elementos: page.items.map(toResponse), pagina: page.page, limite: page.limit, total: page.total });
  };
}
