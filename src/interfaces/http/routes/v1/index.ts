import { Router } from 'express';
import type { CasosDeUso } from '../../../../application/use-cases.js';
import { mountRoutes } from '../mount.js';
import type { RouteDefinition } from '../route.js';
import { bookingFollowUpRoutes } from './booking-follow-up.js';
import { bookingRoutes } from './bookings.js';
import { catalogRoutes } from './catalog.js';
import { healthRoutes } from './health.js';
import { householdDataRoutes } from './household.js';
import { householdTicketRoutes } from './household-tickets.js';
import { meRoutes } from './me.js';
import { ownAccountRoutes } from './own-account.js';
import { paymentRoutes } from './payments.js';
import { registrationRoutes } from './registration.js';
import { companyRoutes } from './company.js';
import { teamRoutes } from './team.js';
import { scheduleRoutes } from './schedule.js';
import { companyBookingRoutes } from './company-bookings.js';
import { companyInsightRoutes } from './company-insights.js';
import { reviewRoutes } from './reviews.js';
import { staffRoutes } from './staff.js';
import { adminCertificationRoutes } from './admin-certification.js';
import { adminAccountRoutes } from './admin-accounts.js';
import { adminPaymentRoutes } from './admin-payments.js';
import { adminSupportRoutes } from './admin-support.js';
import { adminReportRoutes } from './admin-reports.js';
import { notificationRoutes } from './notifications.js';

/** Todas las rutas de /api/v1 con sus metadatos. Cada checkpoint agrega aquí su grupo. */
export function v1Routes(casos: CasosDeUso): RouteDefinition[] {
  return [
    ...healthRoutes(casos), ...catalogRoutes(casos), ...householdDataRoutes(casos), ...bookingRoutes(casos), ...paymentRoutes(casos),
    ...bookingFollowUpRoutes(casos), ...reviewRoutes(casos), ...registrationRoutes(casos), ...meRoutes(casos), ...ownAccountRoutes(casos),
    ...householdTicketRoutes(casos), ...companyRoutes(casos), ...teamRoutes(casos), ...scheduleRoutes(casos), ...companyBookingRoutes(casos), ...companyInsightRoutes(casos),
    ...staffRoutes(casos), ...adminCertificationRoutes(casos), ...adminAccountRoutes(casos), ...adminPaymentRoutes(casos), ...adminSupportRoutes(casos), ...adminReportRoutes(casos), ...notificationRoutes(casos),
  ];
}

/** Router de `/api/v1`. */
export function crearRouterV1(casos: CasosDeUso): Router {
  const router = Router();
  mountRoutes(router, v1Routes(casos), casos.identity);
  return router;
}