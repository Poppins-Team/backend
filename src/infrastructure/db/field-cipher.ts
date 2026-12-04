import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * Cifrado de campos Restringidos y Críticos en reposo (D-11, RS-15): AES-256-GCM con IV aleatorio de 12 bytes.
 * Formato: `v1:<iv>:<tag>:<texto cifrado>`, cada parte en base64.
 *
 * `context` (por ejemplo `'metodo_pago.token_pasarela'`) se autentica como dato adicional: un valor cifrado para
 * una columna no se puede copiar a otra y descifrarse allí.
 */
export class CipherError extends Error {
  constructor() {
    // Mensaje fijo: nunca incluye el valor ni la llave.
    super('No se pudo descifrar el campo');
    this.name = 'ErrorCifrado';
  }
}

const VERSION = 'v1';
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

export class FieldCipher {
  private readonly key: Buffer;

  constructor(key: Buffer) {
    if (key.length !== 32) throw new RangeError('La llave de cifrado debe medir exactamente 32 bytes');
    this.key = Buffer.from(key);
  }

  encrypt(text: string, context = ''): string {
    const iv = randomBytes(IV_LENGTH);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv, { authTagLength: TAG_LENGTH });
    cipher.setAAD(Buffer.from(context, 'utf8'));
    const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return [VERSION, iv.toString('base64'), tag.toString('base64'), encrypted.toString('base64')].join(':');
  }

  decrypt(value: string, context = ''): string {
    const parts = value.split(':');
    if (parts.length !== 4 || parts[0] !== VERSION) throw new CipherError();
    const [, ivB64 = '', tagB64 = '', encryptedB64 = ''] = parts;
    const iv = Buffer.from(ivB64, 'base64');
    const tag = Buffer.from(tagB64, 'base64');
    if (iv.length !== IV_LENGTH || tag.length !== TAG_LENGTH) throw new CipherError();
    try {
      const decipher = createDecipheriv('aes-256-gcm', this.key, iv, { authTagLength: TAG_LENGTH });
      decipher.setAAD(Buffer.from(context, 'utf8'));
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(Buffer.from(encryptedB64, 'base64')), decipher.final()]).toString('utf8');
    } catch {
      // Llave incorrecta, texto manipulado o contexto distinto: GCM rechaza la etiqueta.
      throw new CipherError();
    }
  }

  /** true si el valor tiene el formato de un campo cifrado por esta clase. */
  static isEncrypted(value: string): boolean {
    return /^v1:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]*$/.test(value);
  }
}
