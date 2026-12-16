import type { UseCases } from '../application/use-cases.js';
import { createHealthQuery } from '../application/health/check-health.js';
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
import { BookingLifecyclePg } from '../infrastructure/repositories/bookings/booking-lifecycle.pg.js';
import { createBookingLifecycleService } from '../application/bookings/lifecycle.js';
import { createOverdueBookingsReview } from '../application/bookings/review-overdue.js';
import { createSlaNotices } from '../application/support/sla-notices.js';
import { IdempotencyStorePg } from '../infrastructure/repositories/bookings/idempotency.pg.js';
import { BookingSupplyPg } from '../infrastructure/repositories/catalog/booking-supply.pg.js';
import { createHouseholdDataService } from '../application/identity/household-data.js';
import { createPaymentMethodService } from '../application/payments/payment-methods.js';
import { createCheckoutService } from '../application/payments/checkout.js';
import { PaymentsPg } from '../infrastructure/repositories/payments/payments.pg.js';
import { createPreferencesService } from '../application/notifications/preferences.js';
import { HouseholdDataPg } from '../infrastructure/repositories/identity/household-data.pg.js';
import { createPaymentHistoryService } from '../application/payments/payment-history.js';
import { PaymentHistoryPg } from '../infrastructure/repositories/payments/payment-history.pg.js';
import { PaymentMethodsPg } from '../infrastructure/repositories/payments/payment-methods.pg.js';
import { NotificationPreferencesPg } from '../infrastructure/repositories/notifications/preferences.pg.js';
import { ComparisonQueriesPg } from '../infrastructure/repositories/catalog/comparison-queries.pg.js';
import { createOpenCompanyVerification } from '../application/administration/open-company-verification.js';
import { createEnqueueEvent } from '../application/audit/enqueue-event.js';
import { createRequeueEvent } from '../application/audit/requeue-event.js';
import { createOpenTicket } from '../application/support/open-ticket.js';
import { createHouseholdTicketService } from '../application/support/household-tickets.js';
import { createBookingCancellationService } from '../application/bookings/cancellation.js';
import { createSettingsService } from '../application/administration/settings.js';
import { SettingsPg } from '../infrastructure/repositories/administration/settings.pg.js';
import { createCancellationSettlement } from '../application/payments/cancellation-settlement.js';
import { createTrackingService } from '../application/tracking/tracking-service.js';
import { TrackingQueriesPg } from '../infrastructure/repositories/tracking/tracking-queries.pg.js';
import { createReviewService } from '../application/reviews/review-service.js';
import { ReviewsPg } from '../infrastructure/repositories/reviews/reviews.pg.js';
import { createCompanyManagementService } from '../application/catalog/company-management.js';
import { createResolveSector, createSectorService } from '../application/catalog/sectors.js';
import { SectorsPg } from '../infrastructure/repositories/catalog/sectors.pg.js';
import { createAssertDeletable } from '../application/administration/deletion-guard.js';
import { DeletionHistoryPg } from '../infrastructure/repositories/administration/deletion-history.pg.js';
import { CompanyAdminPg } from '../infrastructure/repositories/catalog/company-admin.pg.js';
import { createTeamService } from '../application/company_operations/team.js';
import { CompanyPeoplePg } from '../infrastructure/repositories/identity/company-people.pg.js';
import { StaffSkillsPg } from '../infrastructure/repositories/catalog/staff-skills.pg.js';
import { StaffVerificationsPg } from '../infrastructure/repositories/administration/staff-verifications.pg.js';
import { createScheduleService } from '../application/company_operations/schedule.js';
import { createAdminCompaniesService } from '../application/company_operations/admin-companies.js';
import { CompanySlotsPg } from '../infrastructure/repositories/catalog/company-slots.pg.js';
import { ScheduleQueriesPg } from '../infrastructure/repositories/company_operations/agenda-queries.pg.js';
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
import { createAdminHouseholdsService } from '../application/identity/admin-households.js';
import { AdminAccountQueriesPg } from '../infrastructure/repositories/identity/account-queries.pg.js';
import { createAdminPaymentsService } from '../application/payments/admin-payments.js';
import { AdminPaymentQueriesPg } from '../infrastructure/repositories/payments/admin-payment-queries.pg.js';
import { AdminPaymentsPg } from '../infrastructure/repositories/payments/admin-payments.pg.js';
import { createAdminAdjustmentsService } from '../application/payments/admin-adjustments.js';
import { FinancialAdjustmentsPg } from '../infrastructure/repositories/payments/adjustments.pg.js';
import { createAdminSupportService } from '../application/support/admin-support.js';
import { createAdminTicketManagementService } from '../application/support/admin-tickets.js';
import { createAdminIncidentService } from '../application/bookings/admin-incidents.js';
import { createAdminNoticeService } from '../application/notifications/admin-notices.js';
import { createReviewModerationService } from '../application/reviews/moderation.js';
import { createAdminBookingQueryService } from '../application/bookings/admin-booking-queries.js';
import { AdminBookingQueriesPg } from '../infrastructure/repositories/bookings/admin-booking-queries.pg.js';
import { createAdminBookingService } from '../application/bookings/admin-cancellation.js';
import { createAdminBookingManagementService } from '../application/bookings/admin-bookings.js';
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
import { EmailContactsPg } from '../infrastructure/repositories/notifications/email-contacts.pg.js';
import { createEmailNotifier } from '../application/notifications/email-notifier.js';
import { DevicesPg } from '../infrastructure/repositories/notifications/devices.pg.js';
import { createDevicePush } from '../application/notifications/device-push.js';
import { createReverseGeocodingService } from '../application/identity/reverse-geocoding.js';
import { createDeviceService } from '../application/notifications/devices.js';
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
import { FieldCipher } from '../infrastructure/db/field-cipher.js';
import { FileInspectorSharp } from '../infrastructure/adapters/file-inspector.js';
import { createCheckActiveSession } from '../application/identity/check-active-session.js';
import { ActorProfilesPg } from '../infrastructure/repositories/identity/actor-profiles.pg.js';
import { ManagerActivationPg } from '../infrastructure/repositories/identity/manager-activation.pg.js';
import { AccountsPg } from '../infrastructure/repositories/identity/accounts.pg.js';
import { AccountHistoryPg } from '../infrastructure/repositories/identity/account-history.pg.js';
import { AuditLogPg } from '../infrastructure/repositories/audit/audit-log.pg.js';
import { PgUnitOfWork } from '../infrastructure/db/unit-of-work.pg.js';
import type { Logger } from '../shared/log.js';
import type { Config } from '../config/config.js';
import { createPinoLogger } from '../infrastructure/adapters/pino-logger.js';
import { createPool } from '../infrastructure/db/pool.js';
import { SimulatedGatewayStatePg } from '../infrastructure/repositories/payments/simulated-gateway-state.pg.js';
import { runWorkerTick } from '../worker-runner.js';
import { DatabaseProbe } from '../infrastructure/db/database-probe.js';
import { SystemClock } from '../infrastructure/adapters/system-clock.js';
import { SupabaseAuthProbe } from '../infrastructure/adapters/supabase-auth-probe.js';
import { ProcessProbe } from '../infrastructure/adapters/process-probe.js';
import type { HttpOptions } from '../interfaces/http/options.js';
import { createAdapters, type Adapters } from './adapters.js';

