import type { AdminBookingQueryService, AdminBookingService, AdminIncidentService, BookingCancellationService, BookingService, FieldOperationsService } from './bookings/contract.js';
import type { TrackingService } from './tracking/contract.js';
import type { CertificationService, SettingsService } from './administration/contract.js';
import type { ReviewModerationService, ReviewService } from './reviews/contract.js';
import type { CatalogAdminService, CatalogService, CompanyManagementService, SectorService } from './catalog/contract.js';
import type { ReportsService } from './reports/contract.js';
import type { AuditLogService } from './audit/contract.js';
import type {
  AdminCompaniesService, CompanyBookingService, CompanyInsightsService, ScheduleService, TeamService,
} from './company_operations/contract.js';
import type { ReadinessQuery, HealthQuery } from './health/contract.js';
import type {
  AccountService, AdminAccountsService, AdminHouseholdsService, Authenticate, Authorize, CheckActiveSession, HouseholdDataService, ReverseGeocodingService, ProfileService, RegistrationService,
} from './identity/contract.js';
import type { AdminSupportService, CompanyTicketService, HouseholdTicketService } from './support/contract.js';
import type { AdminNoticeService, DeviceService, NotificationService, PreferencesService } from './notifications/contract.js';
import type { AdminAdjustmentsService, AdminPaymentsService, CheckoutService, GatewaySimulator, PaymentHistoryService, PaymentMethodService } from './payments/contract.js';

/** Agregado de contratos que recibe la capa de interfaces (lo arma `composition/container.ts`). */
export interface UseCases {
  health: { query: HealthQuery; queryReadiness: ReadinessQuery };
  identity: {
    authenticate: Authenticate; authorize: Authorize; checkActiveSession: CheckActiveSession;
    accounts: AccountService; registration: RegistrationService; profile: ProfileService; householdData: HouseholdDataService;
    reverseGeocoding: ReverseGeocodingService;
  };
  catalog: CatalogService;
  /** BACKEND-3 G2: catálogo de sectores (lista pública y gestión del administrador). */
  sectors: SectorService;
  bookings: BookingService;
  bookingCancellation: BookingCancellationService;
  tracking: TrackingService;
  reviews: ReviewService;
  /** Rol empresa (Nivel 4). */
  company: { management: CompanyManagementService; team: TeamService; schedule: ScheduleService; bookings: CompanyBookingService;
    insights: CompanyInsightsService; tickets: CompanyTicketService;
  };
  /** Rol personal (Nivel 5): asignaciones, acciones en campo e incidencias. */
  staff: { assignments: FieldOperationsService };
  /** Rol administrador (Nivel 6). */
  admin: {
    certification: CertificationService; accounts: AdminAccountsService; payments: AdminPaymentsService;
    support: AdminSupportService; moderation: ReviewModerationService; bookings: AdminBookingService; bookingQueries: AdminBookingQueryService; settings: SettingsService;
    reports: ReportsService; catalog: CatalogAdminService; auditLog: AuditLogService;
    /** BACKEND-3 G3. */
    households: AdminHouseholdsService;
    /** BACKEND-3 G4. */
    companies: AdminCompaniesService;
    /** BACKEND-3 G7. */
    incidents: AdminIncidentService;
    notices: AdminNoticeService;
    /** BACKEND-3 G8. */
    adjustments: AdminAdjustmentsService;
  };
  payments: { methods: PaymentMethodService; checkout: CheckoutService; history: PaymentHistoryService; simulator: GatewaySimulator };
  notifications: { preferences: PreferencesService; inbox: NotificationService; devices: DeviceService };
  support: { householdTickets: HouseholdTicketService };
}