import type { Pool } from 'pg';
import type { VerificationState } from '../../../domain/administration/repositories/company-verifications.js';
import type {
  AdminCompanyDetail, AdminCompanyFilter, AdminCompanySummary, AdminReviewQueries, AdminStaffVerificationDetail, AdminVerificationFilter,
  AdminVerificationSummary, CompanyOperationalState,
  DocumentRef, VerificationSubject, VerificationWithDocuments,
} from '../../../domain/administration/repositories/review-queries.js';
import { escapeLike, likeContains, orderClause } from '../../../shared/list-query.js';
import type { Mandate } from '../../../shared/mandate.js';
import { PgRepository } from '../pg-repository.js';

/** Certificación y verificación vistas por el administrador (módulo administration, §5.3): solo lectura. */
export const MANDATE: Mandate = 'L';

const COMPANY_SELECT = `
  select e.id_empresa, e.razon_social, e.nombre_comercial, e.rnc, e.estado_operativo, e.fecha_certificacion, e.fecha_creacion,
         e.calificacion_promedio, e.total_resenas,
         coalesce((select v.estado_verificacion = 'pendiente' from public.verificacion_empresa v where v.id_empresa = e.id_empresa
                    order by v.fecha_envio desc, v.id_verificacion_empresa desc limit 1), false) as verificacion_pendiente,
         (select count(*)::int from public.personal p join public.zona_empresa z on z.id_zona_empresa = p.id_zona_empresa
            where z.id_empresa = e.id_empresa and p.correo not like 'eliminado+%@poppins.invalid') as total_personal
    from public.empresa e`;

interface CompanyRow {
  id_empresa: string; razon_social: string; nombre_comercial: string; rnc: string; estado_operativo: CompanyOperationalState;
  fecha_certificacion: Date | null; fecha_creacion: Date; calificacion_promedio: string; total_resenas: number; verificacion_pendiente: boolean;
  total_personal: number;
}

const toCompany = (r: CompanyRow): AdminCompanySummary => ({
  companyId: r.id_empresa, legalName: r.razon_social, tradeName: r.nombre_comercial, rnc: r.rnc, state: r.estado_operativo,
  certifiedAt: r.fecha_certificacion, createdAt: r.fecha_creacion, pendingVerification: r.verificacion_pendiente,
  rating: Number(r.calificacion_promedio), reviewCount: r.total_resenas, staffCount: r.total_personal,
});

interface VerificationRow {
  id: string; estado_verificacion: VerificationState; observaciones: string | null; fecha_envio: Date; fecha_decision: Date | null;
  documentos: { id: string; tipo: string }[] | null;
}

const toVerification = (v: VerificationRow): VerificationWithDocuments => {
  const documents: DocumentRef[] = (v.documentos ?? []).map((d) => ({ documentId: d.id, type: d.tipo }));
  return {
    verificationId: v.id, state: v.estado_verificacion, observations: v.observaciones, submittedAt: v.fecha_envio, decidedAt: v.fecha_decision,
    documentTypes: documents.map((d) => d.type), documents,
  };
};

export class AdminReviewQueriesPg extends PgRepository implements AdminReviewQueries {
  constructor(pool: Pool) {
    super(pool);
  }

  async listCompanies(filter: AdminCompanyFilter, page: { limit: number; offset: number }): Promise<{ items: AdminCompanySummary[]; total: number }> {
    const where = `where ($1::public.estado_operativo_empresa is null or e.estado_operativo = $1::public.estado_operativo_empresa)
                     and ($2::timestamptz is null or e.fecha_creacion >= $2::timestamptz)
                     and ($3::timestamptz is null or e.fecha_creacion < $3::timestamptz)
                     and ($4::text is null or ${likeContains("e.nombre_comercial || ' ' || e.razon_social || ' ' || e.rnc || ' ' || e.correo_empresarial", 4)})`;
    const params = [filter.state ?? null, filter.from ?? null, filter.to ?? null, filter.q === undefined ? null : escapeLike(filter.q)];
    const order = orderClause({ createdAt: 'e.fecha_creacion', tradeName: 'lower(e.nombre_comercial)', rating: 'e.calificacion_promedio' },
      filter.sort, filter.direction, 'e.fecha_creacion desc, e.id_empresa', 'e.id_empresa');
    const [rows, count] = await Promise.all([
      this.query<CompanyRow>(undefined, `${COMPANY_SELECT} ${where} order by ${order} limit $5 offset $6`, [...params, page.limit, page.offset]),
      this.query<{ n: number }>(undefined, `select count(*)::int as n from public.empresa e ${where}`, params),
    ]);
    return { items: rows.rows.map(toCompany), total: count.rows[0]?.n ?? 0 };
  }

