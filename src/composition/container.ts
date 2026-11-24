import type { CasosDeUso } from '../application/use-cases.js';
import { crearConsultarSalud } from '../application/health/check-health.js';
import { createAuthenticate } from '../application/identity/authenticate.js';
import { createAuthorize } from '../application/identity/authorize.js';
import { createAccountService } from '../application/identity/accounts.js';
import { createRecordAudit } from '../application/audit/record-audit.js';
import { createRegistrationService } from '../application/identity/registration.js';
import { createProfileService } from '../application/identity/profile.js';
import { createRegisterPendingCompany } from '../application/catalog/register-pending-company.js';
import { createCatalogService } from '../application/catalog/catalog-service.js';
import { createBookingService } from '../application/bookings/booking-service.js';
import { BookingsPg } from '../infrastructure/repositories/bookings/bookings.pg.js';
import { IdempotencyStorePg } from '../infrastructure/repositories/bookings/idempotency.pg.js';
import { BookingSupplyPg } from '../infrastructure/repositories/catalog/booking-supply.pg.js';
import { createHouseholdDataService } from '../application/identity/household-data.js';
import { createPaymentMethodService } from '../application/payments/payment-methods.js';
import { createCheckoutService } from '../application/payments/checkout.js';
import { PaymentsPg } from '../infrastructure/repositories/payments/payments.pg.js';
import { createPreferencesService } from '../application/notifications/preferences.js';
import { HouseholdDataPg } from '../infrastructure/repositories/identity/household-data.pg.js';
import { PaymentMethodsPg } from '../infrastructure/repositories/payments/payment-methods.pg.js';
import { NotificationPreferencesPg } from '../infrastructure/repositories/notifications/preferences.pg.js';
import { ComparisonQueriesPg } from '../infrastructure/repositories/catalog/comparison-queries.pg.js';
import { createOpenCompanyVerification } from '../application/administration/open-company-verification.js';
import { createEnqueueEvent } from '../application/audit/enqueue-event.js';
import { createOpenTicket } from '../application/support/open-ticket.js';
import { createHouseholdTicketService } from '../application/support/household-tickets.js';
import { createBookingCancellationService } from '../application/bookings/cancellation.js';
import { createCancellationSettlement } from '../application/payments/cancellation-settlement.js';
import { createTrackingService } from '../application/tracking/tracking-service.js';
import { TrackingQueriesPg } from '../infrastructure/repositories/tracking/tracking-queries.pg.js';
import { createReviewService } from '../application/reviews/review-service.js';
import { ReviewsPg } from '../infrastructure/repositories/reviews/reviews.pg.js';
import { createCompanyManagementService } from '../application/catalog/company-management.js';
import { CompanyAdminPg } from '../infrastructure/repositories/catalog/company-admin.pg.js';
import { createTeamService } from '../application/company_operations/team.js';
import { CompanyPeoplePg } from '../infrastructure/repositories/identity/company-people.pg.js';
import { StaffSkillsPg } from '../infrastructure/repositories/catalog/staff-skills.pg.js';
import { StaffVerificationsPg } from '../infrastructure/repositories/administration/staff-verifications.pg.js';
import { createScheduleService } from '../application/company_operations/schedule.js';
import { CompanySlotsPg } from '../infrastructure/repositories/catalog/company-slots.pg.js';
import { AgendaQueriesPg } from '../infrastructure/repositories/company_operations/agenda-queries.pg.js';
import { createCompanyBookingService } from '../application/company_operations/company-bookings.js';
import { CompanyBookingQueriesPg } from '../infrastructure/repositories/company_operations/company-booking-queries.pg.js';
import { TrackingEventsPg } from '../infrastructure/repositories/tracking/tracking-events.pg.js';
import { createFieldOperationsService } from '../application/bookings/field-operations.js';
import { StaffBookingsPg } from '../infrastructure/repositories/bookings/staff-bookings.pg.js';
import { IncidentsPg } from '../infrastructure/repositories/support/incidents.pg.js';
import { createCertificationService } from '../application/administration/certification.js';
import { AdminReviewQueriesPg } from '../infrastructure/repositories/administration/review-queries.pg.js';
import { CompanyStatusPg } from '../infrastructure/repositories/catalog/company-status.pg.js';
import { AdminIdentityPg } from '../infrastructure/repositories/identity/admin-identity.pg.js';
import { createAdminAccountsService } from '../application/identity/admin-accounts.js';
import { AdminAccountQueriesPg } from '../infrastructure/repositories/identity/account-queries.pg.js';
import { createAdminPaymentsService } from '../application/payments/admin-payments.js';
import { AdminPaymentQueriesPg } from '../infrastructure/repositories/payments/admin-payment-queries.pg.js';
import { AdminPaymentsPg } from '../infrastructure/repositories/payments/admin-payments.pg.js';
import { createAdminSupportService } from '../application/support/admin-support.js';
import { createReviewModerationService } from '../application/reviews/moderation.js';
import { createAdminBookingService } from '../application/bookings/admin-cancellation.js';
import { createReportsService } from '../application/reports/admin-reports.js';
import { ReportQueriesPg } from '../infrastructure/repositories/reports/report-queries.pg.js';
import { createCatalogAdminService } from '../application/catalog/catalog-admin.js';
import { CatalogAdminPg } from '../infrastructure/repositories/catalog/catalog-admin.pg.js';
import { createAuditLogService } from '../application/audit/audit-log-service.js';
import { AuditLogQueriesPg } from '../infrastructure/repositories/audit/audit-log-queries.pg.js';
import { createNotify } from '../application/notifications/notify.js';
import { createNotificationService } from '../application/notifications/notification-service.js';
import type { Notify } from '../application/notifications/contract.js';
import { NotificationsPg } from '../infrastructure/repositories/notifications/notifications.pg.js';
import { NotificationRecipientsPg } from '../infrastructure/repositories/notifications/recipients.pg.js';
import { createOutboxProcessor } from '../application/audit/outbox-processor.js';
import { createRealtimeRelay } from '../application/tracking/realtime-relay.js';
import { createRefundProcessor } from '../application/payments/refund-processor.js';
import { BUSINESS_TIME_ZONE } from '../shared/time-zone.js';
import { createCompanyInsightsService } from '../application/company_operations/insights.js';
import { CompanyInsightsPg } from '../infrastructure/repositories/company_operations/company-insights.pg.js';
import { createCompanyTicketService } from '../application/support/company-tickets.js';
import { CompaniesPg } from '../infrastructure/repositories/catalog/companies.pg.js';
import { CompanyVerificationsPg } from '../infrastructure/repositories/administration/company-verifications.pg.js';
import { OutboxPg } from '../infrastructure/repositories/audit/outbox.pg.js';
import { TicketsPg } from '../infrastructure/repositories/support/tickets.pg.js';
import { OwnProfilesPg } from '../infrastructure/repositories/identity/own-profiles.pg.js';
import { CifradorCampos } from '../infrastructure/db/field-cipher.js';
import { FileInspectorSharp } from '../infrastructure/adapters/file-inspector.js';
import { createCheckActiveSession } from '../application/identity/check-active-session.js';
import { ActorProfilesPg } from '../infrastructure/repositories/identity/actor-profiles.pg.js';
import { ManagerActivationPg } from '../infrastructure/repositories/identity/manager-activation.pg.js';
import { AccountsPg } from '../infrastructure/repositories/identity/accounts.pg.js';
import { AccountHistoryPg } from '../infrastructure/repositories/identity/account-history.pg.js';
import { AuditLogPg } from '../infrastructure/repositories/audit/audit-log.pg.js';
import { UnidadDeTrabajoPg } from '../infrastructure/db/unit-of-work.pg.js';
import type { Logger } from '../shared/log.js';
import type { Configuracion } from '../config/config.js';
import { crearLoggerPino } from '../infrastructure/adapters/pino-logger.js';
import { crearPool } from '../infrastructure/db/pool.js';
import { SondaBaseDatos } from '../infrastructure/db/database-probe.js';
import { RelojSistema } from '../infrastructure/adapters/system-clock.js';
import { SondaAuthSupabase } from '../infrastructure/adapters/supabase-auth-probe.js';
import { SondaProceso } from '../infrastructure/adapters/process-probe.js';
import type { OpcionesHttp } from '../interfaces/http/options.js';
import { crearAdaptadores, type Adaptadores } from './adapters.js';

