/**
 * Errores tipados de la aplicación (CP1.2). Cada uno sabe su código HTTP y un código estable para el cliente.
 * La capa HTTP los traduce a `{ error: { codigo, mensaje, referencia } }`. El texto de `mensaje` se muestra al
 * cliente: nunca debe llevar datos internos (SQL, rutas, trazas, secretos).
 */
export abstract class ErrorAplicacion extends Error {
  abstract readonly estadoHttp: number;
  readonly codigo: string;
  /** Datos adicionales seguros para el cliente (por ejemplo, los campos inválidos). */
  readonly detalles: unknown;

  protected constructor(codigo: string, mensaje: string, detalles?: unknown, opciones?: { cause?: unknown }) {
    super(mensaje, opciones);
    this.name = new.target.name;
    this.codigo = codigo;
    this.detalles = detalles;
  }
}

export class ErrorValidacion extends ErrorAplicacion {
  readonly estadoHttp = 400;
  constructor(mensaje = 'La petición no es válida', detalles?: unknown, codigo = 'validacion') {
    super(codigo, mensaje, detalles);
  }
}

export class NoAutenticado extends ErrorAplicacion {
  readonly estadoHttp = 401;
  constructor(mensaje = 'Se requiere autenticación', codigo = 'no_autenticado') {
    super(codigo, mensaje);
  }
}

export class Prohibido extends ErrorAplicacion {
  readonly estadoHttp = 403;
  constructor(mensaje = 'No tiene permiso para esta operación', codigo = 'prohibido') {
    super(codigo, mensaje);
  }
}

export class NoEncontrado extends ErrorAplicacion {
  readonly estadoHttp = 404;
  constructor(mensaje = 'Recurso no encontrado', codigo = 'no_encontrado') {
    super(codigo, mensaje);
  }
}

/** Conflicto de estado o de integridad. `codigo` permite códigos de negocio (por ejemplo `cupo_agotado`). */
export class Conflicto extends ErrorAplicacion {
  readonly estadoHttp = 409;
  constructor(mensaje = 'La operación entra en conflicto con el estado actual', codigo = 'conflicto', detalles?: unknown) {
    super(codigo, mensaje, detalles);
  }
}

export class CargaDemasiadoGrande extends ErrorAplicacion {
  readonly estadoHttp = 413;
  constructor(mensaje = 'El cuerpo de la petición supera el tamaño permitido', codigo = 'carga_demasiado_grande') {
    super(codigo, mensaje);
  }
}

export class LimiteExcedido extends ErrorAplicacion {
  readonly estadoHttp = 429;
  constructor(mensaje = 'Demasiadas peticiones; intente más tarde', codigo = 'limite_excedido') {
    super(codigo, mensaje);
  }
}

/** Un servicio externo no respondió: la operación falla cerrada (RS-22). */
export class ServicioExternoNoDisponible extends ErrorAplicacion {
  readonly estadoHttp = 503;
  constructor(mensaje = 'Un servicio necesario no está disponible; intente más tarde', codigo = 'servicio_no_disponible', causa?: unknown) {
    super(codigo, mensaje, undefined, { cause: causa });
  }
}

export class ErrorInterno extends ErrorAplicacion {
  readonly estadoHttp = 500;
  constructor(mensaje = 'Ocurrió un error interno', codigo = 'error_interno', causa?: unknown) {
    super(codigo, mensaje, undefined, { cause: causa });
  }
}

export function esErrorAplicacion(e: unknown): e is ErrorAplicacion {
  return e instanceof ErrorAplicacion;
}