  async companyDetail(companyId: string): Promise<AdminCompanyDetail | null> {
    const row = (await this.query<CompanyRow & {
      correo_empresarial: string; telefono_contacto: string; direccion_fiscal: string; descripcion: string | null; tasa_comision: string | null;
    }>(undefined,
      `select x.*, e.correo_empresarial, e.telefono_contacto, e.direccion_fiscal, e.descripcion, e.tasa_comision
         from (${COMPANY_SELECT} where e.id_empresa = $1) x join public.empresa e on e.id_empresa = x.id_empresa`, [companyId])).rows[0];
    if (!row) return null;
    const [zones, managers, staff, verifications] = await Promise.all([
      this.query<{ id_zona_empresa: string; zona: string; provincia: string }>(undefined,
        'select id_zona_empresa, zona, provincia from public.zona_empresa where id_empresa = $1 order by zona, id_zona_empresa', [companyId]),
      this.query<{ id_responsable: string; nombres: string; apellidos: string; correo: string; estado_cuenta: string }>(undefined,
        `select id_responsable, nombres, apellidos, correo, estado_cuenta from public.responsable_empresa
          where id_empresa = $1 order by fecha_invitacion, id_responsable`, [companyId]),
      this.query<{ n: number }>(undefined,
        'select count(*)::int as n from public.personal p join public.zona_empresa z using (id_zona_empresa) where z.id_empresa = $1', [companyId]),
      this.query<VerificationRow>(undefined,
        `select v.id_verificacion_empresa as id, v.estado_verificacion, v.observaciones, v.fecha_envio, v.fecha_decision,
                (select json_agg(json_build_object('id', d.id_documento_empresa, 'tipo', d.tipo) order by d.tipo::text, d.id_documento_empresa)
                   from public.documento_verificacion_empresa d where d.id_verificacion_empresa = v.id_verificacion_empresa) as documentos
           from public.verificacion_empresa v where v.id_empresa = $1
          order by v.fecha_envio desc, v.id_verificacion_empresa desc`, [companyId]),
    ]);
    return {
      ...toCompany(row),
      businessEmail: row.correo_empresarial, phone: row.telefono_contacto, fiscalAddress: row.direccion_fiscal, description: row.descripcion,
      commissionRate: row.tasa_comision === null ? null : Number(row.tasa_comision),
      zones: zones.rows.map((z) => ({ zoneId: z.id_zona_empresa, zone: z.zona, province: z.provincia })),
      managers: managers.rows.map((m) => ({ managerId: m.id_responsable, firstNames: m.nombres, lastNames: m.apellidos, email: m.correo, accountStatus: m.estado_cuenta })),
      staffCount: staff.rows[0]?.n ?? 0,
      verifications: verifications.rows.map(toVerification),
    };
  }

  async listVerifications(filter: AdminVerificationFilter, page: { limit: number; offset: number }): Promise<{ items: AdminVerificationSummary[]; total: number }> {
    // Las dos clases de verificación en una sola lista, la más antigua primero (la que lleva más tiempo esperando).
    const union = `
      select 'empresa'::text as sujeto, v.id_verificacion_empresa as id, e.id_empresa as id_sujeto, e.nombre_comercial as nombre_sujeto,
             e.id_empresa, e.nombre_comercial, v.estado_verificacion, v.fecha_envio, v.fecha_decision
        from public.verificacion_empresa v join public.empresa e using (id_empresa)
      union all
      select 'personal'::text, v.id_verificacion_personal, p.id_personal, p.nombres || ' ' || p.apellidos,
             e.id_empresa, e.nombre_comercial, v.estado_verificacion, v.fecha_envio, v.fecha_decision
        from public.verificacion_personal v
        join public.personal p using (id_personal)
        join public.zona_empresa z on z.id_zona_empresa = p.id_zona_empresa
        join public.empresa e on e.id_empresa = z.id_empresa`;
    const where = `where ($1::text is null or u.sujeto = $1::text)
                     and ($2::public.estado_verificacion is null or u.estado_verificacion = $2::public.estado_verificacion)
                     and ($3::uuid is null or u.id_empresa = $3::uuid)
                     and ($4::timestamptz is null or u.fecha_envio >= $4::timestamptz)
                     and ($5::timestamptz is null or u.fecha_envio < $5::timestamptz)
                     and ($6::text is null or ${likeContains('u.nombre_sujeto', 6)})`;
    const params = [filter.subject ?? null, filter.state ?? null, filter.companyId ?? null, filter.from ?? null, filter.to ?? null,
      filter.q === undefined ? null : escapeLike(filter.q)];
    // Sin orden pedido, la más antigua primero (la que lleva más tiempo esperando).
    const order = orderClause({ submittedAt: 'u.fecha_envio' }, filter.sort ?? (filter.direction ? 'submittedAt' : undefined), filter.direction,
      'u.fecha_envio, u.id', 'u.id');
    const [rows, count] = await Promise.all([
      this.query<{
        sujeto: VerificationSubject; id: string; id_sujeto: string; nombre_sujeto: string; id_empresa: string; nombre_comercial: string;
        estado_verificacion: VerificationState; fecha_envio: Date; fecha_decision: Date | null; tipos_documentos: string[];
      }>(undefined, `select u.*, coalesce((
          select array_agg(x.tipo order by x.tipo)
            from (select d.tipo::text as tipo from public.documento_verificacion_empresa d
                   where u.sujeto = 'empresa' and d.id_verificacion_empresa = u.id
                  union all
                  select d.tipo::text from public.documento_verificacion_personal d
                   where u.sujeto = 'personal' and d.id_verificacion_personal = u.id) x), '{}') as tipos_documentos
      from (${union}) u ${where} order by ${order} limit $7 offset $8`, [...params, page.limit, page.offset]),
      this.query<{ n: number }>(undefined, `select count(*)::int as n from (${union}) u ${where}`, params),
    ]);
    return {
      total: count.rows[0]?.n ?? 0,
      items: rows.rows.map((r) => ({
        subject: r.sujeto, verificationId: r.id, subjectId: r.id_sujeto, subjectName: r.nombre_sujeto, companyId: r.id_empresa,
        companyName: r.nombre_comercial, state: r.estado_verificacion, submittedAt: r.fecha_envio, decidedAt: r.fecha_decision,
        documentTypes: r.tipos_documentos ?? [],
      })),
    };
  }

