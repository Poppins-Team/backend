import { importPKCS8, SignJWT } from 'jose';
import type { DevicePushMessage, PushTransport, PushTransportResult } from '../../domain/notifications/ports.js';
import type { Logger } from '../../shared/log.js';

export interface FcmOptions {
  projectId: string;
  clientEmail: string;
  /** Llave privada PEM de la cuenta de servicio, con saltos de línea reales. */
  privateKey: string;
  logger: Logger;
  /** Tiempo máximo por llamada (CO-6: 5 s). */
  timeoutMs?: number;
  /** Para pruebas: servidor falso de OAuth y de FCM, y reloj. */
  fetchImpl?: typeof fetch;
  tokenUrl?: string;
  sendBaseUrl?: string;
  now?: () => number;
}

const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const DEFAULT_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const DEFAULT_SEND_BASE = 'https://fcm.googleapis.com';
/** Se renueva el token de acceso un minuto antes de que venza. */
const RENEW_MARGIN_MS = 60_000;

/**
 * Transporte de avisos con Firebase Cloud Messaging, API HTTP v1 (DC-13). La cuenta de servicio firma un JWT
 * (RS256) que se cambia por un token de acceso de una hora, guardado en memoria hasta que vence. Máximo 5 s por
 * llamada. Nunca lanza ni escribe en el log la llave, el token de acceso ni el token completo del dispositivo.
 */
export class FcmPushTransport implements PushTransport {
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly now: () => number;
  private cachedToken: { value: string; expiresAt: number } | null = null;
  private pendingToken: Promise<string> | null = null;

  constructor(private readonly options: FcmOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 5000;
    this.now = options.now ?? Date.now;
  }

  async send(token: string, message: DevicePushMessage): Promise<PushTransportResult> {
    const shown = `${token.slice(0, 8)}…`;
    try {
      const access = await this.accessToken();
      const response = await this.fetchImpl(`${this.options.sendBaseUrl ?? DEFAULT_SEND_BASE}/v1/projects/${encodeURIComponent(this.options.projectId)}/messages:send`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(this.timeoutMs),
        body: JSON.stringify({
          message: {
            token,
            notification: { title: message.title, body: message.body },
            ...(message.data ? { data: message.data } : {}),
            android: { priority: 'HIGH' },
          },
        }),
      });
      if (response.ok) return 'sent';
      const body = await response.json().catch(() => null) as FcmErrorBody | null;
      if (isInvalidToken(response.status, body)) return 'invalid_token';
      if (response.status === 401) this.cachedToken = null; // el token de acceso pudo revocarse: se pide otro la próxima vez
      this.options.logger.warn({ channel: 'push', status: response.status, fcmStatus: body?.error?.status, device: shown }, 'FCM rejected the message');
      return 'failed';
    } catch (err) {
      // Sin el mensaje de error del cuerpo: nunca la llave ni el token de acceso.
      this.options.logger.warn({ channel: 'push', errorName: err instanceof Error ? err.name : 'unknown', device: shown }, 'FCM send failed');
      return 'failed';
    }
  }

  private accessToken(): Promise<string> {
    if (this.cachedToken && this.cachedToken.expiresAt - RENEW_MARGIN_MS > this.now()) return Promise.resolve(this.cachedToken.value);
    // Una sola petición de token a la vez, aunque haya muchos envíos juntos.
    this.pendingToken ??= this.requestAccessToken().finally(() => { this.pendingToken = null; });
    return this.pendingToken;
  }

  private async requestAccessToken(): Promise<string> {
    const issuedAt = Math.floor(this.now() / 1000);
    const key = await importPKCS8(this.options.privateKey, 'RS256');
    const assertion = await new SignJWT({ scope: SCOPE })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
      .setIssuer(this.options.clientEmail)
      .setSubject(this.options.clientEmail)
      .setAudience(this.options.tokenUrl ?? DEFAULT_TOKEN_URL)
      .setIssuedAt(issuedAt)
      .setExpirationTime(issuedAt + 3600)
      .sign(key);
    const response = await this.fetchImpl(this.options.tokenUrl ?? DEFAULT_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      signal: AbortSignal.timeout(this.timeoutMs),
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    });
    if (!response.ok) throw new Error(`OAuth HTTP ${response.status}`);
    const body = await response.json() as { access_token?: string; expires_in?: number };
    if (!body.access_token) throw new Error('OAuth without access_token');
    this.cachedToken = { value: body.access_token, expiresAt: this.now() + (body.expires_in ?? 3600) * 1000 };
    return body.access_token;
  }
}

interface FcmErrorBody {
  error?: { status?: string; message?: string; details?: { errorCode?: string }[] };
}

/**
 * UNREGISTERED y un token mal formado (INVALID_ARGUMENT que habla del token) no se arreglan reintentando. Un 404 sin
 * el código UNREGISTERED puede ser un proyecto mal configurado: ahí no se borra ningún dispositivo.
 */
function isInvalidToken(status: number, body: FcmErrorBody | null): boolean {
  const code = body?.error?.details?.find((d) => d.errorCode)?.errorCode;
  if (code === 'UNREGISTERED') return true;
  return status === 400 && body?.error?.status === 'INVALID_ARGUMENT' && /registration token|not a valid FCM/i.test(body.error.message ?? '');
}
