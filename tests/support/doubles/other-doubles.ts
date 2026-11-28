import { Unauthenticated, ExternalServiceUnavailable } from '../../../src/shared/errors.js';
import type { FileStorage, Bucket } from '../../../src/domain/common/file-storage.js';
import type { VerifiedToken, TokenVerifier } from '../../../src/domain/identity/ports.js';
import type {
  DeliveryStatus,
  EmailMessage,
  PushMessage,
  EmailService,
  PushService,
} from '../../../src/domain/notifications/ports.js';
import type { RealtimeEvent, RealtimePublisher } from '../../../src/domain/tracking/ports.js';

/** Verificador falso: cada token de prueba se registra con el resultado que debe dar. */
export class FakeTokenVerifier implements TokenVerifier {
  private readonly tokens = new Map<string, VerifiedToken>();
  available = true;

  record(token: string, data: VerifiedToken): void {
    this.tokens.set(token, data);
  }

  async verify(token: string): Promise<VerifiedToken> {
    if (!this.available) throw new ExternalServiceUnavailable('No se pudieron obtener las llaves de verificación', 'jwks_unavailable');
    const data = this.tokens.get(token);
    if (!data || data.expiresAt.getTime() <= Date.now()) throw new Unauthenticated('Token inválido o vencido', 'invalid_token');
    return data;
  }
}

/** Almacén en memoria. Sus URL firmadas tienen la forma `memoria://<bucket>/<ruta>?expira=<ms>`. */
export class InMemoryStorage implements FileStorage {
  readonly files = new Map<string, { contenido: Buffer; tipo: string }>();

  async upload(bucket: Bucket, path: string, content: Buffer, contentType: string): Promise<void> {
    const key = `${bucket}/${path}`;
    if (this.files.has(key)) throw new Error('ya existe');
    this.files.set(key, { contenido: Buffer.from(content), tipo: contentType });
  }

  async delete(bucket: Bucket, routes: readonly string[]): Promise<void> {
    for (const r of routes) this.files.delete(`${bucket}/${r}`);
  }

  async signedUrl(bucket: Bucket, path: string, seconds = 300): Promise<string> {
    if (!this.files.has(`${bucket}/${path}`)) throw new Error('no existe');
    return `memoria://${bucket}/${path}?expira=${Date.now() + seconds * 1000}`;
  }

  async exists(bucket: Bucket, path: string): Promise<boolean> {
    return this.files.has(`${bucket}/${path}`);
  }

  /** Lee una URL firmada del doble: null si venció o el archivo ya no existe. */
  read(url: string): Buffer | null {
    const m = /^memoria:\/\/([^?]+)\?expira=(\d+)$/.exec(url);
    if (!m || Number(m[2]) < Date.now()) return null;
    return this.files.get(m[1] ?? '')?.contenido ?? null;
  }
}

/** Publicador en memoria: guarda lo publicado; `fallar` simula Realtime caído. */
export class InMemoryPublisher implements RealtimePublisher {
  readonly published: { idReserva: string; evento: RealtimeEvent }[] = [];
  fail = false;

  async publish(bookingId: string, event: RealtimeEvent): Promise<void> {
    if (this.fail) throw new ExternalServiceUnavailable('Realtime no está disponible', 'realtime_unavailable');
    this.published.push({ idReserva: bookingId, evento: event });
  }
}

export class InMemoryPush implements PushService {
  readonly sent: PushMessage[] = [];
  response: DeliveryStatus = 'enviado';

  async send(message: PushMessage): Promise<DeliveryStatus> {
    this.sent.push(message);
    return this.response;
  }
}

export class InMemoryEmail implements EmailService {
  readonly sent: EmailMessage[] = [];

  async send(message: EmailMessage): Promise<DeliveryStatus> {
    this.sent.push(message);
    return 'sin_canal';
  }
}
