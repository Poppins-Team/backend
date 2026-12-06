import type { Pool } from 'pg';
import type { VerificationRecord, VerificationState } from '../../../domain/administration/repositories/company-verifications.js';
import type { StaffVerificationDocument, StaffVerifications } from '../../../domain/administration/repositories/staff-verifications.js';
import type { Transaction } from '../../../domain/common/unit-of-work.js';
import type { Mandate } from '../../../shared/mandate.js';
import type { FieldCipher } from '../../db/field-cipher.js';
import { PgRepository } from '../pg-repository.js';

/** Verificaciones del personal y sus documentos (módulo administration, §5.3). */
export const MANDATE: Mandate = 'LE';

/** Contexto del cifrado de `archivo_url` del personal (RS-15): distinto del de la empresa. */
export const STAFF_DOCUMENT_PATH_CONTEXT = 'documento_verificacion_personal.archivo_url';

export class StaffVerificationsPg extends PgRepository implements StaffVerifications {
  constructor(pool: Pool, private readonly cipher: FieldCipher) {
    super(pool);
  }

  async open(staffId: string, documents: readonly StaffVerificationDocument[], tx: Transaction): Promise<string> {
    const r = await this.query<{ id: string }>(tx,
      'insert into public.verificacion_personal (id_personal) values ($1) returning id_verificacion_personal as id', [staffId]);
    const verificationId = r.rows[0]!.id;
    for (const d of documents) {
      await this.query(tx,
        `insert into public.documento_verificacion_personal (id_verificacion_personal, tipo, archivo_url)
         values ($1, $2::public.tipo_documento_verificacion, $3)`,
        [verificationId, d.type, this.cipher.encrypt(d.storagePath, STAFF_DOCUMENT_PATH_CONTEXT)]);
    }
    return verificationId;
  }

  async replacePendingDocuments(staffId: string, documents: readonly StaffVerificationDocument[], tx: Transaction): Promise<string[] | null> {
    const pending = (await this.query<{ id: string }>(tx,
      `select id_verificacion_personal as id from public.verificacion_personal
        where id_personal = $1 and estado_verificacion = 'pendiente' for update`, [staffId])).rows[0];
    if (!pending) return null;
    const old = await this.query<{ archivo_url: string }>(tx,
      'delete from public.documento_verificacion_personal where id_verificacion_personal = $1 returning archivo_url', [pending.id]);
    for (const d of documents) {
      await this.query(tx,
        `insert into public.documento_verificacion_personal (id_verificacion_personal, tipo, archivo_url)
         values ($1, $2::public.tipo_documento_verificacion, $3)`,
        [pending.id, d.type, this.cipher.encrypt(d.storagePath, STAFF_DOCUMENT_PATH_CONTEXT)]);
    }
    // Un envío nuevo reinicia la fecha: la lista de pendientes la ordena por ella.
    await this.query(tx, 'update public.verificacion_personal set fecha_envio = now() where id_verificacion_personal = $1', [pending.id]);
    return old.rows.map((r) => this.cipher.decrypt(r.archivo_url, STAFF_DOCUMENT_PATH_CONTEXT));
  }

  async history(staffId: string, tx?: Transaction): Promise<VerificationRecord[]> {
    // Solo el tipo de cada documento: la ruta (cifrada) nunca sale de aquí (RS-15).
    const r = await this.query<{
      id_verificacion_personal: string; estado_verificacion: VerificationState; observaciones: string | null;
      fecha_envio: Date; fecha_decision: Date | null; tipos: string[];
    }>(tx,
      `select v.id_verificacion_personal, v.estado_verificacion, v.observaciones, v.fecha_envio, v.fecha_decision,
              array(select d.tipo::text from public.documento_verificacion_personal d
                     where d.id_verificacion_personal = v.id_verificacion_personal order by d.tipo::text) as tipos
         from public.verificacion_personal v
        where v.id_personal = $1
        order by v.fecha_envio desc, v.id_verificacion_personal`, [staffId]);
    return r.rows.map((x) => ({
      verificationId: x.id_verificacion_personal, state: x.estado_verificacion, observations: x.observaciones,
      submittedAt: x.fecha_envio, decidedAt: x.fecha_decision, documentTypes: x.tipos,
    }));
  }

  async lockForDecision(verificationId: string, tx: Transaction): Promise<{ staffId: string; state: VerificationState; latest: boolean } | null> {
    const r = (await this.query<{ id_personal: string; estado_verificacion: VerificationState; vigente: boolean }>(tx,
      `select v.id_personal, v.estado_verificacion,
              v.id_verificacion_personal = (select x.id_verificacion_personal from public.verificacion_personal x
                                             where x.id_personal = v.id_personal
                                             order by x.fecha_envio desc, x.id_verificacion_personal desc limit 1) as vigente
         from public.verificacion_personal v where v.id_verificacion_personal = $1 for update`, [verificationId])).rows[0];
    return r ? { staffId: r.id_personal, state: r.estado_verificacion, latest: r.vigente } : null;
  }

  async decide(verificationId: string, decision: 'aprobada' | 'rechazada', adminId: string, observations: string | null, tx: Transaction): Promise<boolean> {
    const r = await this.query(tx,
      `update public.verificacion_personal
          set estado_verificacion = $2::public.estado_verificacion, id_administrador = $3, fecha_decision = now(), observaciones = $4
        where id_verificacion_personal = $1 and estado_verificacion = 'pendiente'`, [verificationId, decision, adminId, observations]);
    return (r.rowCount ?? 0) > 0;
  }

  async documentPath(documentId: string): Promise<string | null> {
    const r = (await this.query<{ archivo_url: string }>(undefined,
      'select archivo_url from public.documento_verificacion_personal where id_documento_personal = $1', [documentId])).rows[0];
    return r ? this.cipher.decrypt(r.archivo_url, STAFF_DOCUMENT_PATH_CONTEXT) : null;
  }
}
