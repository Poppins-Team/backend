import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { CifradorCampos, ErrorCifrado } from '../../../src/infraestructura/bd/cifrador-campos.js';

const llave = randomBytes(32);

describe('cifrado de campos', () => {
  it('PR-13-009 · cifrar y descifrar devuelve el texto original con IV aleatorio y formato v1 [RS-15, S10]', () => {
    const c = new CifradorCampos(llave);
    const texto = '001-1234567-8 · Ñandú';
    const a = c.cifrar(texto, 'personal.documento_identidad');
    const b = c.cifrar(texto, 'personal.documento_identidad');
    expect(a).not.toBe(b);
    expect(a).toMatch(/^v1:[^:]+:[^:]+:[^:]+$/);
    expect(a).not.toContain('1234567');
    expect(CifradorCampos.estaCifrado(a)).toBe(true);
    expect(c.descifrar(a, 'personal.documento_identidad')).toBe(texto);
    expect(c.descifrar(c.cifrar('', 'x'), 'x')).toBe('');
  });

  it('PR-13-010 · un texto manipulado, mal formado o de otra columna es rechazado [RS-15]', () => {
    const c = new CifradorCampos(llave);
    const valor = c.cifrar('4242', 'metodo_pago.ultimos_digitos');
    const partes = valor.split(':');
    const cifrado = Buffer.from(partes[3] ?? '', 'base64');
    cifrado[0] = (cifrado[0] ?? 0) ^ 0xff;
    const manipulado = [partes[0], partes[1], partes[2], cifrado.toString('base64')].join(':');
    expect(() => c.descifrar(manipulado, 'metodo_pago.ultimos_digitos')).toThrow(ErrorCifrado);
    expect(() => c.descifrar(valor, 'personal.documento_identidad')).toThrow(ErrorCifrado);
    expect(() => c.descifrar('4242', 'metodo_pago.ultimos_digitos')).toThrow(ErrorCifrado);
    expect(() => c.descifrar('v2:a:b:c', 'metodo_pago.ultimos_digitos')).toThrow(ErrorCifrado);
  });

  it('PR-13-011 · una llave incorrecta no descifra y una llave que no mide 32 bytes no se acepta [RS-15]', () => {
    const valor = new CifradorCampos(llave).cifrar('secreto');
    let error: unknown;
    try {
      new CifradorCampos(randomBytes(32)).descifrar(valor);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ErrorCifrado);
    expect((error as Error).message).toBe('No se pudo descifrar el campo');
    expect(() => new CifradorCampos(randomBytes(24))).toThrow(RangeError);
  });
});
