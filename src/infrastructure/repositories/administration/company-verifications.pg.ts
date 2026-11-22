import type { Pool } from 'pg';
import type { CompanyVerifications, VerificationDocument } from '../../../domain/administration/repositories/company-verifications.js';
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
}
