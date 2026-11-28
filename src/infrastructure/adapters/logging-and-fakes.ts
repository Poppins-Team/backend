import type { Logger } from '../../shared/log.js';
import type {
  DeliveryStatus,
  EmailMessage,
  PushMessage,
  EmailService,
  PushService,
} from '../../domain/notifications/ports.js';
import type { Coordinate, MapsService } from '../../domain/tracking/ports.js';

/**
 * Adaptadores de registro (D-14): no envían nada; dejan constancia en el log (sin el cuerpo del mensaje) y
 * devuelven `sin_canal`. Nunca lanzan. Brevo y FCM quedan fuera de esta orden.
 */
export class LoggingPush implements PushService {
  constructor(private readonly logger: Logger) {}

  async send(message: PushMessage): Promise<DeliveryStatus> {
    try {
      this.logger.info({ channel: 'push', recipient: message.recipient, title: message.title }, 'push without a channel (logged)');
    } catch {
      // El registro nunca debe interrumpir la operación de negocio.
    }
    return 'sin_canal';
  }
}

export class LoggingEmail implements EmailService {
  constructor(private readonly logger: Logger) {}

  async send(message: EmailMessage): Promise<DeliveryStatus> {
    try {
      // Solo el dominio del destinatario: el correo completo es un dato personal.
      const domain = message.for.split('@')[1] ?? '';
      this.logger.info({ channel: 'email', recipientDomain: domain, subject: message.subject }, 'email without a channel (logged)');
    } catch {
      // Ídem.
    }
    return 'sin_canal';
  }
}

/** Mapas falso (D-15): ETA por distancia en línea recta a una velocidad media urbana de 25 km/h. */
export class FakeMaps implements MapsService {
  constructor(private readonly kmPerHour = 25) {}

  async estimateMinutes(origin: Coordinate, destination: Coordinate): Promise<number> {
    const radians = (g: number) => (g * Math.PI) / 180;
    const dLat = radians(destination.lat - origin.lat);
    const dLng = radians(destination.lng - origin.lng);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(radians(origin.lat)) * Math.cos(radians(destination.lat)) * Math.sin(dLng / 2) ** 2;
    const km = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return Math.max(1, Math.ceil((km / this.kmPerHour) * 60));
  }
}
