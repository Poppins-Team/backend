import type { UseCases } from '../../../src/application/use-cases.js';
import { Unauthenticated, NotFound } from '../../../src/shared/errors.js';
import { notFoundService, unusedService } from './unused-account-service.js';

/**
 * `UseCases` completo para pruebas que no usan la mayoría de los servicios: cada servicio falla si se llama
 * (`unused`) o responde "no existe" (`notFound`, para la batería S3). Al agregar un módulo a `UseCases` se agrega
 * aquí y nada más; las pruebas reemplazan solo lo que usan.
 */
export function fakeCases(mode: 'unused' | 'notFound' = 'unused'): UseCases {
  const service = <T extends object>(name: string): T => (mode === 'notFound' ? notFoundService<T>() : unusedService<T>(name));
  const ok = async () => ({ estado: 'ok' as const, componentes: { proceso: 'ok' as const }, fecha: '2026-01-01T00:00:00.000Z' });
  return {
    health: { query: ok, queryReadiness: ok },
    identity: {
      authenticate: async () => { throw new Unauthenticated(); },
      authorize: async (actor) => actor,
      checkActiveSession: async () => undefined,
      accounts: service('AccountService'),
      reverseGeocoding: service('ReverseGeocodingService'),
      registration: service('RegistrationService'),
      profile: service('ProfileService'),
      householdData: service('HouseholdDataService'),
    },
    catalog: service('CatalogService'),
    sectors: service('SectorService'),
    bookings: service('BookingService'),
    bookingCancellation: service('BookingCancellationService'),
    tracking: service('TrackingService'),
    reviews: service('ReviewService'),
    company: { management: service('CompanyManagementService'), team: service('TeamService'), schedule: service('ScheduleService'), bookings: service('CompanyBookingService'),
      insights: service('CompanyInsightsService'), tickets: service('CompanyTicketService'),
    },
    staff: { assignments: service('FieldOperationsService') },
    admin: { certification: service('CertificationService'), accounts: service('AdminAccountsService'), payments: service('AdminPaymentsService'),
      support: service('AdminSupportService'), moderation: service('ReviewModerationService'), bookings: service('AdminBookingService'), bookingQueries: service('AdminBookingQueryService'), settings: service('SettingsService'),
      reports: service('ReportsService'), catalog: service('CatalogAdminService'), auditLog: service('AuditLogService'),
      households: service('AdminHouseholdsService'), companies: service('AdminCompaniesService'),
      incidents: service('AdminIncidentService'), notices: service('AdminNoticeService'), adjustments: service('AdminAdjustmentsService'),
    },
    payments: {
      methods: service('PaymentMethodService'),
      checkout: service('CheckoutService'),
      history: service('PaymentHistoryService'),
      simulator: { enabled: false, tokenize: async () => { throw new Error('simulador apagado'); }, pay: async () => { throw new Error('simulador apagado'); } },
    },
    notifications: { preferences: service('PreferencesService'), inbox: service('NotificationService'), devices: service('DeviceService') },
    support: {
      householdTickets: {
        open: mode === 'notFound'
          ? async () => { throw new NotFound('Ticket no encontrado', 'ticket_not_found'); }
          : () => { throw new Error('unused: householdTickets.open'); },
        list: mode === 'notFound'
          ? async () => ({ items: [], total: 0, page: 1, limit: 20 })
          : () => { throw new Error('unused: householdTickets.list'); },
        get: mode === 'notFound'
          ? async () => { throw new NotFound('Ticket no encontrado', 'ticket_not_found'); }
          : () => { throw new Error('unused: householdTickets.get'); },
        addMessage: mode === 'notFound'
          ? async () => { throw new NotFound('Ticket no encontrado', 'ticket_not_found'); }
          : () => { throw new Error('unused: householdTickets.addMessage'); },
      },
    },
  };
}