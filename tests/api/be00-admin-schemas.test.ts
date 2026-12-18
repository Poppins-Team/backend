import { describe, expect, it } from 'vitest';
import { adminCompaniesPageSchema, verificationsPageSchema } from '../../src/interfaces/http/schemas/admin/certification.schema.js';
import { auditLogPageSchema } from '../../src/interfaces/http/schemas/admin/reports.schema.js';
import { adminReviewsPageSchema, adminTicketsPageSchema } from '../../src/interfaces/http/schemas/admin/support.schema.js';
import { companyBookingSchema } from '../../src/interfaces/http/schemas/company/company-bookings.schema.js';
import { companyServiceSchema } from '../../src/interfaces/http/schemas/company/company.schema.js';

/**
 * Esquemas de respuesta que agrega BE00 a las listas del administrador (solo validan la forma del contrato;
 * el dato real lo prueban las pruebas de integración de cada requerimiento).
 */
const company = {
  idEmpresa: '00000000-0000-4000-8000-000000000001', razonSocial: 'Limpieza SRL', nombreComercial: 'Limpieza', rnc: '131234567', estado: 'certificada',
  fechaCertificacion: '2026-01-02T10:00:00.000Z', fechaCreacion: '2026-01-01T10:00:00.000Z', verificacionPendiente: false,
  calificacionPromedio: 4.5, totalResenas: 3, tasaComision: null,
};
const page = (elementos: unknown[]) => ({ elementos, pagina: 1, limite: 20, total: elementos.length });

describe('BE00 · esquemas de respuesta de las listas del administrador', () => {
  it('PR-121-011 · GET /admin/empresas exige totalPersonal entero ≥ 0 en cada elemento [BE-002]', () => {
    expect(adminCompaniesPageSchema.safeParse(page([{ ...company, totalPersonal: 0 }])).success).toBe(true);
    expect(adminCompaniesPageSchema.safeParse(page([{ ...company, totalPersonal: 7 }])).success).toBe(true);
    expect(adminCompaniesPageSchema.safeParse(page([company])).success).toBe(false);
    expect(adminCompaniesPageSchema.safeParse(page([{ ...company, totalPersonal: -1 }])).success).toBe(false);
    expect(adminCompaniesPageSchema.safeParse(page([{ ...company, totalPersonal: 1.5 }])).success).toBe(false);
  });

  it('PR-126-001 · GET /admin/empresas exige tasaComision número o null en cada elemento [BE-018]', () => {
    const item = { ...company, totalPersonal: 0 };
    expect(adminCompaniesPageSchema.safeParse(page([{ ...item, tasaComision: 12.5 }])).success).toBe(true);
    expect(adminCompaniesPageSchema.safeParse(page([{ ...item, tasaComision: null }])).success).toBe(true);
    expect(adminCompaniesPageSchema.safeParse(page([{ ...item, tasaComision: undefined }])).success).toBe(false);
    expect(adminCompaniesPageSchema.safeParse(page([{ ...item, tasaComision: '12.50' }])).success).toBe(false);
  });
});

describe('BE003 · esquema de verificaciones con documentos', () => {
  const verificationsBase = {
    tipo: 'empresa' as const, idVerificacion: '00000000-0000-4000-8000-000000000002', idSujeto: '00000000-0000-4000-8000-000000000001',
    nombre: 'Limpieza SRL', idEmpresa: '00000000-0000-4000-8000-000000000001', empresa: 'Limpieza SRL',
    estado: 'pendiente' as const, fechaEnvio: '2026-01-01T10:00:00.000Z', fechaDecision: null,
  };

  it('PR-121-021 · GET /admin/verificaciones exige documentos como array de objetos con campo tipo [BE-003]', () => {
    // Elemento válido con documentos vacíos
    expect(verificationsPageSchema.safeParse(page([{ ...verificationsBase, documentos: [] }])).success).toBe(true);
    // Elemento válido con un documento
    expect(verificationsPageSchema.safeParse(page([{
      ...verificationsBase, documentos: [{ tipo: 'rnc' }],
    }])).success).toBe(true);
    // Elemento válido con múltiples documentos
    expect(verificationsPageSchema.safeParse(page([{
      ...verificationsBase, documentos: [{ tipo: 'cedula' }, { tipo: 'rnc' }, { tipo: 'poliza' }],
    }])).success).toBe(true);
  });

  it('PR-121-022 · GET /admin/verificaciones falla si documentos[] tiene claves extra [BE-003]', () => {
    // Falla si hay un campo extra dentro de documentos[]
    expect(verificationsPageSchema.safeParse(page([{
      ...verificationsBase, documentos: [{ tipo: 'rnc', idDocumento: '00000000-0000-4000-8000-000000000003' }],
    }])).success).toBe(false);
    // Falla si falta el campo tipo
    expect(verificationsPageSchema.safeParse(page([{
      ...verificationsBase, documentos: [{ idDocumento: '00000000-0000-4000-8000-000000000003' }],
    }])).success).toBe(false);
    // Falla si tipo no es string
    expect(verificationsPageSchema.safeParse(page([{
      ...verificationsBase, documentos: [{ tipo: 123 }],
    }])).success).toBe(false);
  });

  it('PR-121-023 · GET /admin/verificaciones falla si documentos no es array [BE-003]', () => {
    // Falla si documentos es string
    expect(verificationsPageSchema.safeParse(page([{ ...verificationsBase, documentos: 'rnc' }])).success).toBe(false);
    // Falla si documentos es objeto
    expect(verificationsPageSchema.safeParse(page([{ ...verificationsBase, documentos: { tipo: 'rnc' } }])).success).toBe(false);
    // Falla si documentos es número
    expect(verificationsPageSchema.safeParse(page([{ ...verificationsBase, documentos: 123 }])).success).toBe(false);
  });
});

