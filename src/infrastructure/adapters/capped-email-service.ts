import type { DeliveryStatus, EmailMessage, EmailService } from '../../domain/notifications/ports.js';
import type { Clock } from '../../shared/clock.js';
import type { Logger } from '../../shared/log.js';

/**
 * Tope diario de correos (CO-7, `EMAIL_DAILY_CAP`): el plan gratuito de Brevo permite 300 por día y comparte ese cupo
 * con los correos de Supabase Auth, así que el backend corta antes. Al llegar al tope devuelve `sin_canal` y deja una
 * alerta en el log; no envía. El conteo es por día UTC, en memoria: cuenta solo los envíos de esta instancia desde que
 * arrancó (con varias instancias, el tope aplica a cada una).
 */
export class CappedEmailService implements EmailService {
  private day = '';
  private count = 0;
  private alerted = false;

  constructor(
    private readonly inner: EmailService,
    private readonly dailyCap: number,
    private readonly clock: Clock,
    private readonly logger: Logger,
  ) {}

  async send(message: EmailMessage): Promise<DeliveryStatus> {
    const today = this.clock.now().toISOString().slice(0, 10);
    if (today !== this.day) {
      this.day = today;
      this.count = 0;
      this.alerted = false;
    }
    if (this.count >= this.dailyCap) {
      if (!this.alerted) {
        this.alerted = true;
        this.logger.error({ alert: 'email_daily_cap', cap: this.dailyCap }, 'daily email cap reached: emails are not sent until tomorrow (UTC)');
      }
      return 'sin_canal';
    }
    // Se cuenta el intento aunque falle: protege el cupo del proveedor.
    this.count += 1;
    return this.inner.send(message);
  }
}
