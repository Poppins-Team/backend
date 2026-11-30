import type { DeliveryStatus, EmailMessage, EmailService } from '../../domain/notifications/ports.js';
import type { Logger } from '../../shared/log.js';

export interface BrevoOptions {
  apiKey: string;
  senderEmail: string;
  senderName: string;
  /** Dirección que recibe las respuestas (soporte). Sin valor, el correo no lleva `replyTo`. */
  replyTo?: string;
  logger: Logger;
  /** Tiempo máximo por llamada (CO-7: 5 s). */
  timeoutMs?: number;
  /** Para pruebas. */
  fetchImpl?: typeof fetch;
  baseUrl?: string;
  /** Pausa antes del único reintento por fallo transitorio. */
  retryDelayMs?: number;
}

const DEFAULT_BASE = 'https://api.brevo.com';

/**
 * Correo transaccional con la API de Brevo (`POST /v3/smtp/email`, DC-12). Máximo 5 s por llamada y un reintento ante un
 * fallo transitorio (red, tiempo, 429 o 5xx). Nunca lanza: devuelve el estado del envío. No registra la llave de la
 * API ni el correo completo del destinatario (solo su dominio).
 */
export class BrevoEmailService implements EmailService {
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(private readonly options: BrevoOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 5000;
  }

  async send(message: EmailMessage): Promise<DeliveryStatus> {
    const domain = message.for.split('@')[1] ?? '';
    for (let attempt = 1; attempt <= 2; attempt++) {
      const outcome = await this.attempt(message);
      if (outcome === 'sent') return 'enviado';
      if (outcome === 'rejected') {
        this.options.logger.warn({ channel: 'email', recipientDomain: domain, subject: message.subject }, 'Brevo rejected the email');
        return 'error';
      }
      if (attempt === 1) await new Promise((resolve) => setTimeout(resolve, this.options.retryDelayMs ?? 500));
    }
    this.options.logger.warn({ channel: 'email', recipientDomain: domain, subject: message.subject }, 'Brevo email failed after a retry');
    return 'error';
  }

  /** `sent`; `rejected` (4xx: no se reintenta); `transient` (red, tiempo, 429 o 5xx). */
  private async attempt(message: EmailMessage): Promise<'sent' | 'rejected' | 'transient'> {
    try {
      const response = await this.fetchImpl(`${this.options.baseUrl ?? DEFAULT_BASE}/v3/smtp/email`, {
        method: 'POST',
        headers: { 'api-key': this.options.apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
        signal: AbortSignal.timeout(this.timeoutMs),
        body: JSON.stringify({
          sender: { name: this.options.senderName, email: this.options.senderEmail },
          ...(this.options.replyTo ? { replyTo: { email: this.options.replyTo } } : {}),
          to: [{ email: message.for, ...(message.forName ? { name: message.forName } : {}) }],
          subject: message.subject,
          textContent: message.text,
          ...(message.html ? { htmlContent: message.html } : {}),
        }),
      });
      if (response.ok) return 'sent';
      return response.status === 429 || response.status >= 500 ? 'transient' : 'rejected';
    } catch {
      return 'transient';
    }
  }
}