  async staffVerification(verificationId: string): Promise<AdminStaffVerificationDetail | null> {
    const row = (await this.query<VerificationRow & {
      id_personal: string; nombres: string; apellidos: string; correo: string; estado_verificacion: string; estado_cuenta: string;
      id_empresa: string; nombre_comercial: string; estado_operativo: CompanyOperationalState; vigente: boolean;
    }>(undefined,
      `select v.id_verificacion_personal as id, v.estado_verificacion, v.observaciones, v.fecha_envio, v.fecha_decision,
              (select json_agg(json_build_object('id', d.id_documento_personal, 'tipo', d.tipo) order by d.tipo::text, d.id_documento_personal)
                 from public.documento_verificacion_personal d where d.id_verificacion_personal = v.id_verificacion_personal) as documentos,
              p.id_personal, p.nombres, p.apellidos, p.correo, p.estado_verificacion::text as estado_verificacion, p.estado_cuenta::text as estado_cuenta,
              e.id_empresa, e.nombre_comercial, e.estado_operativo,
              v.id_verificacion_personal = (select x.id_verificacion_personal from public.verificacion_personal x where x.id_personal = v.id_personal
                                             order by x.fecha_envio desc, x.id_verificacion_personal desc limit 1) as vigente
         from public.verificacion_personal v
         join public.personal p using (id_personal)
         join public.zona_empresa z on z.id_zona_empresa = p.id_zona_empresa
         join public.empresa e on e.id_empresa = z.id_empresa
        where v.id_verificacion_personal = $1`, [verificationId])).rows[0];
    if (!row) return null;
    const history = await this.query<VerificationRow>(undefined,
      `select v.id_verificacion_personal as id, v.estado_verificacion, v.observaciones, v.fecha_envio, v.fecha_decision,
              (select json_agg(json_build_object('id', d.id_documento_personal, 'tipo', d.tipo) order by d.tipo::text)
                 from public.documento_verificacion_personal d where d.id_verificacion_personal = v.id_verificacion_personal) as documentos
         from public.verificacion_personal v where v.id_personal = $1
        order by v.fecha_envio desc, v.id_verificacion_personal desc`, [row.id_personal]);
    const current = toVerification(row);
    return {
      verificationId: current.verificationId, state: current.state, observations: current.observations, submittedAt: current.submittedAt,
      decidedAt: current.decidedAt, latest: row.vigente,
      staff: {
        staffId: row.id_personal, firstNames: row.nombres, lastNames: row.apellidos, email: row.correo,
        verificationStatus: row.estado_verificacion, accountStatus: row.estado_cuenta,
      },
      company: { companyId: row.id_empresa, tradeName: row.nombre_comercial, state: row.estado_operativo },
      documents: current.documents,
      history: history.rows.map((h) => {
        const { documents: _documents, ...record } = toVerification(h);
        return record;
      }),
    };
  }
}
