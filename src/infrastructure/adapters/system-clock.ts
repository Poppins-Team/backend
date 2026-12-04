import type { Clock } from '../../shared/clock.js';

export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}