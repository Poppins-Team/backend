import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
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
