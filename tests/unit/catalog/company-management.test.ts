import { beforeEach, describe, expect, it } from 'vitest';
import type { VerificationDocument, VerificationRecord } from '../../../src/application/administration/contract.js';
import type { OutboxEvent } from '../../../src/application/audit/contract.js';
import { createCompanyManagementService } from '../../../src/application/catalog/company-management.js';
import type { CompanyAdmin, CompanyOperationalStatus, CompanyProfileAdmin } from '../../../src/domain/catalog/repositories/company-admin.js';
import type { ActorContext } from '../../../src/domain/identity/actor.js';
import { FileInspectorSharp } from '../../../src/infrastructure/adapters/file-inspector.js';
import { InMemoryStorage } from '../../support/doubles/other-doubles.js';
import { minimalPdf, pngImage } from '../../support/files.js';

/** Gestión de la empresa (CP4.1) con dobles: empresa en memoria, almacén en memoria y el inspector real. */
const actor: ActorContext = { authId: 'a-1', role: 'responsable', profileId: 'r-1', aal: 'aal1', accountStatus: 'active', companyId: 'e-1', companyStatus: 'certified' };

let storage: InMemoryStorage;
let profile: CompanyProfileAdmin;
let failSetLogo: boolean;
let opened: { companyId: string; documents: readonly VerificationDocument[] }[];
let events: OutboxEvent[];
let zones: Map<string, { companyId: string; zone: string; province: string; staff: number }>;

function companies(): CompanyAdmin {
  return {
    profile: async (id) => (id === profile.companyId ? { ...profile } : null),
    updateProfile: async (_id, c) => { Object.assign(profile, Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined))); },
    setLogo: async (_id, path) => {
      if (failSetLogo) throw new Error('la base falló');
      const previous = profile.logoPath;
      profile.logoPath = path;
      return { previous };
    },
    zones: async (id) => [...zones].filter(([, z]) => z.companyId === id).map(([zoneId, z]) => ({ zoneId, zone: z.zone, province: z.province, staffCount: z.staff })),
    addZone: async (id, z) => { zones.set(`z-${zones.size + 1}`, { companyId: id, ...z, staff: 0 }); return { zoneId: `z-${zones.size}`, ...z, staffCount: 0 }; },
    updateZone: async (id, zoneId, c) => {
      const z = zones.get(zoneId);
      if (!z || z.companyId !== id) return null;
      Object.assign(z, Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined)));
      return { zoneId, zone: z.zone, province: z.province, staffCount: z.staff };
    },
    deleteZone: async (id, zoneId) => {
      const z = zones.get(zoneId);
      if (!z || z.companyId !== id) return 'not_found';
      if (z.staff > 0) return 'has_staff';
      zones.delete(zoneId);
      return 'deleted';
    },
    zoneBelongs: async (id, zoneId) => zones.get(zoneId)?.companyId === id,
    services: async () => [{ categoryId: 'cat-1', categoryName: 'General', description: null, priceCents: 100_000, durationMinutes: 120, active: true, referencePriceCents: null, referenceDurationMinutes: null }],
    upsertService: async (_id, categoryId) => (categoryId === 'cat-1' ? 'ok' : 'no_category'),
    deleteService: async (_id, categoryId) => categoryId === 'cat-1',
    addons: async () => [{ addonId: 'ad-1', name: 'Nevera', priceCents: 30_000, active: true }],
    upsertAddon: async (_id, addonId) => (addonId === 'ad-1' ? 'ok' : 'no_addon'),
    deleteAddon: async (_id, addonId) => addonId === 'ad-1',
  };
}

function service() {
  return createCompanyManagementService({
    companies: companies(),
    verificationHistory: async (): Promise<VerificationRecord[]> => opened.map((o, i) => ({
      verificationId: `v-${i}`, state: 'pendiente', observations: null, submittedAt: new Date(), decidedAt: null, documentTypes: o.documents.map((d) => d.type),
    })),
    openVerification: async (companyId, documents) => { opened.push({ companyId, documents }); return `v-${opened.length}`; },
    storage, fileInspector: new FileInspectorSharp(),
    enqueue: async (e) => { events.push(e); },
    unitOfWork: { run: (work) => work({ type: 'transaction' }) },
  });
}

const withStatus = (status: CompanyOperationalStatus) => { profile.status = status; };

beforeEach(() => {
  storage = new InMemoryStorage();
  failSetLogo = false;
  opened = [];
  events = [];
  zones = new Map([['z-a', { companyId: 'e-1', zone: 'Naco', province: 'DN', staff: 0 }], ['z-b', { companyId: 'e-1', zone: 'Piantini', province: 'DN', staff: 2 }], ['z-x', { companyId: 'e-2', zone: 'Ajena', province: 'DN', staff: 0 }]]);
  profile = {
    companyId: 'e-1', legalName: 'Limpia SRL', rnc: '101010101', businessEmail: 'e@limpia.do', fiscalAddress: 'Calle 1', tradeName: 'Limpia',
    description: null, phone: '809-555-0000', logoPath: null, bank: null, accountNumber: null, status: 'certificada', certifiedAt: new Date(),
    commissionRate: null, rating: 0, totalReviews: 0,
  };
});