export interface Contenedor {
  casos: CasosDeUso;
  logger: Logger;
  http: OpcionesHttp;
  /** Puertos externos (§5.4). Los casos de uso los reciben inyectados desde aquí. */
  adaptadores: Adaptadores;
  /** Casos de uso del proceso worker (CP7.2): no se exponen por HTTP. */
  interno: {
    notify: Notify;
    worker: {
      /** `onlyIds`: solo esos eventos (pruebas sobre la base compartida). */
      processOutbox(onlyIds?: readonly string[]): Promise<{ published: number; retried: number; failed: number }>;
      expireHolds(scope?: { onlyBookingIds?: readonly string[] }): Promise<{ confirmed: number; cancelled: number }>;
      purgeIdempotency(): Promise<number>;
    };
  };
  /** Libera recursos (pool de conexiones). Lo llama el apagado ordenado. */
  cerrar: () => Promise<void>;
}

/** Único lugar que une puertos con implementaciones. */
export function crearContenedor(config: Configuracion): Contenedor {
  const reloj = new RelojSistema();
  const logger = crearLoggerPino({ nivel: config.nivelLog, base: { servicio: 'api' } });
  // El pool no conecta al crearse: la primera conexión ocurre en la primera consulta.
  const pool = crearPool({
    url: config.bd.url,
    caRuta: config.bd.caRuta,
    tamano: config.bd.tamanoPool,
    statementTimeoutMs: config.bd.statementTimeoutMs,
    logger,
  });

  const sondasPreparacion = [
    new SondaBaseDatos(pool),
    new SondaAuthSupabase(config.supabase.url, config.supabase.llaveAnonima),
  ];

  const adaptadores = crearAdaptadores(config, logger, reloj);
  const actorProfiles = new ActorProfilesPg(pool);
  const unitOfWork = new UnidadDeTrabajoPg(pool);
  const recordAudit = createRecordAudit({ auditLog: new AuditLogPg(pool), logger });
  const accounts = new AccountsPg(pool);
  const cipher = new CifradorCampos(config.cifradoLlave);
  const householdData = createHouseholdDataService({ data: new HouseholdDataPg(pool), unitOfWork });
  const bookingsRepo = new BookingsPg(pool);
  const bookingSupply = new BookingSupplyPg(pool);
  const paymentMethodsRepo = new PaymentMethodsPg(pool, cipher);
  const outbox = new OutboxPg(pool);
  const enqueueEvent = createEnqueueEvent({ outbox });
  const paymentsRepo = new PaymentsPg(pool);
  const fileInspector = new FileInspectorSharp();
  const companyVerifications = new CompanyVerificationsPg(pool, cipher);
  const openCompanyVerification = createOpenCompanyVerification({ verifications: companyVerifications });

  const accountService = createAccountService({
    auth: adaptadores.administradorAuth,
    accounts,
    history: new AccountHistoryPg(pool),
    unitOfWork,
    audit: recordAudit,
    confirmEmailOnCreate: config.auth.correoConfirmadoAlCrear,
  });
  const staffVerifications = new StaffVerificationsPg(pool, cipher);
  const reviewsRepo = new ReviewsPg(pool);
  const companyBookingQueries = new CompanyBookingQueriesPg(pool);
  const trackingEvents = new TrackingEventsPg(pool);
  const companyStatus = new CompanyStatusPg(pool);
  const incidents = new IncidentsPg(pool);
  const notifications = new NotificationsPg(pool);
  const notificationPreferences = new NotificationPreferencesPg(pool);
  // `notificar` (CP7.1): lo usa el worker con cada evento de la outbox (CP7.2); no es una ruta HTTP.
  const notify = createNotify({
    notifications, recipients: new NotificationRecipientsPg(pool), preferences: notificationPreferences, push: adaptadores.push, logger,
  });
  const cancellationSettlement = createCancellationSettlement({ payments: paymentsRepo, enqueue: enqueueEvent, defaultCommission: config.negocio.comisionPorDefecto });

  // Instancia única de TicketsPg para compartir entre openTicket y householdTickets
  const tickets = new TicketsPg(pool);
  const openTicket = createOpenTicket({ tickets, clock: reloj, slaHours: config.slaHoras });
  const idempotency = new IdempotencyStorePg(pool);
  const trackingQueries = new TrackingQueriesPg(pool);
  const checkout = createCheckoutService({
    payments: paymentsRepo,
    methods: paymentMethodsRepo,
    bookings: bookingsRepo,
    supply: bookingSupply,
    enqueue: enqueueEvent,
    gateway: adaptadores.pasarela,
    unitOfWork,
    clock: reloj,
    defaultCommission: config.negocio.comisionPorDefecto,
  });
  // Worker (CP7.2): primero lo idempotente (tiempo real, reembolso con referencia por evento) y `notificar` al final,
  // así un fallo del publicador se reintenta sin duplicar notificaciones.
  const outboxProcessor = createOutboxProcessor({
    queue: outbox,
    handlers: [
      createRealtimeRelay({ snapshots: trackingQueries, publisher: adaptadores.publicador }),
      createRefundProcessor({ payments: paymentsRepo, gateway: adaptadores.pasarela }),
      async (e) => { await notify(e); },
    ],
    clock: reloj,
    logger,
  });

  return {
    logger,
    adaptadores,
    interno: {
      notify,
      worker: {
        processOutbox: (onlyIds) => outboxProcessor.processBatch(onlyIds),
        expireHolds: (scope) => checkout.expireHolds(scope),
        purgeIdempotency: () => idempotency.purgeExpired(),
      },
    },
    cerrar: async () => {
      await pool.end();
    },
    http: {
      corsOrigenes: config.http.corsOrigenes,
      limiteGlobalPorMinuto: config.http.limiteGlobalPorMinuto,
      confiarEnProxy: config.http.confiarEnProxy,
    },
    casos: {
      salud: {
        consultar: crearConsultarSalud({ sondas: [new SondaProceso()], reloj }),
        consultarPreparacion: crearConsultarSalud({ sondas: sondasPreparacion, reloj, limiteMs: 3000 }),
      },
      identity: {
        authenticate: createAuthenticate({ tokenVerifier: adaptadores.verificadorToken, profiles: actorProfiles }),
        authorize: createAuthorize({ managerActivation: new ManagerActivationPg(pool) }),
        checkActiveSession: createCheckActiveSession({ authAdmin: adaptadores.administradorAuth }),
        accounts: accountService,
        registration: createRegistrationService({
          auth: adaptadores.administradorAuth,
          accounts,
          unitOfWork,
          storage: adaptadores.almacen,
          fileInspector,
          registerPendingCompany: createRegisterPendingCompany({ companies: new CompaniesPg(pool) }),
          openCompanyVerification,
          enqueueEvent,
          confirmEmailOnCreate: config.auth.correoConfirmadoAlCrear,
        }),
        profile: createProfileService({
          profiles: new OwnProfilesPg(pool),
          accounts,
          unitOfWork,
          openTicket,
          audit: recordAudit,
        }),
        householdData,
      },
      catalog: createCatalogService({ queries: new ComparisonQueriesPg(pool), clock: reloj }),
      bookings: createBookingService({
        bookings: bookingsRepo,
        idempotency,
        supply: bookingSupply,
        addresses: householdData,
        unitOfWork,
        clock: reloj,
        itbisRate: config.negocio.itbisTasa,
      }),
      payments: {
        methods: createPaymentMethodService({ methods: paymentMethodsRepo, gateway: adaptadores.pasarela, unitOfWork }),
        checkout,
        // Las páginas del simulador existen solo con el simulador activo y fuera de producción (D-13).
        simulator: {
          enabled: config.pagos.proveedor === 'simulador' && config.entorno !== 'production',
          tokenize: (lastDigits) => adaptadores.pasarela.tokenizar(lastDigits),
          pay: (reference, result) => {
            const r = adaptadores.pasarela.resolver(reference, result);
            return { body: r.cuerpo, signature: r.firma };
          },
        },
      },
      notifications: {
        preferences: createPreferencesService({ preferences: notificationPreferences, unitOfWork }),
        inbox: createNotificationService({ notifications }),
      },
      tracking: createTrackingService({ queries: trackingQueries }),
      company: {
        management: createCompanyManagementService({
          companies: new CompanyAdminPg(pool),
          verificationHistory: (companyId, tx) => companyVerifications.history(companyId, tx),
          openVerification: openCompanyVerification,
          storage: adaptadores.almacen,
          fileInspector,
          enqueue: enqueueEvent,
          unitOfWork,
        }),
        insights: createCompanyInsightsService({
          queries: new CompanyInsightsPg(pool),
          reportReview: (companyId, reviewId, tx) => reviewsRepo.report(companyId, reviewId, tx),
          audit: recordAudit,
          unitOfWork,
          clock: reloj,
          toleranceMinutes: config.negocio.punctualityToleranceMinutes,
        }),
        tickets: createCompanyTicketService({
          tickets,
          openTicket,
          enqueue: enqueueEvent,
          unitOfWork,
          companyOwnsBooking: (companyId, bookingId) => companyBookingQueries.belongs(companyId, bookingId),
        }),
        bookings: createCompanyBookingService({
          queries: companyBookingQueries,
          transitions: bookingsRepo,
          tracking: trackingEvents,
          supply: bookingSupply,
          settlement: cancellationSettlement,
          enqueue: enqueueEvent,
          audit: recordAudit,
          unitOfWork,
          timeZone: BUSINESS_TIME_ZONE,
        }),
        schedule: createScheduleService({ slots: new CompanySlotsPg(pool), agenda: new AgendaQueriesPg(pool), unitOfWork, clock: reloj }),
        team: createTeamService({
          accounts: accountService,
          people: new CompanyPeoplePg(pool),
          skills: new StaffSkillsPg(pool),
          openVerification: (staffId, documents, tx) => staffVerifications.open(staffId, documents, tx),
          verificationHistory: (staffId, tx) => staffVerifications.history(staffId, tx),
          storage: adaptadores.almacen,
          fileInspector,
          enqueue: enqueueEvent,
          unitOfWork,
        }),
      },
      staff: {
        assignments: createFieldOperationsService({
          bookings: new StaffBookingsPg(pool, cipher),
          tracking: trackingEvents,
          incidents,
          storage: adaptadores.almacen,
          fileInspector,
          enqueue: enqueueEvent,
          unitOfWork,
        }),
      },
      admin: {
        certification: createCertificationService({
          queries: new AdminReviewQueriesPg(pool),
          companyVerifications,
          staffVerifications,
          companyStatus,
          identity: new AdminIdentityPg(pool),
          storage: adaptadores.almacen,
          audit: recordAudit,
          unitOfWork,
        }),
        accounts: createAdminAccountsService({ queries: new AdminAccountQueriesPg(pool), accounts: accountService }),
        payments: createAdminPaymentsService({
          queries: new AdminPaymentQueriesPg(pool),
          changes: new AdminPaymentsPg(pool),
          gateway: adaptadores.pasarela,
          companyStatus,
          enqueue: enqueueEvent,
          audit: recordAudit,
          unitOfWork,
          timeZone: BUSINESS_TIME_ZONE,
          defaultCommission: config.negocio.comisionPorDefecto,
        }),
        support: createAdminSupportService({ tickets, incidents, enqueue: enqueueEvent, audit: recordAudit, unitOfWork, clock: reloj }),
        moderation: createReviewModerationService({ reviews: reviewsRepo, audit: recordAudit, unitOfWork }),
        bookings: createAdminBookingService({
          bookings: bookingsRepo, supply: bookingSupply, settlement: cancellationSettlement, enqueue: enqueueEvent, audit: recordAudit, unitOfWork,
        }),
        reports: createReportsService({ queries: new ReportQueriesPg(pool), clock: reloj, timeZone: BUSINESS_TIME_ZONE }),
        catalog: createCatalogAdminService({ catalog: new CatalogAdminPg(pool), audit: recordAudit, unitOfWork }),
        auditLog: createAuditLogService({ queries: new AuditLogQueriesPg(pool) }),
      },
      reviews: createReviewService({ reviews: reviewsRepo, bookings: bookingsRepo, enqueue: enqueueEvent, unitOfWork }),
      bookingCancellation: createBookingCancellationService({
        bookings: bookingsRepo,
        settlement: cancellationSettlement,
        supply: bookingSupply,
        enqueue: enqueueEvent,
        unitOfWork,
        penalties: { confirmedPercent: config.negocio.penalidadCancelacionConfirmada, onTheWayPercent: config.negocio.penalidadCancelacionEnCamino },
      }),
      support: {
        householdTickets: createHouseholdTicketService({
          tickets,
          openTicket,
          enqueue: enqueueEvent,
          unitOfWork,
          ownsBooking: async (householdId, bookingId) => (await bookingsRepo.getForHousehold(householdId, bookingId)) !== null,
        }),
      },
    },
  };
}