export interface Container {
  cases: UseCases;
  logger: Logger;
  http: HttpOptions;
  /** Puertos externos (§5.4). Los casos de uso los reciben inyectados desde aquí. */
  adapters: Adapters;
  /** Casos de uso del proceso worker (CP7.2): no se exponen por HTTP. */
  internal: {
    notify: Notify;
    worker: {
      /** `onlyIds`: solo esos eventos (pruebas sobre la base compartida). */
      processOutbox(onlyIds?: readonly string[]): Promise<{ published: number; retried: number; failed: number }>;
      expireHolds(scope?: { onlyBookingIds?: readonly string[] }): Promise<{ confirmed: number; cancelled: number }>;
      purgeIdempotency(): Promise<number>;
      /** DEC-06: marca las reservas atrasadas (sin cambiar su estado); como mucho una vez cada 10 minutos por proceso. */
      reviewOverdueBookings(): Promise<{ reviewed: number; marked: number } | { skipped: true }>;
      /** DEC-07: avisa una sola vez por ticket que está por vencer; como mucho una vez cada 10 minutos por proceso. */
      notifySlaExpiry(): Promise<{ notified: number } | { skipped: true }>;
    };
  };
  /** Libera recursos (pool de conexiones). Lo llama el apagado ordenado. */
  close: () => Promise<void>;
}

