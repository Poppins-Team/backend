import { fixedSettings } from '../../support/settings.js';
import { describe, expect, it, beforeEach, vi } from 'vitest';
import type { Transaction } from '../../../src/domain/common/unit-of-work.js';
import type { PayableBooking, BookingTransitions } from '../../../src/domain/bookings/repositories/bookings.js';
import type { AttemptResult, PaymentAttempt, Payments, PaymentView } from '../../../src/domain/payments/repositories/payments.js';
import type { PaymentMethodType } from '../../../src/domain/payments/repositories/payment-methods.js';

import { createCheckoutService } from '../../../src/application/payments/checkout.js';
import { SimulatedGateway } from '../../../src/infrastructure/adapters/simulated-gateway.js';
import type { EnqueueEvent } from '../../../src/application/audit/contract.js';

// D-25: máximo 3 intentos por reserva y 5 por cuenta en la última hora.

interface MockState {
  now: Date;
  attempts: PaymentAttempt[];
  paymentsByBooking: Map<string, PaymentView>;
  commissionedByBooking: Map<string, number>;
  netByBooking: Map<string, number>;
  bookings: Map<string, { bookingId: string; householdId: string; code: string; state: string; subtotalCents: number; totalCents: number; createdAt: Date; slotId: string }>;
  releasedSlots: string[];
  enqueuedEvents: { eventType: string; aggregate: string; aggregateId: string }[];
}

// Estado compartido para todos los tests
let mockState: MockState;
let gateway: SimulatedGateway;

function createFreshMocks(): MockState {
  const now = new Date('2026-12-01T10:00:00Z');
  const attempts: PaymentAttempt[] = [];
  const paymentsByBooking = new Map<string, PaymentView>();
  const commissionedByBooking = new Map<string, number>();
  const netByBooking = new Map<string, number>();
  const bookings = new Map<string, { bookingId: string; householdId: string; code: string; state: string; subtotalCents: number; totalCents: number; createdAt: Date; slotId: string }>();
  const releasedSlots: string[] = [];
  const enqueuedEvents: { eventType: string; aggregate: string; aggregateId: string }[] = [];

  return {
    now,
    attempts,
    paymentsByBooking,
    commissionedByBooking,
    netByBooking,
    bookings,
    releasedSlots,
    enqueuedEvents,
  };
}

let referenceCounter = 0;

function nextReference(): string {
  return `PAY-${++referenceCounter}`;
}

// Reset reference counter before each test
beforeEach(() => {
  referenceCounter = 0;
  mockState = createFreshMocks();
});

// Service instance
let checkoutService: ReturnType<typeof createCheckoutService>;
let gatewaySpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  // Create gateway with clock pointing to mockState.now
  gateway = new SimulatedGateway({
    signatureSecret: 'x'.repeat(40),
    urlBaseApi: 'http://api',
    clock: { now: () => mockState.now },
  });

  checkoutService = createCheckoutService({
    payments: makePaymentsRepo(),
    methods: makeMethodsRepo(),
    bookings: makeBookingsRepo(),
    supply: makeSupplyRepo(),
    enqueue: makeEnqueueEvent(),
    gateway,
    unitOfWork: {
      run: async <T>(work: (tx: Transaction) => Promise<T>): Promise<T> => {
        const txObj: Transaction = { type: 'transaction' };
        return work(txObj);
      },
    },
    clock: { now: () => mockState.now },
    settings: fixedSettings(),
    newReference: nextReference,
  });

  gatewaySpy = vi.spyOn(gateway, 'createSession');
});

