const nodeEnv = process.env.NODE_ENV;
if (nodeEnv === 'production') {
  console.log('limpiar-pruebas: prohibido en producción');
  process.exit(1);
} else {
  console.log('limpiar-pruebas: se implementa en CP1.5');
  process.exit(1);
}
