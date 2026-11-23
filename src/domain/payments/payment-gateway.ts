import type { Centavos } from '../../shared/money.js';

/** Resultado de un intento según la pasarela. `pendiente`: el hogar aún no termina en la página alojada. */
export type ResultadoPasarela = 'aprobado' | 'rechazado' | 'pendiente';

export interface DatosSesionPago {
  /** Referencia única del intento (RN-09); es la clave de idempotencia ante la pasarela. */
  referencia: string;
  monto: Centavos;
  moneda: 'DOP';
  descripcion: string;
  /** Token de un método guardado (si se paga con uno). Nunca un número de tarjeta. */
  tokenMetodo?: string;
}

export interface SesionPago {
  referencia: string;
  /** Página alojada de la pasarela donde el hogar introduce o confirma el pago. */
  urlPagina: string;
  expira: Date;
}

/** Contenido de una notificación con la firma ya comprobada. */
export interface NotificacionVerificada {
  referencia: string;
  resultado: 'aprobado' | 'rechazado';
}

export interface EstadoTransaccion {
  referencia: string;
  resultado: ResultadoPasarela;
  monto: Centavos | null;
  fecha: Date | null;
}

export interface DatosReembolso {
  referencia: string;
  /** Identificador único del reembolso: repetir la misma petición no reembolsa dos veces. */
  referenciaReembolso: string;
  monto: Centavos;
}

/**
 * Puerto `PasarelaPago` (§5.4, D-13, RS-20). La app nunca confirma un pago: solo cuenta la notificación firmada
 * seguida de la consulta de servidor a servidor.
 * - `verificarNotificacion` lanza `NoAutenticado('firma_invalida')` si la firma no coincide o está vencida.
 * - Las demás operaciones lanzan `ServicioExternoNoDisponible` si la pasarela no responde.
 */
export interface PasarelaPago {
  crearSesion(datos: DatosSesionPago): Promise<SesionPago>;
  verificarNotificacion(cuerpoCrudo: string, cabeceraFirma: string | undefined): NotificacionVerificada;
  consultar(referencia: string): Promise<EstadoTransaccion>;
  reembolsar(datos: DatosReembolso): Promise<{ resultado: 'aprobado' | 'rechazado'; referenciaReembolso: string }>;
  /**
   * Datos de un token de su bóveda (CP3.2): los últimos dígitos que la pasarela asoció al tokenizar, o null si no
   * conoce el token. El backend no confía en los dígitos que manda el cliente sin contrastarlos.
   */
  consultarToken(token: string): Promise<{ ultimosDigitos: string } | null>;
}