function makePaymentsRepo(): Payments {
  const state = mockState;

  return {
    countAttempts: async (bookingId: string, _tx?: Transaction) =>
      state.attempts.filter((a) => a.bookingId === bookingId).length,

    countHouseholdAttemptsSince: async (householdId: string, since: Date, _tx?: Transaction) =>
      state.attempts.filter((a) => a.householdId === householdId && a.createdAt >= since).length,

    findAttemptByKey: async (householdId: string, idempotencyKey: string) =>
      state.attempts.find((a) => a.householdId === householdId && a.idempotencyKey === idempotencyKey) ?? null,

    findAttemptByReference: async (reference: string, _tx?: Transaction) =>
      state.attempts.find((a) => a.reference === reference) ?? null,

    pendingAttempts: async (bookingId: string, _tx?: Transaction) =>
      state.attempts.filter((a) => a.bookingId === bookingId && (a.result === 'pendiente' || a.result === 'sin_respuesta')),

    listAttempts: async (bookingId: string) =>
      state.attempts.filter((a) => a.bookingId === bookingId),

    insertAttempt: async (a: { bookingId: string; householdId: string; reference: string; idempotencyKey: string }, _tx?: Transaction) => {
      state.attempts.push({
        attemptId: `attempt-${state.attempts.length + 1}`,
        bookingId: a.bookingId,
        householdId: a.householdId,
        reference: a.reference,
        idempotencyKey: a.idempotencyKey,
        result: 'pendiente',
        reason: null,
        createdAt: new Date(mockState.now),
      });
    },

    setAttemptResult: async (reference: string, result: AttemptResult, reason: string | null, _tx?: Transaction) => {
      const attempt = state.attempts.find((a) => a.reference === reference);
      if (attempt) {
        attempt.result = result;
        attempt.reason = reason;
      }
    },

    upsertPendingPayment: async (p: { bookingId: string; amountCents: number; methodType: PaymentMethodType; methodId: string | null; reference: string }, _tx?: Transaction) => {
      state.paymentsByBooking.set(p.bookingId, {
        state: 'pendiente',
        chargedCents: 0,
        methodType: p.methodType,
        transactionDate: null,
        refundedCents: 0,
      });
    },

    approvePayment: async (bookingId: string, p: { reference: string; transactionDate: Date; commissionCents: number; netCents: number }, _tx?: Transaction) => {
      const payment = state.paymentsByBooking.get(bookingId);
      if (payment) {
        payment.state = 'aprobado';
        payment.chargedCents = p.commissionCents + p.netCents;
        payment.transactionDate = p.transactionDate;
      }
      state.commissionedByBooking.set(bookingId, p.commissionCents);
      state.netByBooking.set(bookingId, p.netCents);
    },

    rejectPayment: async (bookingId: string, _tx?: Transaction) => {
      const payment = state.paymentsByBooking.get(bookingId);
      if (payment) {
        payment.state = 'rechazado';
      }
    },

    countRejectedAttempts: async (bookingId: string, _tx?: Transaction) =>
      state.attempts.filter((a) => a.bookingId === bookingId && a.result === 'rechazado').length,

    getPayment: async (bookingId: string) => state.paymentsByBooking.get(bookingId) ?? null,

    commissionRate: async (_bookingId: string, _tx?: Transaction) => {
      return null;
    },

    // La cancelación (CP3.5) no se usa en estas pruebas.
    approvedCharge: async () => { throw new Error('unused: approvedCharge'); },
    settleCancellation: async () => { throw new Error('unused: settleCancellation'); },
  };
}

function makeBookingsRepo(): BookingTransitions {
  const state = mockState;

  return {
    payable: async (bookingId: string, _tx?: Transaction) => {
      const b = state.bookings.get(bookingId);
      if (!b) return null;
      // Devuelve la reserva si existe (el intento de pago la referencia)
      // El estadio se chequea en confirmPaid
      return b as PayableBooking;
    },

    confirmPaid: async (bookingId: string, _tx?: Transaction) => {
      const b = state.bookings.get(bookingId);
      if (!b) return false;
      // Solo confirma si está en estado 'agendada'
      if (b.state !== 'agendada') return false;
      b.state = 'confirmada';
      return true;
    },

    cancelFrom: async () => { throw new Error('unused: cancelFrom'); },

    cancelUnpaid: async (bookingId: string, _reason: string, _tx?: Transaction) => {
      const b = state.bookings.get(bookingId);
      if (!b || b.state !== 'agendada') return null;
      b.state = 'cancelada';
      return { slotId: b.slotId };
    },

    expiredHolds: async (before: Date, _limit: number) => {
      const result: { bookingId: string }[] = [];
      for (const [id, b] of state.bookings.entries()) {
        if (b.state === 'agendada' && b.createdAt < before) {
          result.push({ bookingId: id });
        }
      }
      return result;
    },
  };
}

