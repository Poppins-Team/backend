import { describe, expect, it } from 'vitest';
import { Conflicto, ErrorInterno, ErrorValidacion, ServicioExternoNoDisponible } from '../../../src/compartido/errores.js';
import { traducirErrorPg } from '../../../src/infraestructura/bd/errores-pg.js';

/** Error con la forma de los de `pg` (code, constraint, detail, message). */
function errorPg(campos: { code: string; constraint?: string; detail?: string; message?: string }): Error {
  return Object.assign(new Error(campos.message ?? 'error de PostgreSQL con datos internos: CANARIO'), campos);
}

describe('traducción de errores de PostgreSQL', () => {
  it('PR-13-001 · los mensajes de los triggers se traducen a Conflicto con código de negocio [RN-02, RN-04, RN-05, RS-13]', () => {
    // Textos copiados de db/referencia/poppins_schema.sql (raise exception … using errcode = 'check_violation').
    const casos: [string, string][] = [
      ['El cupo 7a1b no pertenece a la empresa de la reserva', 'cupo_de_otra_empresa'],
      ['El personal 7a1b no pertenece a la empresa de la reserva', 'personal_de_otra_empresa'],
      ['Solo el personal verificado puede asignarse (RN-04)', 'personal_no_verificado'],
      ['El responsable 7a1b no pertenece a la empresa de la reserva', 'responsable_de_otra_empresa'],
      ['La reserva solo se confirma con un pago aprobado (RN-05)', 'pago_no_aprobado'],
      ['Solo se puede reseñar una reserva completada (RN-02)', 'reserva_no_completada'],
    ];
    for (const [mensaje, codigo] of casos) {
      const e = traducirErrorPg(errorPg({ code: '23514', message: mensaje }));
      expect(e).toBeInstanceOf(Conflicto);
      expect(e.codigo).toBe(codigo);
      expect(e.message).not.toContain('7a1b');
    }
  });

  it('PR-13-002 · 23505, 23503, 23514, 23502 y 22P02 se traducen sin exponer el texto de PostgreSQL [RS-22, RS-08]', () => {
    const dup = traducirErrorPg(errorPg({ code: '23505', constraint: 'usuario_correo_key' }));
    expect(dup).toBeInstanceOf(Conflicto);
    expect(dup.codigo).toBe('duplicado');

    const enUso = traducirErrorPg(errorPg({ code: '23503', detail: 'Key (id)=(x) is still referenced from table "reserva".' }));
    expect(enUso).toBeInstanceOf(Conflicto);
    expect(enUso.codigo).toBe('en_uso');

    const inexistente = traducirErrorPg(errorPg({ code: '23503', detail: 'Key (id_cupo)=(x) is not present in table "cupo".' }));
    expect(inexistente).toBeInstanceOf(ErrorValidacion);
    expect(inexistente.codigo).toBe('referencia_inexistente');

    const check = traducirErrorPg(errorPg({ code: '23514', constraint: 'categoria_servicio_precio_referencial_check' }));
    expect(check).toBeInstanceOf(ErrorValidacion);

    expect(traducirErrorPg(errorPg({ code: '23502' })).codigo).toBe('dato_obligatorio');
    expect(traducirErrorPg(errorPg({ code: '22P02' })).codigo).toBe('formato_invalido');

    for (const e of [dup, enUso, inexistente, check]) {
      expect(e.message).not.toMatch(/CANARIO|Key \(|table|constraint/);
    }
  });

  it('PR-13-003 · una restricción con nombre puede tener su propio error de negocio [RN-10]', () => {
    const e = traducirErrorPg(errorPg({ code: '23514', constraint: 'cupo_ocupados_check' }), {
      porRestriccion: { cupo_ocupados_check: () => new Conflicto('El cupo está lleno', 'cupo_agotado') },
    });
    expect(e.codigo).toBe('cupo_agotado');
  });

  it('PR-13-004 · sin conexión, certificado inválido o tiempo agotado → 503; lo desconocido → 500 genérico [RS-22, RS-14]', () => {
    for (const code of ['ECONNREFUSED', '08006', 'SELF_SIGNED_CERT_IN_CHAIN', '53300']) {
      const e = traducirErrorPg(errorPg({ code }));
      expect(e).toBeInstanceOf(ServicioExternoNoDisponible);
      expect(e.estadoHttp).toBe(503);
    }
    expect(traducirErrorPg(errorPg({ code: '57014' })).codigo).toBe('bd_tiempo_agotado');
    const raro = traducirErrorPg(errorPg({ code: 'XX000' }));
    expect(raro).toBeInstanceOf(ErrorInterno);
    expect(raro.message).toBe('Ocurrió un error interno');
  });
});