describe('BE-004 · esquema de tickets del administrador con empresa', () => {
  const ticket = {
    idTicket: '00000000-0000-4000-8000-000000000001', codigo: 'TK-ABCDEF', tipo: 'cobro_incorrecto' as const, prioridad: 'alta' as const,
    estado: 'abierto' as const, idReserva: null, slaVencimiento: '2026-01-01T12:00:00.000Z', fechaCreacion: '2026-01-01T10:00:00.000Z',
    fechaActualizacion: '2026-01-01T10:00:00.000Z', abiertoPor: 'hogar' as const, idAdministradorAsignado: null,
  };

  it('PR-121-031 · GET /admin/tickets acepta empresa como objeto o null [BE-004]', () => {
    // Elemento válido con empresa como objeto
    expect(adminTicketsPageSchema.safeParse(page([{ ...ticket, empresa: { idEmpresa: '00000000-0000-4000-8000-000000000002', nombreComercial: 'Empresa Test' } }])).success).toBe(true);
    // Elemento válido con empresa como null
    expect(adminTicketsPageSchema.safeParse(page([{ ...ticket, empresa: null }])).success).toBe(true);
  });

  it('PR-121-032 · GET /admin/tickets rechaza claves extra en empresa [BE-004]', () => {
    // Falla si hay un campo extra dentro de empresa
    expect(adminTicketsPageSchema.safeParse(page([{
      ...ticket, empresa: { idEmpresa: '00000000-0000-4000-8000-000000000002', nombreComercial: 'Empresa Test', nombre: 'Extra' },
    }])).success).toBe(false);
    // Falla si falta el campo nombreComercial
    expect(adminTicketsPageSchema.safeParse(page([{
      ...ticket, empresa: { idEmpresa: '00000000-0000-4000-8000-000000000002' },
    }])).success).toBe(false);
    // Falla si idEmpresa no es UUID
    expect(adminTicketsPageSchema.safeParse(page([{
      ...ticket, empresa: { idEmpresa: 'no-es-uuid', nombreComercial: 'Empresa Test' },
    }])).success).toBe(false);
  });

  it('PR-121-033 · GET /admin/tickets rechaza empresa si no es objeto o null [BE-004]', () => {
    // Falla si empresa es string
    expect(adminTicketsPageSchema.safeParse(page([{ ...ticket, empresa: 'Empresa Test' }])).success).toBe(false);
    // Falla si empresa es número
    expect(adminTicketsPageSchema.safeParse(page([{ ...ticket, empresa: 123 }])).success).toBe(false);
  });
});

