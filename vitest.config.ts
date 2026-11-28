import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // La carga (tests/load, P1 y P2) dura más de un minuto contra el proyecto real: solo con POPPINS_LOAD=1, que
    // ponen `verificar --carga` y `registrar-pruebas --carga`.
    exclude: [...configDefaults.exclude, ...(process.env.POPPINS_LOAD === '1' ? [] : ['tests/load/**'])],
    testTimeout: 30000,
    // Las pruebas de integración comparten el proyecto Supabase real: en paralelo, una corrida vería los datos de
    // otra y S21 (huella de cada tabla antes y después) no se podría medir. Los archivos corren de a uno.
    fileParallelism: false,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text-summary', 'json-summary'],
      reportsDirectory: 'coverage',
    },
  },
});
