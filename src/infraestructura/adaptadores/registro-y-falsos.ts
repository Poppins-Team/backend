import type { Logger } from '../../compartido/log.js';
import type {
  EstadoEnvio,
  MensajeCorreo,
  MensajePush,
  ServicioCorreo,
  ServicioPush,
} from '../../dominio/notificaciones/puertos.js';
import type { Coordenada, ServicioMapas } from '../../dominio/seguimiento/puertos.js';

/**
 * Adaptadores de registro (D-14): no envían nada; dejan constancia en el log (sin el cuerpo del mensaje) y
 * devuelven `sin_canal`. Nunca lanzan. Brevo y FCM quedan fuera de esta orden.
 */
export class PushRegistro implements ServicioPush {
  constructor(private readonly logger: Logger) {}

  async enviar(mensaje: MensajePush): Promise<EstadoEnvio> {
    try {
      this.logger.info({ canal: 'push', destinatario: mensaje.destinatario, titulo: mensaje.titulo }, 'push sin canal (registro)');
    } catch {
      // El registro nunca debe interrumpir la operación de negocio.
    }
    return 'sin_canal';
  }
}

export class CorreoRegistro implements ServicioCorreo {
  constructor(private readonly logger: Logger) {}

  async enviar(mensaje: MensajeCorreo): Promise<EstadoEnvio> {
    try {
      // Solo el dominio del destinatario: el correo completo es un dato personal.
      const dominio = mensaje.para.split('@')[1] ?? '';
      this.logger.info({ canal: 'correo', dominioDestinatario: dominio, asunto: mensaje.asunto }, 'correo sin canal (registro)');
    } catch {
      // Ídem.
    }
    return 'sin_canal';
  }
}

/** Mapas falso (D-15): ETA por distancia en línea recta a una velocidad media urbana de 25 km/h. */
export class MapasFalso implements ServicioMapas {
  constructor(private readonly kmPorHora = 25) {}

  async estimarMinutos(origen: Coordenada, destino: Coordenada): Promise<number> {
    const radianes = (g: number) => (g * Math.PI) / 180;
    const dLat = radianes(destino.lat - origen.lat);
    const dLng = radianes(destino.lng - origen.lng);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(radianes(origen.lat)) * Math.cos(radianes(destino.lat)) * Math.sin(dLng / 2) ** 2;
    const km = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return Math.max(1, Math.ceil((km / this.kmPorHora) * 60));
  }
}