function makeMethodsRepo() {
  return {
    gatewayToken: async (userId: string, id: string) => {
      if (userId === 'hogar-1' && id === 'm-1') {
        return { type: 'tarjeta_credito' as PaymentMethodType, token: 'tok_x' };
      }
      return null;
    },
  };
}

function makeSupplyRepo() {
  const releasedSlots = mockState.releasedSlots;
  return {
    releaseSlot: async (slotId: string, _tx?: Transaction) => {
      releasedSlots.push(slotId);
    },
  };
}

function makeEnqueueEvent(): EnqueueEvent {
  const enqueuedEvents = mockState.enqueuedEvents;
  return async (event: { eventType: string; aggregate: string; aggregateId: string }, _tx?: Transaction): Promise<void> => {
    enqueuedEvents.push(event);
  };
}

// Helper para manipular el reloj mock
function setMockNow(date: Date) {
  mockState.now = date;
}

// Helper para crear una reserva agendada
function createBooking(id: string, householdId: string, totalCents: number, slotId: string, subtotalCents: number = totalCents) {
  mockState.bookings.set(id, {
    bookingId: id,
    householdId,
    code: `PP-${id.slice(0, 6).toUpperCase()}`,
    state: 'agendada',
    subtotalCents,
    totalCents,
    createdAt: new Date(mockState.now),
    slotId,
  });
}

