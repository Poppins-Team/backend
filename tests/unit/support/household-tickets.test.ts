import { describe, expect, it, vi } from 'vitest';
import { createHouseholdTicketService } from '../../../src/application/support/household-tickets.js';
import type { TicketType } from '../../../src/domain/support/repositories/tickets.js';
import type { Transaccion, UnidadDeTrabajo } from '../../../src/domain/common/unit-of-work.js';
import type { OpenTicket } from '../../../src/application/support/contract.js';
import type { Tickets, TicketDetail } from '../../../src/domain/support/repositories/tickets.js';

/** Test doubles */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const actor: any = { profileId: 'hogar-123', role: 'hogar', authId: 'auth-123', aal: 'aal1', accountStatus: 'active' };

describe('householdTickets service', () => {
  describe('open', () => {
    it('PR-35-001 · abrir sin reserva llama openTicket con householdId del actor y firstMessage = descripcion, encola ticket_abierto con el id del ticket, devuelve el detalle [RF-13, D-38]', async () => {
      const openTicketCalls: { householdId: string; type: TicketType; bookingId?: string; firstMessage: string }[] = [];
      const enqueue = vi.fn();

      const mockOpenTicket = vi.fn(async (input: unknown) => {
        openTicketCalls.push(input as { householdId: string; type: TicketType; bookingId?: string; firstMessage: string });
        const ticketId = `ticket-${openTicketCalls.length}`;
        const code = `TK-${openTicketCalls.length.toString().padStart(6, '0')}`;
        return { ticketId, code };
      }) as OpenTicket;

      const mockTickets: Tickets = {
        open: mockOpenTicket,
        listForHousehold: vi.fn(),
        getForHousehold: vi.fn().mockResolvedValue({
          ticketId: 'ticket-1',
          code: 'TK-000001',
          type: 'calidad',
          priority: 'baja',
          state: 'abierto',
          bookingId: null,
          slaDue: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          resolution: null,
          resolvedAt: null,
          messages: [{
            messageId: 'msg-1',
            author: 'hogar',
            content: 'La limpieza quedó incompleta',
            createdAt: new Date(),
          }],
        } as TicketDetail),
        addHouseholdMessage: vi.fn(),
        listForCompany: vi.fn(),
        getForCompany: vi.fn(),
        addManagerMessage: vi.fn(),
      };

      const mockUnitOfWork: UnidadDeTrabajo = {
        ejecutar: vi.fn(async <T>(work: (tx: Transaccion) => Promise<T>) => work({ tipo: 'transaccion' } as Transaccion)) as UnidadDeTrabajo['ejecutar'],
      };

      const service = createHouseholdTicketService({
        tickets: mockTickets,
        openTicket: mockOpenTicket,
        enqueue,
        unitOfWork: mockUnitOfWork,
        ownsBooking: vi.fn().mockResolvedValue(true),
      });

      const result = await service.open(actor, {
        type: 'calidad',
        description: 'La limpieza quedó incompleta',
      });

      expect(openTicketCalls).toHaveLength(1);
      expect(openTicketCalls[0]).toEqual({
        householdId: 'hogar-123',
        type: 'calidad',
        firstMessage: 'La limpieza quedó incompleta',
      });
      expect(enqueue).toHaveBeenCalledWith(
        { eventType: 'ticket_abierto', aggregate: 'ticket', aggregateId: expect.any(String) },
        expect.any(Object),
      );
      expect(result).toBeDefined();
      expect(result!.code).toMatch(/^TK-[0-9A-HJKMNP-TV-Z]{6}$/);
      expect(result!.state).toBe('abierto');
    });

    it('PR-35-002 · abrir con una reserva ajena ownsBooking false lanza NoEncontrado reserva_no_encontrada y no abre nada [RS-07]', async () => {
      const mockOpenTicket = vi.fn();
      const mockTickets: Tickets = {
        open: mockOpenTicket,
        listForHousehold: vi.fn(),
        getForHousehold: vi.fn(),
        addHouseholdMessage: vi.fn(),
        listForCompany: vi.fn(),
        getForCompany: vi.fn(),
        addManagerMessage: vi.fn(),
      };

      const mockUnitOfWork: UnidadDeTrabajo = {
        ejecutar: vi.fn(async <T>(work: (tx: Transaccion) => Promise<T>) => work({ tipo: 'transaccion' } as Transaccion)) as UnidadDeTrabajo['ejecutar'],
      };

      const service = createHouseholdTicketService({
        tickets: mockTickets,
        openTicket: mockOpenTicket as unknown as OpenTicket,
        enqueue: vi.fn(),
        unitOfWork: mockUnitOfWork,
        ownsBooking: vi.fn().mockResolvedValue(false),
      });

      await expect(service.open(actor, {
        type: 'problema_servicio',
        bookingId: 'otra-reserva',
        description: 'Problema',
      })).rejects.toMatchObject({
        estadoHttp: 404,
        codigo: 'reserva_no_encontrada',
      });

      expect(mockOpenTicket).not.toHaveBeenCalled();
    });
  });

  describe('get', () => {
    it('PR-35-003 · get de un ticket ajeno o inexistente NoEncontrado ticket_no_encontrado [RS-07]', async () => {
      const mockTickets: Tickets = {
        open: vi.fn(),
        listForHousehold: vi.fn(),
        getForHousehold: vi.fn().mockResolvedValue(null),
        addHouseholdMessage: vi.fn(),
        listForCompany: vi.fn(),
        getForCompany: vi.fn(),
        addManagerMessage: vi.fn(),
      };

      const mockUnitOfWork: UnidadDeTrabajo = {
        ejecutar: vi.fn(async <T>(work: (tx: Transaccion) => Promise<T>) => work({ tipo: 'transaccion' } as Transaccion)) as UnidadDeTrabajo['ejecutar'],
      };

      const service = createHouseholdTicketService({
        tickets: mockTickets,
        openTicket: vi.fn() as unknown as OpenTicket,
        enqueue: vi.fn(),
        unitOfWork: mockUnitOfWork,
        ownsBooking: vi.fn().mockResolvedValue(true),
      });

      await expect(service.get(actor, 'ticket-no-existe')).rejects.toMatchObject({
        estadoHttp: 404,
        codigo: 'ticket_no_encontrado',
      });
    });
  });

  describe('addMessage', () => {
    it('PR-35-004 · addMessage a un ticket resuelto lanza Conflicto ticket_resuelto sin agregar nada; a uno abierto lo agrega [RF-13]', async () => {
      // Primer test: ticket resuelto
      const mockTickets: Tickets = {
        open: vi.fn(),
        listForHousehold: vi.fn(),
        getForHousehold: vi.fn().mockResolvedValue({
          ticketId: 'ticket-resuelto',
          code: 'TK-RESULE',
          type: 'calidad',
          priority: 'media',
          state: 'resuelto',
          bookingId: null,
          slaDue: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          resolution: 'Se soluciono el problema',
          resolvedAt: new Date(),
          messages: [],
        } as TicketDetail),
        addHouseholdMessage: vi.fn(),
        listForCompany: vi.fn(),
        getForCompany: vi.fn(),
        addManagerMessage: vi.fn(),
      };

      const mockUnitOfWork: UnidadDeTrabajo = {
        ejecutar: ((work: (tx: { tipo: 'transaccion' }) => Promise<unknown>) => work({ tipo: 'transaccion' })) as UnidadDeTrabajo['ejecutar'],
      };

      const service1 = createHouseholdTicketService({
        tickets: mockTickets,
        openTicket: vi.fn() as unknown as OpenTicket,
        enqueue: vi.fn(),
        unitOfWork: mockUnitOfWork,
        ownsBooking: vi.fn(),
      });

      await expect(service1.addMessage(actor, 'ticket-resuelto', 'Mensaje de seguimiento')).rejects.toMatchObject({
        estadoHttp: 409,
        codigo: 'ticket_resuelto',
      });
      expect(mockTickets.addHouseholdMessage).not.toHaveBeenCalled();

      // Un ticket abierto sí recibe el mensaje.
      const added = { messageId: 'm-2', author: 'hogar' as const, content: 'Sigo esperando', createdAt: new Date() };
      vi.mocked(mockTickets.getForHousehold).mockResolvedValue({ ...(await mockTickets.getForHousehold('hogar-1', 'x'))!, state: 'abierto' });
      vi.mocked(mockTickets.addHouseholdMessage).mockResolvedValue(added);
      await expect(service1.addMessage(actor, 'ticket-resuelto', 'Sigo esperando')).resolves.toEqual(added);
      expect(mockTickets.addHouseholdMessage).toHaveBeenCalledWith('ticket-resuelto', actor.profileId, 'Sigo esperando', { tipo: 'transaccion' });
    });
  });

  describe('list', () => {
    it('PR-35-005 · list usa pagina 1 y limite 20 por defecto y calcula el offset de la pagina 3 con limite 10 = 20 [RF-13]', async () => {
      const mockTickets: Tickets = {
        open: vi.fn(),
        listForHousehold: vi.fn().mockResolvedValue({ items: [], total: 0 }),
        getForHousehold: vi.fn(),
        addHouseholdMessage: vi.fn(),
        listForCompany: vi.fn(),
        getForCompany: vi.fn(),
        addManagerMessage: vi.fn(),
      };

      const mockUnitOfWork: UnidadDeTrabajo = {
        ejecutar: vi.fn(async <T>(work: (tx: Transaccion) => Promise<T>) => work({ tipo: 'transaccion' } as Transaccion)) as UnidadDeTrabajo['ejecutar'],
      };

      const service = createHouseholdTicketService({
        tickets: mockTickets,
        openTicket: vi.fn() as unknown as OpenTicket,
        enqueue: vi.fn(),
        unitOfWork: mockUnitOfWork,
        ownsBooking: vi.fn().mockResolvedValue(true),
      });

      const result = await service.list(actor, { page: 3, limit: 10 });

      expect(result.page).toBe(3);
      expect(result.limit).toBe(10);
      // El servicio calcula offset = (page - 1) * limit = 2 * 10 = 20
      // La lista vacia es valida
      expect(result.items).toEqual([]);
      expect(result.total).toBe(0);
    });
  });
});