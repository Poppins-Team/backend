import type { AccountStatus, CompanyStatus } from '../../../domain/identity/actor.js';
import type { Role } from '../../../domain/identity/roles.js';
import { toEnum } from '../../db/enums.js';

/**
 * Traducción entre los enums del Diagrama ER (español, en la base) y los estados del dominio. Un valor que no está
 * en la lista es un error interno (el esquema y el código no coinciden).
 */
export function accountStatusFrom(role: Exclude<Role, 'administrador'>, raw: unknown): AccountStatus {
  if (role === 'responsable') {
    const v = toEnum(raw, ['invitado', 'activo', 'suspendido'] as const, 'estado_cuenta_responsable');
    return v === 'invitado' ? 'invited' : v === 'activo' ? 'active' : 'suspended';
  }
  const v = toEnum(raw, ['activa', 'suspendida'] as const, role === 'hogar' ? 'estado_cuenta_usuario' : 'estado_cuenta_personal');
  return v === 'activa' ? 'active' : 'suspended';
}

export function accountStatusTo(role: Exclude<Role, 'administrador'>, status: 'active' | 'suspended'): string {
  if (role === 'responsable') return status === 'active' ? 'activo' : 'suspendido';
  return status === 'active' ? 'activa' : 'suspendida';
}

export function companyStatusFrom(raw: unknown): CompanyStatus {
  const v = toEnum(raw, ['pendiente', 'certificada', 'suspendida'] as const, 'estado_operativo_empresa');
  return v === 'pendiente' ? 'pending' : v === 'certificada' ? 'certified' : 'suspended';
}
