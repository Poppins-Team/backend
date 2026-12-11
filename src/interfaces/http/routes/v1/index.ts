import { Router } from 'express';
import type { UseCases } from '../../../../application/use-cases.js';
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
import { adminBookingRoutes } from './admin-bookings.js';
import { adminSettingsRoutes } from './admin-settings.js';
import { adminSectorRoutes } from './admin-sectors.js';
import { adminHouseholdRoutes } from './admin-households.js';
import { adminCompanyRoutes } from './admin-companies.js';
import { adminStaffRoutes } from './admin-staff.js';
import { notificationRoutes } from './notifications.js';
import { deviceRoutes } from './devices.js';

/** Todas las rutas de /api/v1 con sus metadatos. Cada checkpoint agrega aquí su grupo. */
export function v1Routes(cases: UseCases): RouteDefinition[] {
  return [
    ...healthRoutes(cases), ...catalogRoutes(cases), ...householdDataRoutes(cases), ...bookingRoutes(cases), ...paymentRoutes(cases),
    ...bookingFollowUpRoutes(cases), ...reviewRoutes(cases), ...registrationRoutes(cases), ...meRoutes(cases), ...ownAccountRoutes(cases),
    ...householdTicketRoutes(cases), ...companyRoutes(cases), ...teamRoutes(cases), ...scheduleRoutes(cases), ...companyBookingRoutes(cases), ...companyInsightRoutes(cases),
    ...staffRoutes(cases), ...adminCertificationRoutes(cases), ...adminAccountRoutes(cases), ...adminPaymentRoutes(cases), ...adminSupportRoutes(cases), ...adminReportRoutes(cases), ...adminBookingRoutes(cases), ...adminSettingsRoutes(cases), ...adminSectorRoutes(cases), ...adminHouseholdRoutes(cases), ...adminCompanyRoutes(cases), ...adminStaffRoutes(cases), ...notificationRoutes(cases), ...deviceRoutes(cases),
  ];
}

/** Router de `/api/v1`. */
export function createV1Router(cases: UseCases): Router {
  const router = Router();
  mountRoutes(router, v1Routes(cases), cases.identity);
  return router;
}