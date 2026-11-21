import type { Router } from 'express';
import type { CasosDeUso } from '../../../../aplicacion/casos-de-uso.js';
import { crearControladorSalud } from '../../controladores/salud/controlador-salud.js';

export function crearRutasSalud(casos: CasosDeUso) {
  return (router: Router) => {
    router.get('/salud', crearControladorSalud(casos.salud.consultar));
  };
}