import type { Pool } from 'pg';
import type {
  CompanyVerifications, VerificationDocument, VerificationRecord, VerificationState,
} from '../../../domain/administration/repositories/company-verifications.js';
import type { Transaccion } from '../../../domain/common/unit-of-work.js';
import type { Mandato } from '../../../shared/mandate.js';
import type { CifradorCampos } from '../../db/field-cipher.js';
import { RepositorioPg } from '../pg-repository.js';

/** Verificaciones de empresa y sus documentos (módulo administration, §5.3). */
export const MANDATO: Mandato = 'LE';

/** Contexto del cifrado de `archivo_url` (RS-15): un valor cifrado para otra columna no se descifra aquí. */
export const DOCUMENT_PATH_CONTEXT = 'documento_verificacion_empresa.archivo_url';

export class CompanyVerificationsPg extends RepositorioPg implements CompanyVerifications {
  constructor(pool: Pool, private readonly cipher: CifradorCampos) {
    super(pool);
  }

  async open(companyId: string, documents: readonly VerificationDocument[], tx: Transaccion): Promise<string> {
    const r = await this.consultar<{ id: string }>(tx,
      `insert into public.verificacion_empresa (id_empresa) values ($1) returning id_verificacion_empresa as id`, [companyId]);
    const verificationId = r.rows[0]!.id;
    for (const d of documents) {
      await this.consultar(tx,
        `insert into public.documento_verificacion_empresa (id_verificacion_empresa, tipo, archivo_url)
         values ($1, $2::public.tipo_documento_verificacion, $3)`,
        [verificationId, d.type, this.cipher.cifrar(d.storagePath, DOCUMENT_PATH_CONTEXT)]);
    }
    return verificationId;
  }

  async history(companyId: string, tx?: Transaccion): Promise<VerificationRecord[]> {
    // Solo el tipo de cada documento: la ruta (cifrada) nunca sale de aquí (RS-15).
    const r = await this.consultar<{
      id_verificacion_empresa: string; estado_verificacion: VerificationState; observaciones: string | null;
      fecha_envio: Date; fecha_decision: Date | null; tipos: string[];
    }>(tx,
      `select v.id_verificacion_empresa, v.estado_verificacion, v.observaciones, v.fecha_envio, v.fecha_decision,
              array(select d.tipo::text from public.documento_verificacion_empresa d
                     where d.id_verificacion_empresa = v.id_verificacion_empresa order by d.tipo::text) as tipos
         from public.verificacion_empresa v
        where v.id_empresa = $1
        order by v.fecha_envio desc, v.id_verificacion_empresa`, [companyId]);
    return r.rows.map((x) => ({
      verificationId: x.id_verificacion_empresa, state: x.estado_verificacion, observations: x.observaciones,
      submittedAt: x.fecha_envio, decidedAt: x.fecha_decision, documentTypes: x.tipos,
    }));
  }

  async decideLatest(companyId: string, decision: 'aprobada' | 'rechazada', adminId: string, observations: string | null, tx: Transaccion): Promise<boolean> {
    const r = await this.consultar(tx,
      `update public.verificacion_empresa v
          set estado_verificacion = $2::public.estado_verificacion, id_administrador = $3, fecha_decision = now(), observaciones = $4
        where v.id_verificacion_empresa = (
                select id_verificacion_empresa from public.verificacion_empresa
                 where id_empresa = $1 order by fecha_envio desc, id_verificacion_empresa desc limit 1)
          and v.estado_verificacion = 'pendiente'`, [companyId, decision, adminId, observations]);
    return (r.rowCount ?? 0) > 0;
  }

  async documentPath(documentId: string): Promise<string | null> {
    const r = (await this.consultar<{ archivo_url: string }>(undefined,
      'select archivo_url from public.documento_verificacion_empresa where id_documento_empresa = $1', [documentId])).rows[0];
    return r ? this.cipher.descifrar(r.archivo_url, DOCUMENT_PATH_CONTEXT) : null;
  }
}
