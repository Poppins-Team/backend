import { NoAutenticado, ServicioExternoNoDisponible } from '../../../src/compartido/errores.js';
import type { AlmacenArchivos, Bucket } from '../../../src/dominio/comun/almacen-archivos.js';
import type { TokenVerificado, VerificadorToken } from '../../../src/dominio/identidad/puertos.js';
import type {
  EstadoEnvio,
  MensajeCorreo,
  MensajePush,
  ServicioCorreo,
  ServicioPush,
} from '../../../src/dominio/notificaciones/puertos.js';
import type { EventoTiempoReal, PublicadorTiempoReal } from '../../../src/dominio/seguimiento/puertos.js';

/** Verificador falso: cada token de prueba se registra con el resultado que debe dar. */
export class VerificadorTokenFalso implements VerificadorToken {
  private readonly tokens = new Map<string, TokenVerificado>();
  disponible = true;

  registrar(token: string, datos: TokenVerificado): void {
    this.tokens.set(token, datos);
  }

  async verificar(token: string): Promise<TokenVerificado> {
    if (!this.disponible) throw new ServicioExternoNoDisponible('No se pudieron obtener las llaves de verificación', 'jwks_no_disponible');
    const datos = this.tokens.get(token);
    if (!datos || datos.expira.getTime() <= Date.now()) throw new NoAutenticado('Token inválido o vencido', 'token_invalido');
    return datos;
  }
}

/** Almacén en memoria. Sus URL firmadas tienen la forma `memoria://<bucket>/<ruta>?expira=<ms>`. */
export class AlmacenMemoria implements AlmacenArchivos {
  readonly archivos = new Map<string, { contenido: Buffer; tipo: string }>();

  async subir(bucket: Bucket, ruta: string, contenido: Buffer, tipoContenido: string): Promise<void> {
    const clave = `${bucket}/${ruta}`;
    if (this.archivos.has(clave)) throw new Error('ya existe');
    this.archivos.set(clave, { contenido: Buffer.from(contenido), tipo: tipoContenido });
  }

  async eliminar(bucket: Bucket, rutas: readonly string[]): Promise<void> {
    for (const r of rutas) this.archivos.delete(`${bucket}/${r}`);
  }

  async urlFirmada(bucket: Bucket, ruta: string, segundos = 300): Promise<string> {
    if (!this.archivos.has(`${bucket}/${ruta}`)) throw new Error('no existe');
    return `memoria://${bucket}/${ruta}?expira=${Date.now() + segundos * 1000}`;
  }

  async existe(bucket: Bucket, ruta: string): Promise<boolean> {
    return this.archivos.has(`${bucket}/${ruta}`);
  }

  /** Lee una URL firmada del doble: null si venció o el archivo ya no existe. */
  leer(url: string): Buffer | null {
    const m = /^memoria:\/\/([^?]+)\?expira=(\d+)$/.exec(url);
    if (!m || Number(m[2]) < Date.now()) return null;
    return this.archivos.get(m[1] ?? '')?.contenido ?? null;
  }
}

/** Publicador en memoria: guarda lo publicado; `fallar` simula Realtime caído. */
export class PublicadorMemoria implements PublicadorTiempoReal {
  readonly publicados: { idReserva: string; evento: EventoTiempoReal }[] = [];
  fallar = false;

  async publicar(idReserva: string, evento: EventoTiempoReal): Promise<void> {
    if (this.fallar) throw new ServicioExternoNoDisponible('Realtime no está disponible', 'realtime_no_disponible');
    this.publicados.push({ idReserva, evento });
  }
}

export class PushMemoria implements ServicioPush {
  readonly enviados: MensajePush[] = [];
  respuesta: EstadoEnvio = 'enviado';

  async enviar(mensaje: MensajePush): Promise<EstadoEnvio> {
    this.enviados.push(mensaje);
    return this.respuesta;
  }
}

export class CorreoMemoria implements ServicioCorreo {
  readonly enviados: MensajeCorreo[] = [];

  async enviar(mensaje: MensajeCorreo): Promise<EstadoEnvio> {
    this.enviados.push(mensaje);
    return 'sin_canal';
  }
}