describe('gestión de la empresa', () => {
  it('PR-41-001 · el logo se inspecciona por su contenido: un PNG se guarda en el bucket perfiles y se entrega con URL firmada; un PDF es 400 logo_no_imagen [RS-16, D-10]', async () => {
    const svc = service();
    const view = await svc.setLogo(actor, await pngImage());
    expect(profile.logoPath).toMatch(/^empresas\/e-1\/logo-[0-9a-f-]+\.png$/);
    expect([...storage.files.keys()]).toEqual([`perfiles/${profile.logoPath}`]);
    expect(view.logoUrl).toContain(profile.logoPath);
    expect(view).not.toHaveProperty('logoPath');
    await expect(svc.setLogo(actor, minimalPdf())).rejects.toMatchObject({ httpStatus: 400, code: 'logo_not_image' });
  });

  it('PR-41-002 · un logo nuevo borra el anterior del almacén; si la base falla, el archivo recién subido se borra (compensación) [D-10]', async () => {
    const svc = service();
    await svc.setLogo(actor, await pngImage());
    const first = profile.logoPath!;
    await svc.setLogo(actor, await pngImage());
    expect([...storage.files.keys()]).toEqual([`perfiles/${profile.logoPath}`]);
    expect(profile.logoPath).not.toBe(first);
    failSetLogo = true;
    await expect(svc.setLogo(actor, await pngImage())).rejects.toThrow('la base falló');
    expect([...storage.files.keys()]).toEqual([`perfiles/${profile.logoPath}`]);
  });

  it('PR-41-003 · zonas: una zona con personal no se borra (409 zona_con_personal); una de otra empresa es 404 al editar y al borrar [CP4.1, RS-07]', async () => {
    const svc = service();
    await expect(svc.deleteZone(actor, 'z-b')).rejects.toMatchObject({ httpStatus: 409, code: 'zone_has_staff' });
    await expect(svc.deleteZone(actor, 'z-x')).rejects.toMatchObject({ httpStatus: 404, code: 'zone_not_found' });
    await expect(svc.updateZone(actor, 'z-x', { zone: 'Mía' })).rejects.toMatchObject({ httpStatus: 404 });
    await svc.deleteZone(actor, 'z-a');
    expect((await svc.listZones(actor)).map((z) => z.zoneId)).toEqual(['z-b']);
  });

  it('PR-41-004 · servicios y adicionales: una categoría o un adicional inexistente es 404; quitar uno que no se ofrece es 404 [CP4.1]', async () => {
    const svc = service();
    expect(await svc.putService(actor, 'cat-1', { priceCents: 100_000, durationMinutes: 120 })).toMatchObject({ categoryId: 'cat-1' });
    await expect(svc.putService(actor, 'cat-9', { priceCents: 1, durationMinutes: 60 })).rejects.toMatchObject({ httpStatus: 404, code: 'category_not_found' });
    await expect(svc.deleteService(actor, 'cat-9')).rejects.toMatchObject({ httpStatus: 404, code: 'service_not_found' });
    await expect(svc.putAddon(actor, 'ad-9', { priceCents: 1 })).rejects.toMatchObject({ httpStatus: 404, code: 'addon_not_found' });
    await expect(svc.deleteAddon(actor, 'ad-9')).rejects.toMatchObject({ httpStatus: 404 });
  });

  it('PR-41-005 · reenvío de documentos: con la empresa pendiente abre una verificación nueva con un documento de cada tipo y encola verificacion_pendiente; certificada → 409; incompleto → 400 [CP4.1, D-30]', async () => {
    withStatus('pendiente');
    const svc = service();
    const docs = [{ type: 'rnc', content: minimalPdf() }, { type: 'poliza', content: await pngImage() }, { type: 'representante_legal', content: minimalPdf() }];
    await expect(svc.resubmitDocuments(actor, docs.slice(0, 2))).rejects.toMatchObject({ httpStatus: 400, code: 'incomplete_documents' });
    const result = await svc.resubmitDocuments(actor, docs);
    expect(result.status).toBe('pendiente');
    expect(opened).toHaveLength(1);
    expect(opened[0]!.documents.map((d) => d.type).sort()).toEqual(['poliza', 'representante_legal', 'rnc']);
    expect(storage.files.size).toBe(3);
    expect(events).toEqual([{ eventType: 'verificacion_pendiente', aggregate: 'empresa', aggregateId: 'e-1' }]);

    withStatus('certificada');
    await expect(svc.resubmitDocuments(actor, docs)).rejects.toMatchObject({ httpStatus: 409, code: 'company_not_pending' });
  });
});
