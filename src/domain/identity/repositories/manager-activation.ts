/**
 * Activación perezosa del responsable invitado (D-30): en su primer acceso con la empresa ya certificada, su
 * cuenta pasa de `invitado` a `activo`. Mandato **LE** sobre `responsable_empresa` (módulo identity).
 */
export interface ManagerActivation {
  /** `true` si lo activó; `false` si ya no estaba invitado o la empresa no está certificada (no cambia nada). */
  activateInvited(managerId: string): Promise<boolean>;
}