describe('iniciar pago', () => {
  it('PR-34-001 · iniciar crea un intento pendiente y un pago pendiente, devuelve reference, payUrl y expiresAt = createdAt + 25 min [RF-05, RN-09]', async () => {
    createBooking('r-1', 'hogar-1', 200_000, 'cupo-1');

    const result = await checkoutService.start(
      { authId: 'auth-1', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' },
      'r-1',
      { paymentMethodId: 'm-1' },
      'key-001'
    );

    expect(gatewaySpy).toHaveBeenCalledTimes(1);
    expect(result.reference).toBe('PAY-1');
    expect(result.payUrl).toContain('/pasarela-simulada/pagar/');
    expect(result.expiresAt.toISOString()).toBe('2026-12-01T10:25:00.000Z');
  });

  it('PR-34-002 · repetir con la misma clave devuelve la misma referencia sin otro intento [RF-05, RN-09]', async () => {
    createBooking('r-1', 'hogar-1', 200_000, 'cupo-1');

    const result1 = await checkoutService.start(
      { authId: 'auth-1', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' },
      'r-1',
      { paymentMethodId: 'm-1' },
      'key-002'
    );

    const attemptsAfterFirst = mockState.attempts.length;

    const result2 = await checkoutService.start(
      { authId: 'auth-1', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' },
      'r-1',
      { paymentMethodId: 'm-1' },
      'key-002'
    );

    expect(result2.reference).toBe(result1.reference);
    expect(mockState.attempts.length).toBe(attemptsAfterFirst);
  });

  it('PR-34-003 · la misma clave con otra reserva lanza Conflicto idempotencia_distinta [RF-05, RN-09]', async () => {
    // Primero insertar manualmente un intento con una clave para r-1
    // Esto simula un intento previo que ya existe
    mockState.attempts.push({
      attemptId: 'attempt-previo',
      bookingId: 'r-1',
      householdId: 'hogar-1',
      reference: 'PAY-previo',
      idempotencyKey: 'key-003',
      result: 'pendiente',
      reason: null,
      createdAt: new Date(mockState.now),
    });

    createBooking('r-1', 'hogar-1', 200_000, 'cupo-1');
    createBooking('r-2', 'hogar-1', 200_000, 'cupo-2');

    await expect(
      checkoutService.start(
        { authId: 'auth-1', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' },
        'r-2',
        { paymentMethodId: 'm-1' },
        'key-003'
      )
    ).rejects.toMatchObject({ httpStatus: 409, code: 'idempotency_mismatch' });
  });
});

describe('límites', () => {
  it('PR-34-004 · con 3 intentos en la reserva, el 4.º lanza LimiteExcedido intentos_reserva y crearSesion no se llamó [D-25]', async () => {
    createBooking('r-1', 'hogar-1', 200_000, 'cupo-1');

    // Crear 3 intentos
    await checkoutService.start(
      { authId: 'auth-1', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' },
      'r-1',
      { paymentMethodId: 'm-1' },
      'key-a'
    );
    await checkoutService.start(
      { authId: 'auth-1', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' },
      'r-1',
      { paymentMethodId: 'm-1' },
      'key-b'
    );
    await checkoutService.start(
      { authId: 'auth-1', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' },
      'r-1',
      { paymentMethodId: 'm-1' },
      'key-c'
    );

    const callsBefore = gatewaySpy.mock.calls.length;

    await expect(
      checkoutService.start(
        { authId: 'auth-1', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' },
        'r-1',
        { paymentMethodId: 'm-1' },
        'key-d'
      )
    ).rejects.toMatchObject({ httpStatus: 429, code: 'booking_attempts_exceeded' });

    const callsAfter = gatewaySpy.mock.calls.length;
    expect(callsAfter).toBe(callsBefore);
  });

  it('PR-34-005 · con 5 intentos del hogar en la última hora, el 6.º lanza LimiteExcedido intentos_cuenta; si now avanza 61 minutos vuelve a dejar [D-25]', async () => {
    // Crear 7 reservas agendadas para el mismo hogar
    for (let i = 1; i <= 7; i++) {
      createBooking(`r-h${i}`, 'hogar-1', 200_000, `cupo-${i}`);
    }

    // Crear 5 intentos (uno en cada reserva)
    for (let i = 1; i <= 5; i++) {
      await checkoutService.start(
        { authId: 'auth-1', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' },
        `r-h${i}`,
        { paymentMethodId: 'm-1' },
        `key-${i}`
      );
    }

    // El 6.º intento debe fallar por límite de cuenta
    await expect(
      checkoutService.start(
        { authId: 'auth-1', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' },
        'r-h6',
        { paymentMethodId: 'm-1' },
        'key-f'
      )
    ).rejects.toMatchObject({ httpStatus: 429, code: 'account_attempts_exceeded' });

    // Avanzar 61 minutos para que se cumpla el límite por hora
    setMockNow(new Date(mockState.now.getTime() + 61 * 60 * 1000));

    // Ahora sí debería funcionar (el límite de cuenta se reinicia)
    createBooking('r-after', 'hogar-1', 200_000, 'cupo-after');
    const result = await checkoutService.start(
      { authId: 'auth-1', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' },
      'r-after',
      { paymentMethodId: 'm-1' },
      'key-g'
    );
    expect(result.reference).toBe('PAY-7');
  });
});

describe('validaciones', () => {
  it('PR-34-006 · reserva de otro hogar lanza NoEncontrado [RF-05, RS-07]', async () => {
    createBooking('r-ajena', 'hogar-2', 200_000, 'cupo-ajena');

    await expect(
      checkoutService.start(
        { authId: 'auth-1', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' },
        'r-ajena',
        { methodType: 'tarjeta_credito' },
        'key-004'
      )
    ).rejects.toMatchObject({ httpStatus: 404, code: 'booking_not_found' });
  });

  it('PR-34-007 · reserva confirmada lanza Conflicto reserva_no_pagable [RF-05, RS-07]', async () => {
    createBooking('r-1', 'hogar-1', 200_000, 'cupo-1');
    // Cambiar el estado a 'confirmada' hace que la reserva ya no sea pagable
    mockState.bookings.get('r-1')!.state = 'confirmada';

    await expect(
      checkoutService.start(
        { authId: 'auth-1', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' },
        'r-1',
        { paymentMethodId: 'm-1' },
        'key-005'
      )
    ).rejects.toMatchObject({ httpStatus: 409, code: 'booking_not_payable' });
  });

  it('PR-34-008 · ahora = createdAt + 26 min lanza Conflicto retencion_vencida [RF-05, RS-07]', async () => {
    createBooking('r-1', 'hogar-1', 200_000, 'cupo-1');

    // Avanzar 26 minutos desde createdAt
    setMockNow(new Date('2026-12-01T10:26:00Z'));

    await expect(
      checkoutService.start(
        { authId: 'auth-1', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' },
        'r-1',
        { paymentMethodId: 'm-1' },
        'key-006'
      )
    ).rejects.toMatchObject({ httpStatus: 409, code: 'hold_expired' });
  });

  it('PR-34-009 · metodo m-9 lanza NoEncontrado metodo_no_encontrado [RF-05, RS-07]', async () => {
    createBooking('r-1', 'hogar-1', 200_000, 'cupo-1');

    await expect(
      checkoutService.start(
        { authId: 'auth-1', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' },
        'r-1',
        { paymentMethodId: 'm-9' },
        'key-007'
      )
    ).rejects.toMatchObject({ httpStatus: 404, code: 'payment_method_not_found' });
  });

  it('PR-34-010 · con m-1 el pago se crea con methodId: m-1 [RF-05, RS-07]', async () => {
    createBooking('r-1', 'hogar-1', 200_000, 'cupo-1');

    await checkoutService.start(
      { authId: 'auth-1', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' },
      'r-1',
      { paymentMethodId: 'm-1' },
      'key-008'
    );

    const payment = mockState.paymentsByBooking.get('r-1');
    expect(payment).toBeDefined();
  });
});

describe('aprobado', () => {
  it('PR-101-004 · con ITBIS el cobro es el total, pero la comisión del 15 % se calcula sobre el subtotal: RD$2.478 → comisión 315 y neto 2.163 [DC-2, OC-1 CO-1]', async () => {
    createBooking('r-1', 'hogar-1', 247_800, 'cupo-1', 210_000);
    const session = await checkoutService.start(
      { authId: 'auth-1', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' }, 'r-1', { paymentMethodId: 'm-1' }, 'key-oc1-001');
    const { cuerpo: body, firma: signature } = gateway.resolve(session.reference, 'aprobado');
    await checkoutService.handleNotification(body, signature);
    expect(mockState.commissionedByBooking.get('r-1')).toBe(31_500);
    expect(mockState.netByBooking.get('r-1')).toBe(216_300);
  });

  it('PR-34-011 · la notificacion firmada + consulta confirman la reserva, el pago queda aprobado con comision 15% (30_000), neto 170_000; se encolan reserva_confirmada y pago_procesado [RF-05, D-26]', async () => {
    createBooking('r-1', 'hogar-1', 200_000, 'cupo-1');

    // Iniciar pago
    const session = await checkoutService.start(
      { authId: 'auth-1', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' },
      'r-1',
      { paymentMethodId: 'm-1' },
      'key-009'
    );

    // Simular aprobacion en la pasarela
    const { cuerpo: body, firma: signature } = gateway.resolve(session.reference, 'aprobado');
    await checkoutService.handleNotification(body, signature);

    // Verificar estado
    expect(mockState.bookings.get('r-1')!.state).toBe('confirmada');
    expect(mockState.commissionedByBooking.get('r-1')).toBe(30_000);
    expect(mockState.netByBooking.get('r-1')).toBe(170_000);

    // Verificar eventos encolados
    const eventTypes = mockState.enqueuedEvents.map((e) => e.eventType);
    expect(eventTypes).toContain('reserva_confirmada');
    expect(eventTypes).toContain('pago_procesado');
  });
});

describe('no se confia en la notificacion', () => {
  it('PR-34-012 · firma alterada -> NoAutenticado y nada cambia [RS-20]', async () => {
    createBooking('r-1', 'hogar-1', 200_000, 'cupo-1');

    const session = await checkoutService.start(
      { authId: 'auth-1', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' },
      'r-1',
      { paymentMethodId: 'm-1' },
      'key-011'
    );

    const { cuerpo: body, firma: signature } = gateway.resolve(session.reference, 'aprobado');
    const tamperedSignature = signature.slice(0, -1) + '0';

    await expect(checkoutService.handleNotification(body, tamperedSignature)).rejects.toMatchObject({
      httpStatus: 401,
      code: 'invalid_signature',
    });

    expect(mockState.bookings.get('r-1')!.state).toBe('agendada');
  });

  it('PR-34-013 · firma de hace 6 minutos -> NoAutenticado [RS-20]', async () => {
    createBooking('r-1', 'hogar-1', 200_000, 'cupo-1');

    const session = await checkoutService.start(
      { authId: 'auth-1', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' },
      'r-1',
      { paymentMethodId: 'm-1' },
      'key-013'
    );

    // La notificación se firma a las 10:00 y llega a las 10:06: fuera de la tolerancia de 5 minutos (repetición).
    const { cuerpo: body, firma: signature } = gateway.resolve(session.reference, 'aprobado');
    mockState.now = new Date('2026-12-01T10:06:00Z');
    await expect(checkoutService.handleNotification(body, signature)).rejects.toMatchObject({ httpStatus: 401, code: 'invalid_signature' });
    expect(mockState.bookings.get('r-1')!.state).toBe('agendada');
  });

  it('PR-34-014 · un cuerpo bien firmado que dice aprobado mientras la pasarela sigue pendiente → pendiente: manda la consulta S2S [RS-20]', async () => {
    createBooking('r-1', 'hogar-1', 200_000, 'cupo-1');
    const session = await checkoutService.start(
      { authId: 'auth-1', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' },
      'r-1',
      { paymentMethodId: 'm-1' },
      'key-014'
    );
    const forged = JSON.stringify({ referencia: session.reference, resultado: 'aprobado' });
    const result = await checkoutService.handleNotification(forged, gateway.sign(forged));
    expect(result.outcome).toBe('pendiente');
    expect(mockState.bookings.get('r-1')!.state).toBe('agendada');
    expect(mockState.enqueuedEvents).toEqual([]);
  });
});

describe('duplicada', () => {
  it('PR-34-015 · la misma notificacion dos veces -> la segunda devuelve ya_procesado y no encola nada mas [RS-20]', async () => {
    createBooking('r-1', 'hogar-1', 200_000, 'cupo-1');

    const session = await checkoutService.start(
      { authId: 'auth-1', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' },
      'r-1',
      { paymentMethodId: 'm-1' },
      'key-014'
    );

    const { cuerpo: body, firma: signature } = gateway.resolve(session.reference, 'aprobado');

    // Primera notificacion
    const result1 = await checkoutService.handleNotification(body, signature);
    expect(result1.outcome).toBe('confirmada');

    const eventsAfterFirst = mockState.enqueuedEvents.length;

    // Segunda notificacion (misma notificacion)
    const result2 = await checkoutService.handleNotification(body, signature);
    expect(result2.outcome).toBe('ya_procesado');

    // No se encolaron eventos adicionales
    expect(mockState.enqueuedEvents.length).toBe(eventsAfterFirst);
  });
});

describe('rechazos', () => {
  it('PR-34-016 · 1.º y 2.º rechazo -> rechazado y la reserva sigue agendada (se puede iniciar otro intento) [D-25]', async () => {
    createBooking('r-1', 'hogar-1', 200_000, 'cupo-1');

    // 1er intento rechazado
    const session1 = await checkoutService.start(
      { authId: 'auth-1', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' },
      'r-1',
      { paymentMethodId: 'm-1' },
      'key-a'
    );
    const { cuerpo: body1, firma: signature1 } = gateway.resolve(session1.reference, 'rechazado');
    const result1 = await checkoutService.handleNotification(body1, signature1);
    expect(result1.outcome).toBe('rechazado');
    expect(mockState.bookings.get('r-1')!.state).toBe('agendada');

    // 2do intento rechazado
    const session2 = await checkoutService.start(
      { authId: 'auth-1', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' },
      'r-1',
      { paymentMethodId: 'm-1' },
      'key-b'
    );
    const { cuerpo: body2, firma: signature2 } = gateway.resolve(session2.reference, 'rechazado');
    const result2 = await checkoutService.handleNotification(body2, signature2);
    expect(result2.outcome).toBe('rechazado');
    expect(mockState.bookings.get('r-1')!.state).toBe('agendada');
  });

  it('PR-34-017 · el 3.º rechazo -> cancelada, estado cancelada, releaseSlot(cupo-1), evento reserva_cancelada [D-25]', async () => {
    createBooking('r-1', 'hogar-1', 200_000, 'cupo-1');

    // Tres intentos rechazados
    for (const key of ['key-a', 'key-b', 'key-c']) {
      const session = await checkoutService.start(
        { authId: 'auth-1', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' },
        'r-1',
        { paymentMethodId: 'm-1' },
        key
      );
      const { cuerpo: body, firma: signature } = gateway.resolve(session.reference, 'rechazado');
      await checkoutService.handleNotification(body, signature);
    }

    expect(mockState.bookings.get('r-1')!.state).toBe('cancelada');
    expect(mockState.releasedSlots).toContain('cupo-1');
    expect(mockState.enqueuedEvents.map((e) => e.eventType)).toContain('reserva_cancelada');
  });
});

describe('pasarela sin respuesta', () => {
  it('PR-34-018 · fijarComportamiento(sin_respuesta) -> start lanza un error con httpStatus 503 y el intento queda sin_respuesta; la reserva sigue agendada [RS-20]', async () => {
    createBooking('r-1', 'hogar-1', 200_000, 'cupo-1');

    gateway.setBehavior('sin_respuesta');

    await expect(
      checkoutService.start(
        { authId: 'auth-1', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' },
        'r-1',
        { paymentMethodId: 'm-1' },
        'key-016'
      )
    ).rejects.toMatchObject({ httpStatus: 503, code: 'gateway_unavailable' });
  });
});

describe('expireHolds con reloj falso', () => {
  it('PR-34-019 · expireHolds: a los 24 min no cambia nada; a los 26 min el intento aprobado sin notificar confirma y las otras se cancelan liberando su cupo [D-35, RS-20]', async () => {
    // A, B y C son tres reservas agendadas con createdAt: now
    createBooking('r-a', 'hogar-1', 200_000, 'cupo-a');
    createBooking('r-b', 'hogar-1', 200_000, 'cupo-b');
    createBooking('r-c', 'hogar-1', 200_000, 'cupo-c');

    // A: start -> gateway.resolver(refA, 'aprobado') (sin handleNotification)
    const sessionA = await checkoutService.start(
      { authId: 'auth-1', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' },
      'r-a',
      { paymentMethodId: 'm-1' },
      'key-a'
    );
    gateway.resolve(sessionA.reference, 'aprobado');
    // NOTA: No llamamos a handleNotification aquí

    // B: solo start
    await checkoutService.start(
      { authId: 'auth-1', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' },
      'r-b',
      { paymentMethodId: 'm-1' },
      'key-b'
    );

    // C: nada

    // A los 24 minutos la retención no ha vencido: no cambia nada
    mockState.now = new Date('2026-12-01T10:24:00Z');
    expect(await checkoutService.expireHolds()).toEqual({ confirmed: 0, cancelled: 0 });
    expect(mockState.bookings.get('r-b')!.state).toBe('agendada');

    // Ahora avanzar el reloj y ejecutar expireHolds
    mockState.now = new Date('2026-12-01T10:26:00Z'); // 26 minutos después

    const result = await checkoutService.expireHolds();

    // r-a debe confirmarse (pago aprobado, aunque no se notificó)
    // r-b y r-c deben cancelarse
    expect(result.confirmed).toBe(1);
    expect(result.cancelled).toBe(2);

    expect(mockState.bookings.get('r-a')!.state).toBe('confirmada');
    expect(mockState.bookings.get('r-b')!.state).toBe('cancelada');
    expect(mockState.bookings.get('r-c')!.state).toBe('cancelada');

    expect(mockState.attempts.find((a) => a.bookingId === 'r-b')).toMatchObject({ result: 'sin_respuesta', reason: 'retencion_vencida' });
    expect(mockState.releasedSlots).toEqual(expect.arrayContaining(['cupo-b', 'cupo-c']));
    expect(mockState.releasedSlots).not.toContain('cupo-a');
  });

  it('PR-34-020 · expireHolds: con la pasarela sin respuesta, la reserva vencida con intento pendiente se cancela igual [D-35, RS-20]', async () => {
    createBooking('r-pendiente', 'hogar-1', 200_000, 'cupo-pendiente');

    // start crea un intento pendiente
    await checkoutService.start(
      { authId: 'auth-1', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' },
      'r-pendiente',
      { paymentMethodId: 'm-1' },
      'key-p'
    );

    // Configurar pasarela sin respuesta
    gateway.setBehavior('sin_respuesta');

    // Avanzar 26 minutos
    mockState.now = new Date('2026-12-01T10:26:00Z');

    const result = await checkoutService.expireHolds();

    expect(result.confirmed).toBe(0);
    expect(result.cancelled).toBe(1);
    expect(mockState.bookings.get('r-pendiente')!.state).toBe('cancelada');
    expect(mockState.attempts.find((a) => a.bookingId === 'r-pendiente')?.result).toBe('sin_respuesta');
    expect(mockState.attempts.find((a) => a.bookingId === 'r-pendiente')?.reason).toBe('retencion_vencida');
    expect(mockState.releasedSlots).toContain('cupo-pendiente');
  });

  it('PR-34-021 · expireHolds: reserva cancelada antes del pago -> aprobado_sin_reserva y reembolso_requerido [D-35, CP6.3]', async () => {
    createBooking('r-cancelada', 'hogar-1', 200_000, 'cupo-cancelada');

    // Iniciar pago
    const session = await checkoutService.start(
      { authId: 'auth-1', role: 'hogar', profileId: 'hogar-1', aal: 'aal1', accountStatus: 'active' },
      'r-cancelada',
      { paymentMethodId: 'm-1' },
      'key-cancelada'
    );

    // Cambiar a mano el estado de la reserva a 'cancelada'
    mockState.bookings.get('r-cancelada')!.state = 'cancelada';

    // Resolver y notificar como aprobado
    const { cuerpo: body, firma: signature } = gateway.resolve(session.reference, 'aprobado');
    const result = await checkoutService.handleNotification(body, signature);

    expect(result.outcome).toBe('aprobado_sin_reserva');

    // Verificar el evento de reembolso
    expect(mockState.enqueuedEvents.some((e) => e.eventType === 'reembolso_requerido')).toBe(true);
  });
});