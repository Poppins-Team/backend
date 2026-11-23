/** Reglas de capas y mandato (ORDEN-CC-BACKEND-1 §5.2, métricas A1, A2 y A6). */
/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    { name: 'no-sin-resolver', severity: 'error', comment: 'Todo import debe resolverse; si no, las demás reglas no se pueden evaluar.',
      from: {}, to: { couldNotResolve: true } },
    { name: 'no-circular', severity: 'error', from: {}, to: { circular: true } },

    { name: 'A1-interfaces-sin-infraestructura', severity: 'error',
      from: { path: '^src/interfaces/' }, to: { path: '^src/(infrastructure|composition)/' } },
    { name: 'A1-interfaces-dominio-solo-tipos', severity: 'error',
      from: { path: '^src/interfaces/' }, to: { path: '^src/domain/', dependencyTypesNot: ['type-only'] } },
    { name: 'A1-interfaces-aplicacion-solo-contratos', severity: 'error',
      from: { path: '^src/interfaces/' },
      to: { path: '^src/application/', pathNot: ['^src/application/[^/]+/contract\\.ts$', '^src/application/use-cases\\.ts$'] } },

    { name: 'A1-aplicacion-capas', severity: 'error',
      from: { path: '^src/application/' }, to: { path: '^src/(infrastructure|interfaces|composition|config)/' } },
    { name: 'A1-aplicacion-sin-frameworks', severity: 'error',
      from: { path: '^src/application/' },
      to: { path: '(^|/)node_modules/(express|pg|pg-[^/]+|@supabase|@types/(express|pg))/|^(express|pg|pg-[a-z-]+|@supabase/.+)$' } },

    { name: 'A1-dominio-puro', severity: 'error',
      from: { path: '^src/domain/' }, to: { pathNot: '^src/(domain|shared)/' } },
    { name: 'A1-compartido-puro', severity: 'error',
      from: { path: '^src/shared/' }, to: { pathNot: '^src/shared/', dependencyTypesNot: ['core'] } },
    { name: 'A1-infraestructura-capas', severity: 'error',
      from: { path: '^src/infrastructure/' }, to: { path: '^src/(application|interfaces|composition)/' } },
    { name: 'A1-configuracion-capas', severity: 'error',
      from: { path: '^src/config/' }, to: { path: '^src/(application|interfaces|infrastructure|composition|domain)/' } },
    { name: 'A1-worker-sin-infraestructura', severity: 'error',
      from: { path: '^src/worker\\.ts$' }, to: { path: '^src/(infrastructure|interfaces)/' } },

    { name: 'A2-pg-supabase-solo-infraestructura', severity: 'error',
      from: { path: '^src/', pathNot: '^src/infrastructure/' },
      to: { path: '(^|/)node_modules/(pg|pg-[^/]+|@supabase|@types/pg)/|^(pg|pg-[a-z-]+|@supabase/.+)$' } },

    { name: 'A6-aplicacion-contratos-entre-modulos', severity: 'error',
      from: { path: '^src/application/([^/]+)/' },
      to: { path: '^src/application/[^/]+/', pathNot: ['^src/application/$1/', '^src/application/[^/]+/contract\\.ts$'] } },
    { name: 'A6-casos-de-uso-solo-contratos', severity: 'error',
      from: { path: '^src/application/[^/]+\\.ts$' },
      to: { path: '^src/application/[^/]+/', pathNot: '^src/application/[^/]+/contract\\.ts$' } },
    { name: 'A6-sin-repositorios-ajenos', severity: 'error',
      from: { path: '^src/application/([^/]+)/' },
      to: { path: '^src/domain/[^/]+/repositories/', pathNot: '^src/domain/$1/' } },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '^(dist|coverage|tmp)/' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.json' },
    // dependency-cruiser 16 resuelve por sí mismo los imports `./x.js` hacia `x.ts` (TypeScript NodeNext);
    // la regla `no-sin-resolver` falla si eso dejara de cumplirse.
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
      mainFields: ['module', 'main', 'types', 'typings'],
    },
  },
};
