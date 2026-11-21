import { crearContenedor } from './composicion/contenedor.js';
import { crearApp } from './app.js';

const casos = crearContenedor().casos;
const app = crearApp(casos);

const puerto = Number(process.env.PUERTO ?? 3000);
app.listen(puerto, () => {
  console.log(`API Poppins escuchando en el puerto ${puerto}`);
});