/** Único lugar que une puertos con implementaciones. */
export function createContainer(config: Config): Container {
  const clock = new SystemClock();
  const logger = createPinoLogger({ level: config.logLevel, base: { servicio: 'api' } });
  // El pool no conecta al crearse: la primera conexión ocurre en la primera consulta.
  const pool = createPool({
    url: config.db.url,
    caPath: config.db.caPath,
    ...(config.db.ca ? { ca: config.db.ca } : {}),
    size: config.db.poolSize,
    statementTimeoutMs: config.db.statementTimeoutMs,
    logger,
  });

  const readinessProbes = [
    new DatabaseProbe(pool),
    new SupabaseAuthProbe(config.supabase.url, config.supabase.anonKey),
  ];

  // Con PAYMENTS_SIMULATOR_STORE=database (M-011) la API, el worker y las demás instancias comparten los cobros.
  const gatewayState = config.payments.simulatorStore === 'database' ? new SimulatedGatewayStatePg(pool) : undefined;
  const adapters = createAdapters(config, logger, clock, gatewayState);
  const actorProfiles = new ActorProfilesPg(pool);
  const unitOfWork = new PgUnitOfWork(pool);
  const recordAudit = createRecordAudit({ auditLog: new AuditLogPg(pool), logger });
  // BACKEND-3: regla de borrado (§3.6) y catálogo de sectores (G2, DEC-08).
  const assertDeletable = createAssertDeletable({ history: new DeletionHistoryPg(pool) });
  const sectorsRepo = new SectorsPg(pool);
  const resolveSector = createResolveSector({ sectors: sectorsRepo });
  const accounts = new AccountsPg(pool);
  const cipher = new FieldCipher(config.encryptionKey);
  const householdDataRepo = new HouseholdDataPg(pool);
  const householdData = createHouseholdDataService({ data: householdDataRepo, unitOfWork, geocoding: adapters.geocoding, resolveSector, audit: recordAudit });
  const bookingsRepo = new BookingsPg(pool);
  const bookingSupply = new BookingSupplyPg(pool);
  const paymentMethodsRepo = new PaymentMethodsPg(pool, cipher);
  const outbox = new OutboxPg(pool);
  const enqueueEvent = createEnqueueEvent({ outbox });
  const requeueEvent = createRequeueEvent({ outbox });
  const paymentsRepo = new PaymentsPg(pool);
  const fileInspector = new FileInspectorSharp();
  const companyVerifications = new CompanyVerificationsPg(pool, cipher);
  const openCompanyVerification = createOpenCompanyVerification({ verifications: companyVerifications });

  // CO-6 (DC-8): dispositivos push. Con FCM configurado los avisos salen por Firebase; sin él, quedan `sin_canal`.
  const devices = new DevicesPg(pool);
  const deviceService = createDeviceService({ devices });
  const push = adapters.pushTransport ? createDevicePush({ devices, transport: adapters.pushTransport, logger }) : adapters.push;

  // Instancia única de TicketsPg para compartir entre openTicket, householdTickets, el SLA y el recálculo de los parámetros.
  const tickets = new TicketsPg(pool);
  // CO-5 (DC-9): los parámetros generales viven en interno.parametro; el .env es solo la semilla de las claves que falten.
  const settings = createSettingsService({
    store: new SettingsPg(pool),
    defaults: { ...config.business, slaHours: config.slaHours },
    unitOfWork, audit: recordAudit, clock,
    // DEC-07: cambiar las horas de SLA recalcula los tickets no resueltos en la misma transacción.
    recalculateSla: (priority, hours, tx) => tickets.recalculate(priority, hours, tx),
  });
  const cancellationSettlement = createCancellationSettlement({ payments: paymentsRepo, enqueue: enqueueEvent, settings });

  // B4 (DEC-04, DEC-05, DEC-06): reservas vivas de una empresa o de un personal y su marca de revisión.
  const bookingLifecycleRepo = new BookingLifecyclePg(pool);
  const bookingLifecycle = createBookingLifecycleService({
    lifecycle: bookingLifecycleRepo, bookings: bookingsRepo, supply: bookingSupply, settlement: cancellationSettlement, enqueue: enqueueEvent,
  });

  const accountService = createAccountService({
    auth: adapters.authAdmin,
    accounts,
    history: new AccountHistoryPg(pool),
    unitOfWork,
    audit: recordAudit,
    confirmEmailOnCreate: config.auth.confirmEmailOnCreate,
    onSessionsClosed: (authId) => deviceService.removeAllOf(authId),
    staffAssignments: bookingLifecycle,
  });
  const staffVerifications = new StaffVerificationsPg(pool, cipher);
  const reviewsRepo = new ReviewsPg(pool);
  const companyBookingQueries = new CompanyBookingQueriesPg(pool);
  const adminBookingQueries = new AdminBookingQueriesPg(pool);
  const trackingEvents = new TrackingEventsPg(pool);
  const companyStatus = new CompanyStatusPg(pool);
  // BACKEND-3 G8: ajustes de dinero (los usa la liquidación y su propio servicio).
  const financialAdjustments = new FinancialAdjustmentsPg(pool);
  const incidents = new IncidentsPg(pool);
  const notifications = new NotificationsPg(pool);
  const notificationPreferences = new NotificationPreferencesPg(pool);
  // `notificar` (CP7.1): lo usa el worker con cada evento de la outbox (CP7.2); no es una ruta HTTP.
  const notificationRecipients = new NotificationRecipientsPg(pool);
  const notify = createNotify({
    notifications, recipients: notificationRecipients, notices: notificationRecipients, preferences: notificationPreferences, push, logger,
  });
  // CO-7 (DC-12): correos del backend por la API de Brevo; sin ella, quedan registrados en el log (`sin_canal`).
  const emailNotifier = createEmailNotifier({
    email: adapters.email, contacts: new EmailContactsPg(pool), recipients: new NotificationRecipientsPg(pool),
    preferences: notificationPreferences, logger,
  });

  const openTicket = createOpenTicket({ tickets, clock: clock, settings });
  const idempotency = new IdempotencyStorePg(pool);
  const trackingQueries = new TrackingQueriesPg(pool);
  const checkout = createCheckoutService({
    payments: paymentsRepo,
    methods: paymentMethodsRepo,
    bookings: bookingsRepo,
    supply: bookingSupply,
    enqueue: enqueueEvent,
    gateway: adapters.gateway,
    unitOfWork,
    clock: clock,
    settings,
  });
  const bookingService = createBookingService({
    bookings: bookingsRepo,
    idempotency,
    supply: bookingSupply,
    addresses: householdData,
    unitOfWork,
    clock: clock,
    settings,
    audit: recordAudit,
  });
  const companyBookingService = createCompanyBookingService({
    queries: companyBookingQueries,
    transitions: bookingsRepo,
    tracking: trackingEvents,
    supply: bookingSupply,
    companyStatus,
    settlement: cancellationSettlement,
    enqueue: enqueueEvent,
    audit: recordAudit,
    unitOfWork,
    timeZone: BUSINESS_TIME_ZONE,
  });
  // Worker (CP7.2): primero lo idempotente (tiempo real, reembolso con referencia por evento) y `notificar` al final,
  // así un fallo del publicador se reintenta sin duplicar notificaciones.
  const outboxProcessor = createOutboxProcessor({
    queue: outbox,
    handlers: [
      createRealtimeRelay({ snapshots: trackingQueries, publisher: adapters.publisher }),
      createRefundProcessor({ payments: paymentsRepo, gateway: adapters.gateway }),
      async (e) => { await notify(e); },
      // El correo va al final y nunca lanza: un fallo de Brevo no repite el evento (duplicaría las notificaciones).
      emailNotifier,
    ],
    clock: clock,
    logger,
  });

  // B4: las dos tareas nuevas corren dentro de la misma vuelta, pero como mucho cada 10 minutos (el resto de las vueltas
  // las salta). Marcar y avisar son idempotentes: si otra instancia corre a la vez, la segunda no repite nada.
  const overdueReview = createOverdueBookingsReview({ lifecycle: bookingLifecycleRepo, enqueue: enqueueEvent, unitOfWork, clock });
  const slaNotices = createSlaNotices({ tickets, enqueue: enqueueEvent, unitOfWork, clock });
  const everyAtMost = <T>(ms: number, task: () => Promise<T>): (() => Promise<T | { skipped: true }>) => {
    let last: number | null = null;
    return async () => {
      const now = clock.now().getTime();
      if (last !== null && now - last < ms) return { skipped: true as const };
      last = now;
      return task();
    };
  };
  const TEN_MINUTES_MS = 600_000;
  const worker: Container['internal']['worker'] = {
    processOutbox: (onlyIds) => outboxProcessor.processBatch(onlyIds),
    expireHolds: (scope) => checkout.expireHolds(scope),
    purgeIdempotency: () => idempotency.purgeExpired(),
    reviewOverdueBookings: everyAtMost(TEN_MINUTES_MS, () => overdueReview.run()),
    notifySlaExpiry: everyAtMost(TEN_MINUTES_MS, () => slaNotices.run()),
  };
  const tickSecret = config.workerTickSecret;

  // BACKEND-3 G3: el administrador usa los mismos servicios del hogar (perfil, datos, métodos de pago) con `onBehalf`.
  const profileService = createProfileService({
    profiles: new OwnProfilesPg(pool),
    accounts,
    policyVersion: config.privacyPolicyVersion,
    unitOfWork,
    openTicket,
    audit: recordAudit,
  });
  const paymentMethodService = createPaymentMethodService({ methods: paymentMethodsRepo, gateway: adapters.gateway, unitOfWork, audit: recordAudit });
  const adminAccountsService = createAdminAccountsService({ queries: new AdminAccountQueriesPg(pool), accounts: accountService, households: householdDataRepo });
  const companyAdminRepo = new CompanyAdminPg(pool, cipher);
  const registerPendingCompany = createRegisterPendingCompany({ companies: new CompaniesPg(pool) });
  const companyManagement = createCompanyManagementService({
    companies: companyAdminRepo,
    resolveSector,
    verificationHistory: (companyId, tx) => companyVerifications.history(companyId, tx),
    openVerification: openCompanyVerification,
    storage: adapters.storage,
    fileInspector,
    enqueue: enqueueEvent,
    unitOfWork,
    audit: recordAudit,
  });
  // BACKEND-3 G7: los casos de uso del hogar, del responsable y del personal también los usa el administrador (§3.1).
  const householdTicketService = createHouseholdTicketService({
    tickets,
    openTicket,
    enqueue: enqueueEvent,
    unitOfWork,
    ownsBooking: async (householdId, bookingId) => (await bookingsRepo.getForHousehold(householdId, bookingId)) !== null,
    audit: recordAudit,
    householdExists: async (householdId) => (await accounts.find('hogar', householdId)) !== null,
  });
  const companyTicketService = createCompanyTicketService({
    tickets,
    openTicket,
    enqueue: enqueueEvent,
    unitOfWork,
    companyOwnsBooking: (companyId, bookingId) => companyBookingQueries.belongs(companyId, bookingId),
    audit: recordAudit,
    managerCompany: async (managerId) => (await accounts.find('responsable', managerId))?.companyId ?? null,
  });
  const fieldOperations = createFieldOperationsService({
    bookings: new StaffBookingsPg(pool, cipher),
    tracking: trackingEvents,
    incidents,
    storage: adapters.storage,
    fileInspector,
    enqueue: enqueueEvent,
    unitOfWork,
    audit: recordAudit,
  });

  return {
    logger,
    adapters,
    internal: { notify, worker },
    close: async () => {
      await pool.end();
    },
    http: {
      originsCors: config.http.corsOrigins,
      globalRateLimitPerMinute: config.http.globalRateLimitPerMinute,
      trustProxy: config.http.trustProxy,
      ...(tickSecret ? { workerTick: { secret: tickSecret, run: () => runWorkerTick(worker, { logger }) } } : {}),
    },
    cases: {
      sectors: createSectorService({ sectors: sectorsRepo, audit: recordAudit, unitOfWork, assertDeletable }),
      health: {
        query: createHealthQuery({ probes: [new ProcessProbe()], clock }),
        queryReadiness: createHealthQuery({ probes: readinessProbes, clock, timeoutMs: 3000 }),
      },
      identity: {
        authenticate: createAuthenticate({ tokenVerifier: adapters.tokenVerifier, profiles: actorProfiles }),
        authorize: createAuthorize({
          managerActivation: new ManagerActivationPg(pool),
          policy: { currentVersion: config.privacyPolicyVersion, acceptedVersion: (authId) => accounts.latestConsentVersion(authId) },
        }),
        checkActiveSession: createCheckActiveSession({ authAdmin: adapters.authAdmin }),
        accounts: accountService,
        registration: createRegistrationService({
          resolveSector,
          auth: adapters.authAdmin,
          accounts,
          unitOfWork,
          storage: adapters.storage,
          fileInspector,
          registerPendingCompany,
          openCompanyVerification,
          enqueueEvent,
          confirmEmailOnCreate: config.auth.confirmEmailOnCreate,
        }),
        profile: profileService,
        householdData,
        reverseGeocoding: createReverseGeocodingService({ geocoding: adapters.geocoding, clock }),
      },
      catalog: createCatalogService({ queries: new ComparisonQueriesPg(pool), clock: clock }),
      bookings: bookingService,
      payments: {
        methods: paymentMethodService,
        checkout,
        history: createPaymentHistoryService({ queries: new PaymentHistoryPg(pool, cipher) }),
        // Las páginas del simulador existen solo con el simulador activo y fuera de producción (D-13).
        simulator: {
          enabled: config.payments.provider === 'simulator' && config.environment !== 'production',
          tokenize: (lastDigits) => adapters.gateway.issueToken(lastDigits),
          pay: async (reference, result) => {
            const r = await adapters.gateway.pay(reference, result);
            return { body: r.cuerpo, signature: r.firma };
          },
        },
      },
      notifications: {
        preferences: createPreferencesService({ preferences: notificationPreferences, unitOfWork }),
        inbox: createNotificationService({ notifications }),
        devices: deviceService,
      },
      tracking: createTrackingService({ queries: trackingQueries, storage: adapters.storage }),
      company: {
        management: companyManagement,
        insights: createCompanyInsightsService({
          queries: new CompanyInsightsPg(pool),
          reportReview: (companyId, reviewId, tx, reason) => reviewsRepo.report(companyId, reviewId, tx, reason),
          audit: recordAudit,
          unitOfWork,
          clock: clock,
          settings,
        }),
        tickets: companyTicketService,
        bookings: companyBookingService,
        schedule: createScheduleService({ slots: new CompanySlotsPg(pool), schedule: new ScheduleQueriesPg(pool), unitOfWork, clock: clock, audit: recordAudit }),
        team: createTeamService({
          accounts: accountService,
          people: new CompanyPeoplePg(pool),
          skills: new StaffSkillsPg(pool),
          workload: new StaffBookingsPg(pool, cipher),
          openVerification: (staffId, documents, tx) => staffVerifications.open(staffId, documents, tx),
          replacePendingDocuments: (staffId, documents, tx) => staffVerifications.replacePendingDocuments(staffId, documents, tx),
          verificationHistory: (staffId, tx) => staffVerifications.history(staffId, tx),
          storage: adapters.storage,
          fileInspector,
          enqueue: enqueueEvent,
          unitOfWork,
          audit: recordAudit,
        }),
      },
      staff: {
        assignments: fieldOperations,
      },
      admin: {
        certification: createCertificationService({
          queries: new AdminReviewQueriesPg(pool),
          companyVerifications,
          staffVerifications,
          companyStatus,
          identity: new AdminIdentityPg(pool),
          bookings: bookingLifecycle,
          storage: adapters.storage,
          audit: recordAudit,
          enqueue: enqueueEvent,
          unitOfWork,
          // BACKEND-3 G7 (adenda): con el caso de uso de la empresa, a su nombre y sin motivo (es una lectura).
          companyPayout: async (actor, companyId) => {
            const p = await companyManagement.getProfile(actor, { companyId, reason: '' });
            return { bank: p.bank, accountNumber: p.accountNumber, logoUrl: p.logoUrl };
          },
        }),
        accounts: adminAccountsService,
        households: createAdminHouseholdsService({
          accounts: accountService, accountRecords: accounts, profile: profileService, householdData,
          paymentMethods: paymentMethodService, adminAccounts: adminAccountsService,
        }),
        companies: createAdminCompaniesService({
          accounts: accountService, registerPendingCompany, resolveSector, management: companyManagement, profile: profileService,
          adminAccounts: adminAccountsService, audit: recordAudit,
          companyExists: async (companyId) => (await companyAdminRepo.profile(companyId)) !== null,
          staffCompany: async (staffId) => (await accounts.find('personal', staffId))?.companyId ?? null,
        }),
        payments: createAdminPaymentsService({
          queries: new AdminPaymentQueriesPg(pool),
          changes: new AdminPaymentsPg(pool),
          gateway: adapters.gateway,
          companyStatus,
          enqueue: enqueueEvent,
          requeueEvent,
          audit: recordAudit,
          unitOfWork,
          timeZone: BUSINESS_TIME_ZONE,
          settings,
          adjustments: financialAdjustments,
        }),
        adjustments: createAdminAdjustmentsService({ adjustments: financialAdjustments, companyStatus, audit: recordAudit, unitOfWork }),
        support: {
          ...createAdminSupportService({ tickets, incidents, enqueue: enqueueEvent, audit: recordAudit, unitOfWork, clock: clock }),
          // BACKEND-3 G7: crear a nombre de otro, reabrir y cambiar tipo y prioridad.
          ...createAdminTicketManagementService({
            householdTickets: householdTicketService, companyTickets: companyTicketService, tickets, changes: tickets, settings, audit: recordAudit, unitOfWork,
          }),
        },
        // BACKEND-3 G7: incidencias a nombre del personal y avisos manuales.
        incidents: createAdminIncidentService({
          queries: adminBookingQueries, fieldOperations, incidentView: (incidentId) => incidents.getForAdmin(incidentId),
        }),
        notices: createAdminNoticeService({ recipients: notificationRecipients, enqueue: enqueueEvent, audit: recordAudit, unitOfWork }),
        moderation: createReviewModerationService({ reviews: reviewsRepo, audit: recordAudit, unitOfWork }),
        // BACKEND-3 G6: cancelar por intervención y la gestión del administrador (crear, asignar, reprogramar, revisión, editar).
        bookings: {
          ...createAdminBookingService({
            bookings: bookingsRepo, supply: bookingSupply, settlement: cancellationSettlement, enqueue: enqueueEvent, audit: recordAudit, unitOfWork,
          }),
          ...createAdminBookingManagementService({
            changes: bookingsRepo,
            queries: adminBookingQueries,
            transitions: bookingsRepo,
            bookings: bookingService,
            checkout,
            paymentMethods: paymentMethodService,
            companyBookings: companyBookingService,
            ticketAuthor: (ticketId, tx) => tickets.author(ticketId, tx),
            householdStatus: async (householdId) => (await accounts.find('hogar', householdId))?.accountStatus ?? null,
            supply: bookingSupply,
            staffFits: async (companyId, bookingId, staffId, tx) => {
              const [c] = await companyBookingQueries.candidates(companyId, bookingId, BUSINESS_TIME_ZONE, staffId, tx);
              return c !== undefined && c.scheduleFits && !c.busy;
            },
            settlement: cancellationSettlement,
            enqueue: enqueueEvent,
            audit: recordAudit,
            unitOfWork,
            clock,
          }),
        },
        settings,
        bookingQueries: createAdminBookingQueryService({ queries: adminBookingQueries, audit: recordAudit }),
        reports: createReportsService({ queries: new ReportQueriesPg(pool), clock: clock, timeZone: BUSINESS_TIME_ZONE }),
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
        settings,
      }),
      support: {
        householdTickets: householdTicketService,
      },
    },
  };
}