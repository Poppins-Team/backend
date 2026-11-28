import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { FieldCipher, CipherError } from '../../../src/infrastructure/db/field-cipher.js';

const key = randomBytes(32);

describe('cifrado de campos', () => {
  it('PR-13-009 · cifrar y descifrar devuelve el texto original con IV aleatorio y formato v1 [RS-15, S10]', () => {
    const c = new FieldCipher(key);
    const text = '001-1234567-8 · Ñandú';
    const a = c.encrypt(text, 'personal.documento_identidad');
    const b = c.encrypt(text, 'personal.documento_identidad');
    expect(a).not.toBe(b);
    expect(a).toMatch(/^v1:[^:]+:[^:]+:[^:]+$/);
    expect(a).not.toContain('1234567');
    expect(FieldCipher.isEncrypted(a)).toBe(true);
    expect(c.decrypt(a, 'personal.documento_identidad')).toBe(text);
    expect(c.decrypt(c.encrypt('', 'x'), 'x')).toBe('');
  });

  it('PR-13-010 · un texto manipulado, mal formado o de otra columna es rechazado [RS-15]', () => {
    const c = new FieldCipher(key);
    const value = c.encrypt('4242', 'metodo_pago.ultimos_digitos');
    const parts = value.split(':');
    const encrypted = Buffer.from(parts[3] ?? '', 'base64');
    encrypted[0] = (encrypted[0] ?? 0) ^ 0xff;
    const tampered = [parts[0], parts[1], parts[2], encrypted.toString('base64')].join(':');
    expect(() => c.decrypt(tampered, 'metodo_pago.ultimos_digitos')).toThrow(CipherError);
    expect(() => c.decrypt(value, 'personal.documento_identidad')).toThrow(CipherError);
    expect(() => c.decrypt('4242', 'metodo_pago.ultimos_digitos')).toThrow(CipherError);
    expect(() => c.decrypt('v2:a:b:c', 'metodo_pago.ultimos_digitos')).toThrow(CipherError);
  });

  it('PR-13-011 · una llave incorrecta no descifra y una llave que no mide 32 bytes no se acepta [RS-15]', () => {
    const value = new FieldCipher(key).encrypt('secreto');
    let error: unknown;
    try {
      new FieldCipher(randomBytes(32)).decrypt(value);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(CipherError);
    expect((error as Error).message).toBe('No se pudo descifrar el campo');
    expect(() => new FieldCipher(randomBytes(24))).toThrow(RangeError);
  });
});
