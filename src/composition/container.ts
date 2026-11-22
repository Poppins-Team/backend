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
import { createPreferencesService } from '../application/notifications/preferences.js';
import { HouseholdDataPg } from '../infrastructure/repositories/identity/household-data.pg.js';
import { PaymentMethodsPg } from '../infrastructure/repositories/payments/payment-methods.pg.js';
import { NotificationPreferencesPg } from '../infrastructure/repositories/notifications/preferences.pg.js';
import { ComparisonQueriesPg } from '../infrastructure/repositories/catalog/comparison-queries.pg.js';
import { createOpenCompanyVerification } from '../application/administration/open-company-verification.js';
import { createEnqueueEvent } from '../application/audit/enqueue-event.js';
import { createOpenTicket } from '../application/support/open-ticket.js';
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

  return {
    logger,
    adaptadores,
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
        accounts: createAccountService({
          auth: adaptadores.administradorAuth,
          accounts,
          history: new AccountHistoryPg(pool),
          unitOfWork,
          audit: recordAudit,
          confirmEmailOnCreate: config.auth.correoConfirmadoAlCrear,
        }),
        registration: createRegistrationService({
          auth: adaptadores.administradorAuth,
          accounts,
          unitOfWork,
          storage: adaptadores.almacen,
          fileInspector: new FileInspectorSharp(),
          registerPendingCompany: createRegisterPendingCompany({ companies: new CompaniesPg(pool) }),
          openCompanyVerification: createOpenCompanyVerification({ verifications: new CompanyVerificationsPg(pool, cipher) }),
          enqueueEvent: createEnqueueEvent({ outbox: new OutboxPg(pool) }),
          confirmEmailOnCreate: config.auth.correoConfirmadoAlCrear,
        }),
        profile: createProfileService({
          profiles: new OwnProfilesPg(pool),
          accounts,
          unitOfWork,
          openTicket: createOpenTicket({ tickets: new TicketsPg(pool), clock: reloj, slaHours: config.slaHoras }),
          audit: recordAudit,
        }),
        householdData,
      },
      catalog: createCatalogService({ queries: new ComparisonQueriesPg(pool), clock: reloj }),
      bookings: createBookingService({
        bookings: new BookingsPg(pool),
        idempotency: new IdempotencyStorePg(pool),
        supply: new BookingSupplyPg(pool),
        addresses: householdData,
        unitOfWork,
        clock: reloj,
        itbisRate: config.negocio.itbisTasa,
      }),
      payments: {
        methods: createPaymentMethodService({ methods: new PaymentMethodsPg(pool, cipher), gateway: adaptadores.pasarela, unitOfWork }),
        // Las páginas del simulador existen solo con el simulador activo y fuera de producción (D-13).
        simulator: {
          enabled: config.pagos.proveedor === 'simulador' && config.entorno !== 'production',
          tokenize: (lastDigits) => adaptadores.pasarela.tokenizar(lastDigits),
        },
      },
      notifications: { preferences: createPreferencesService({ preferences: new NotificationPreferencesPg(pool), unitOfWork }) },
    },
  };
}
