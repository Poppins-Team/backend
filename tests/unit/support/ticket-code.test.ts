import { describe, expect, it } from 'vitest';
import { ticketCode } from '../../../src/infrastructure/repositories/support/tickets.pg.js';

describe('ticketCode', () => {
  it('PR-35-006 · ticketCode genera TK- + 6 caracteres Crockford [?7.2]', () => {
    for (let i = 0; i < 50; i++) {
      expect(ticketCode()).toMatch(/^TK-[0-9A-HJKMNP-TV-Z]{6}$/);
    }
  });
});