import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * Cifrado de campos Restringidos y Críticos en reposo (D-11, RS-15): AES-256-GCM con IV aleatorio de 12 bytes.
 * Formato: `v1:<iv>:<tag>:<texto cifrado>`, cada parte en base64.
 *
 * `contexto` (por ejemplo `'metodo_pago.token_pasarela'`) se autentica como dato adicional: un valor cifrado para
 * una columna no se puede copiar a otra y descifrarse allí.
 */
export class ErrorCifrado extends Error {
  constructor() {
    // Mensaje fijo: nunca incluye el valor ni la llave.
    super('No se pudo descifrar el campo');
    this.name = 'ErrorCifrado';
  }
}

const VERSION = 'v1';
const LONGITUD_IV = 12;
const LONGITUD_TAG = 16;

export class CifradorCampos {
  private readonly llave: Buffer;

  constructor(llave: Buffer) {
    if (llave.length !== 32) throw new RangeError('La llave de cifrado debe medir exactamente 32 bytes');
    this.llave = Buffer.from(llave);
  }

  cifrar(texto: string, contexto = ''): string {
    const iv = randomBytes(LONGITUD_IV);
    const cifrador = createCipheriv('aes-256-gcm', this.llave, iv, { authTagLength: LONGITUD_TAG });
    cifrador.setAAD(Buffer.from(contexto, 'utf8'));
    const cifrado = Buffer.concat([cifrador.update(texto, 'utf8'), cifrador.final()]);
    const tag = cifrador.getAuthTag();
    return [VERSION, iv.toString('base64'), tag.toString('base64'), cifrado.toString('base64')].join(':');
  }

  descifrar(valor: string, contexto = ''): string {
    const partes = valor.split(':');
    if (partes.length !== 4 || partes[0] !== VERSION) throw new ErrorCifrado();
    const [, ivB64 = '', tagB64 = '', cifradoB64 = ''] = partes;
    const iv = Buffer.from(ivB64, 'base64');
    const tag = Buffer.from(tagB64, 'base64');
    if (iv.length !== LONGITUD_IV || tag.length !== LONGITUD_TAG) throw new ErrorCifrado();
    try {
      const descifrador = createDecipheriv('aes-256-gcm', this.llave, iv, { authTagLength: LONGITUD_TAG });
      descifrador.setAAD(Buffer.from(contexto, 'utf8'));
      descifrador.setAuthTag(tag);
      return Buffer.concat([descifrador.update(Buffer.from(cifradoB64, 'base64')), descifrador.final()]).toString('utf8');
    } catch {
      // Llave incorrecta, texto manipulado o contexto distinto: GCM rechaza la etiqueta.
      throw new ErrorCifrado();
    }
  }

  /** true si el valor tiene el formato de un campo cifrado por esta clase. */
  static estaCifrado(valor: string): boolean {
    return /^v1:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]*$/.test(valor);
  }
}
