import { describe, expect, it } from 'vitest';
import { Conflict, InternalError, ValidationError, ExternalServiceUnavailable } from '../../../src/shared/errors.js';
import { translatePgError } from '../../../src/infrastructure/db/pg-errors.js';

/** Error con la forma de los de `pg` (code, constraint, detail, message). */
function errorPg(fields: { code: string; constraint?: string; detail?: string; message?: string }): Error {
  return Object.assign(new Error(fields.message ?? 'error de PostgreSQL con datos internos: CANARIO'), fields);
}

describe('traducción de errores de PostgreSQL', () => {
  it('PR-13-001 · los mensajes de los triggers se traducen a Conflicto con código de negocio [RN-02, RN-04, RN-05, RS-13]', () => {
    // Textos copiados de db/reference/poppins_schema.sql (raise exception … using errcode = 'check_violation').
    const cases: [string, string][] = [
      ['El cupo 7a1b no pertenece a la empresa de la reserva', 'slot_of_other_company'],
      ['El personal 7a1b no pertenece a la empresa de la reserva', 'staff_of_other_company'],
      ['Solo el personal verificado puede asignarse (RN-04)', 'staff_not_verified'],
      ['El responsable 7a1b no pertenece a la empresa de la reserva', 'manager_of_other_company'],
      ['La reserva solo se confirma con un pago aprobado (RN-05)', 'payment_not_approved'],
      ['Solo se puede reseñar una reserva completada (RN-02)', 'booking_not_completed'],
    ];
    for (const [message, code] of cases) {
      const e = translatePgError(errorPg({ code: '23514', message: message }));
      expect(e).toBeInstanceOf(Conflict);
      expect(e.code).toBe(code);
      expect(e.message).not.toContain('7a1b');
    }
  });

  it('PR-13-002 · 23505, 23503, 23514, 23502 y 22P02 se traducen sin exponer el texto de PostgreSQL [RS-22, RS-08]', () => {
    const dup = translatePgError(errorPg({ code: '23505', constraint: 'usuario_correo_key' }));
    expect(dup).toBeInstanceOf(Conflict);
    expect(dup.code).toBe('duplicate');

    const inUse = translatePgError(errorPg({ code: '23503', detail: 'Key (id)=(x) is still referenced from table "reserva".' }));
    expect(inUse).toBeInstanceOf(Conflict);
    expect(inUse.code).toBe('in_use');

    const nonexistent = translatePgError(errorPg({ code: '23503', detail: 'Key (id_cupo)=(x) is not present in table "cupo".' }));
    expect(nonexistent).toBeInstanceOf(ValidationError);
    expect(nonexistent.code).toBe('nonexistent_reference');

    const check = translatePgError(errorPg({ code: '23514', constraint: 'categoria_servicio_precio_referencial_check' }));
    expect(check).toBeInstanceOf(ValidationError);

    expect(translatePgError(errorPg({ code: '23502' })).code).toBe('required_field');
    expect(translatePgError(errorPg({ code: '22P02' })).code).toBe('invalid_format');

    for (const e of [dup, inUse, nonexistent, check]) {
      expect(e.message).not.toMatch(/CANARIO|Key \(|table|constraint/);
    }
  });

  it('PR-13-003 · una restricción con nombre puede tener su propio error de negocio [RN-10]', () => {
    const e = translatePgError(errorPg({ code: '23514', constraint: 'cupo_ocupados_check' }), {
      perConstraint: { cupo_ocupados_check: () => new Conflict('El cupo está lleno', 'slot_full') },
    });
    expect(e.code).toBe('slot_full');
  });

  it('PR-13-004 · sin conexión, certificado inválido o tiempo agotado → 503; lo desconocido → 500 genérico [RS-22, RS-14]', () => {
    for (const code of ['ECONNREFUSED', '08006', 'SELF_SIGNED_CERT_IN_CHAIN', '53300']) {
      const e = translatePgError(errorPg({ code }));
      expect(e).toBeInstanceOf(ExternalServiceUnavailable);
      expect(e.httpStatus).toBe(503);
    }
    expect(translatePgError(errorPg({ code: '57014' })).code).toBe('db_timeout');
    const odd = translatePgError(errorPg({ code: 'XX000' }));
    expect(odd).toBeInstanceOf(InternalError);
    expect(odd.message).toBe('Ocurrió un error interno');
  });
});
