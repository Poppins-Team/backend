import type { Settings, SettingsProvider } from '../../src/domain/administration/repositories/settings.js';

/** Parámetros generales fijos para las pruebas: los valores de la orden (ITBIS 18, comisión 15, penalidades 15 y 30). */
export const TEST_SETTINGS: Settings = {
  defaultCommission: 15, itbisRate: 18, confirmedCancellationPenalty: 15, enRouteCancellationPenalty: 30,
  punctualityToleranceMinutes: 15, slaHours: {},
};

export const fixedSettings = (over: Partial<Settings> = {}): SettingsProvider => ({ current: async () => ({ ...TEST_SETTINGS, ...over }) });