describe('BE-005 · esquema de ServicioEmpresa con precio y duración referencial', () => {
  const serviceBase = {
    idCategoria: '00000000-0000-4000-8000-000000000001',
    nombre: 'Limpieza General',
    precioCentavos: 200000,
    duracionMinutos: 180,
    descripcion: null,
    activo: true,
  };

  it('PR-121-041 · GET /empresa/servicios acepta precioReferencialCentavos y duracionReferencialMinutos como entero o null [BE-005]', () => {
    // Elemento válido con referencia completa
    expect(companyServiceSchema.safeParse({
      ...serviceBase,
      precioReferencialCentavos: 250000,
      duracionReferencialMinutos: 180,
    }).success).toBe(true);
    // Elemento válido con referencia null
    expect(companyServiceSchema.safeParse({
      ...serviceBase,
      precioReferencialCentavos: null,
      duracionReferencialMinutos: null,
    }).success).toBe(true);
    // Los dos campos son obligatorios (pueden ser null, pero no faltar)
    expect(companyServiceSchema.safeParse(serviceBase).success).toBe(false);
    expect(companyServiceSchema.safeParse({ ...serviceBase, precioReferencialCentavos: null }).success).toBe(false);
  });

  it('PR-121-042 · GET /empresa/servicios rechaza precioReferencialCentavos o duracionReferencialMinutos no enteros [BE-005]', () => {
    const ok = { ...serviceBase, precioReferencialCentavos: 250000, duracionReferencialMinutos: 180 };
    expect(companyServiceSchema.safeParse(ok).success).toBe(true);
    expect(companyServiceSchema.safeParse({ ...ok, precioReferencialCentavos: 250000.5 }).success).toBe(false);
    expect(companyServiceSchema.safeParse({ ...ok, duracionReferencialMinutos: 180.5 }).success).toBe(false);
    expect(companyServiceSchema.safeParse({ ...ok, precioReferencialCentavos: '250000' }).success).toBe(false);
  });
});

describe('BE-013 · esquema de la página de reseñas del administrador con resumen', () => {
  const reviewsPage = { elementos: [], pagina: 1, limite: 20, total: 0 };

  it('PR-123-011 · GET /admin/resenas exige resumen {promedio, total} y acepta promedio null con total 0 [BE-013]', () => {
    expect(adminReviewsPageSchema.safeParse({ ...reviewsPage, resumen: { promedio: null, total: 0 } }).success).toBe(true);
    expect(adminReviewsPageSchema.safeParse({ ...reviewsPage, resumen: { promedio: 4.25, total: 8 } }).success).toBe(true);
    expect(adminReviewsPageSchema.safeParse(reviewsPage).success).toBe(false);
    expect(adminReviewsPageSchema.safeParse({ ...reviewsPage, resumen: { promedio: 4 } }).success).toBe(false);
    expect(adminReviewsPageSchema.safeParse({ ...reviewsPage, resumen: { promedio: '4.00', total: 1 } }).success).toBe(false);
  });
});

describe('BE-016 · esquema de la bitácora con etiqueta', () => {
  const entry = {
    idBitacora: '00000000-0000-4000-8000-000000000001', idAdministrador: '00000000-0000-4000-8000-000000000002', administrador: 'Ana Pérez',
    accion: 'editar_empresa', entidad: 'empresa', idEntidad: '00000000-0000-4000-8000-000000000003', fecha: '2026-01-02T10:00:00.000Z',
    valorAnterior: null, valorNuevo: null, motivo: null,
  };
  const page = (elementos: unknown[]) => ({ elementos, pagina: 1, limite: 20, total: elementos.length });

  it('PR-124-011 · GET /admin/bitacora acepta etiqueta texto o null y la exige en cada entrada [BE-016]', () => {
    expect(auditLogPageSchema.safeParse(page([{ ...entry, etiqueta: 'Limpieza SRL' }])).success).toBe(true);
    expect(auditLogPageSchema.safeParse(page([{ ...entry, etiqueta: null }])).success).toBe(true);
    expect(auditLogPageSchema.safeParse(page([entry])).success).toBe(false);
    expect(auditLogPageSchema.safeParse(page([{ ...entry, etiqueta: 5 }])).success).toBe(false);
  });
});

describe('BE-006 · esquema del detalle de reserva de la empresa con hitos', () => {
  const { fechaCreacion, fechaEnCamino, horaFin } = companyBookingSchema.shape;
  const date = '2026-01-02T10:00:00.000Z';

  it('PR-124-001 · el detalle exige fechaCreacion y acepta null en fechaEnCamino y horaFin [BE-006]', () => {
    expect(fechaCreacion.safeParse(date).success).toBe(true);
    expect(fechaCreacion.safeParse(null).success).toBe(false);
    expect(fechaCreacion.safeParse(undefined).success).toBe(false);
    for (const field of [fechaEnCamino, horaFin]) {
      expect(field.safeParse(date).success).toBe(true);
      expect(field.safeParse(null).success).toBe(true);
    }
    expect(Object.keys(companyBookingSchema.shape)).toEqual(expect.arrayContaining(['fechaCreacion', 'fechaEnCamino', 'horaFin']));
  });
});
