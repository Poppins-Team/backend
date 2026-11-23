import type { CasosDeUso } from '../../../../application/use-cases.js';
import {
  addressesController, paymentMethodsController, phonesController, preferencesController, tokenizeController,
} from '../../controllers/household/household-controller.js';
import { route, type RouteDefinition } from '../route.js';

/** Datos del hogar (CP3.2). Los métodos de pago son sensibles: consultan la sesión real (RS-04). */
export function householdDataRoutes(casos: CasosDeUso): RouteDefinition[] {
  const addresses = addressesController(casos.identity.householdData);
  const phones = phonesController(casos.identity.householdData);
  const methods = paymentMethodsController(casos.payments.methods);
  const preferences = preferencesController(casos.notifications.preferences);
  const household = ['hogar'] as const;
  return [
    route({ method: 'get', path: '/hogar/direcciones', roles: household, handler: addresses.list }),
    route({ method: 'post', path: '/hogar/direcciones', roles: household, handler: addresses.create }),
    route({ method: 'get', path: '/hogar/direcciones/:id', roles: household, handler: addresses.get }),
    route({ method: 'patch', path: '/hogar/direcciones/:id', roles: household, handler: addresses.update }),
    route({ method: 'delete', path: '/hogar/direcciones/:id', roles: household, handler: addresses.remove }),
    route({ method: 'get', path: '/hogar/telefonos', roles: household, handler: phones.list }),
    route({ method: 'post', path: '/hogar/telefonos', roles: household, handler: phones.create }),
    route({ method: 'get', path: '/hogar/telefonos/:id', roles: household, handler: phones.get }),
    route({ method: 'patch', path: '/hogar/telefonos/:id', roles: household, handler: phones.update }),
    route({ method: 'delete', path: '/hogar/telefonos/:id', roles: household, handler: phones.remove }),
    route({ method: 'get', path: '/hogar/metodos-pago', roles: household, sensitive: true, handler: methods.list }),
    route({ method: 'post', path: '/hogar/metodos-pago', roles: household, sensitive: true, handler: methods.create }),
    route({ method: 'get', path: '/hogar/metodos-pago/:id', roles: household, sensitive: true, handler: methods.get }),
    route({ method: 'patch', path: '/hogar/metodos-pago/:id', roles: household, sensitive: true, handler: methods.update }),
    route({ method: 'delete', path: '/hogar/metodos-pago/:id', roles: household, sensitive: true, handler: methods.remove }),
    route({ method: 'get', path: '/hogar/preferencias-notificacion', roles: household, handler: preferences.list }),
    route({ method: 'put', path: '/hogar/preferencias-notificacion', roles: household, handler: preferences.update }),
    route({ method: 'get', path: '/pasarela-simulada/tokenizar', roles: ['anonymous'], handler: tokenizeController(casos.payments.simulator) }),
  ];
}
