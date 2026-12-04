import { describe, expect, it } from 'vitest';
import {
  PayloadTooLarge,
  Conflict,
  InternalError,
  ValidationError,
  isAppError,
  RateLimitExceeded,
  Unauthenticated,
  NotFound,
  Forbidden,
  ExternalServiceUnavailable,
} from '../../../src/shared/errors.js';

describe('errores tipados', () => {
  it('PR-12-016 · cada error tipado lleva su código HTTP y un código estable [Q6]', () => {
    const cases: [Error & { httpStatus: number; code: string }, number, string][] = [
      [new ValidationError(), 400, 'validation_error'],
      [new Unauthenticated(), 401, 'unauthenticated'],
      [new Forbidden(), 403, 'forbidden'],
      [new NotFound(), 404, 'not_found'],
      [new Conflict(), 409, 'conflict'],
      [new PayloadTooLarge(), 413, 'payload_too_large'],
      [new RateLimitExceeded(), 429, 'rate_limit_exceeded'],
      [new ExternalServiceUnavailable(), 503, 'service_unavailable'],
      [new InternalError(), 500, 'internal_error'],
    ];
    for (const [error, status, code] of cases) {
      expect(error.httpStatus).toBe(status);
      expect(error.code).toBe(code);
      expect(isAppError(error)).toBe(true);
    }
    expect(new Conflict('Cupo agotado', 'slot_full').code).toBe('slot_full');
    expect(isAppError(new Error('x'))).toBe(false);
  });
});
