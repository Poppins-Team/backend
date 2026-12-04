/** Reglas de capas y mandato (ORDEN-CC-BACKEND-1 §5.2, métricas A1, A2 y A6). */
/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    { name: 'no-unresolved', severity: 'error', comment: 'Todo import debe resolverse; si no, las demás reglas no se pueden evaluar.',
      from: {}, to: { couldNotResolve: true } },
    { name: 'no-circular', severity: 'error', from: {}, to: { circular: true } },

    { name: 'A1-interfaces-no-infrastructure', severity: 'error',
      from: { path: '^src/interfaces/' }, to: { path: '^src/(infrastructure|composition)/' } },
    { name: 'A1-interfaces-domain-types-only', severity: 'error',
      from: { path: '^src/interfaces/' }, to: { path: '^src/domain/', dependencyTypesNot: ['type-only'] } },
    { name: 'A1-interfaces-application-contracts-only', severity: 'error',
      from: { path: '^src/interfaces/' },
      to: { path: '^src/application/', pathNot: ['^src/application/[^/]+/contract\\.ts$', '^src/application/use-cases\\.ts$'] } },

    { name: 'A1-application-layers', severity: 'error',
      from: { path: '^src/application/' }, to: { path: '^src/(infrastructure|interfaces|composition|config)/' } },
    { name: 'A1-application-no-frameworks', severity: 'error',
      from: { path: '^src/application/' },
      to: { path: '(^|/)node_modules/(express|pg|pg-[^/]+|@supabase|@types/(express|pg))/|^(express|pg|pg-[a-z-]+|@supabase/.+)$' } },

    { name: 'A1-pure-domain', severity: 'error',
      from: { path: '^src/domain/' }, to: { pathNot: '^src/(domain|shared)/' } },
    { name: 'A1-pure-shared', severity: 'error',
      from: { path: '^src/shared/' }, to: { pathNot: '^src/shared/', dependencyTypesNot: ['core'] } },
    { name: 'A1-infrastructure-layers', severity: 'error',
      from: { path: '^src/infrastructure/' }, to: { path: '^src/(application|interfaces|composition)/' } },
    { name: 'A1-config-layers', severity: 'error',
      from: { path: '^src/config/' }, to: { path: '^src/(application|interfaces|infrastructure|composition|domain)/' } },
    { name: 'A1-worker-no-infrastructure', severity: 'error',
      from: { path: '^src/worker\\.ts$' }, to: { path: '^src/(infrastructure|interfaces)/' } },

    { name: 'A2-pg-supabase-infrastructure-only', severity: 'error',
      from: { path: '^src/', pathNot: '^src/infrastructure/' },
      to: { path: '(^|/)node_modules/(pg|pg-[^/]+|@supabase|@types/pg)/|^(pg|pg-[a-z-]+|@supabase/.+)$' } },

    { name: 'A6-application-contracts-between-modules', severity: 'error',
      from: { path: '^src/application/([^/]+)/' },
      to: { path: '^src/application/[^/]+/', pathNot: ['^src/application/$1/', '^src/application/[^/]+/contract\\.ts$'] } },
    { name: 'A6-use-cases-contracts-only', severity: 'error',
      from: { path: '^src/application/[^/]+\\.ts$' },
      to: { path: '^src/application/[^/]+/', pathNot: '^src/application/[^/]+/contract\\.ts$' } },
    { name: 'A6-no-foreign-repositories', severity: 'error',
      from: { path: '^src/application/([^/]+)/' },
      to: { path: '^src/domain/[^/]+/repositories/', pathNot: '^src/domain/$1/' } },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '^(dist|coverage|tmp)/' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.json' },
    // dependency-cruiser 16 resuelve por sí mismo los imports `./x.js` hacia `x.ts` (TypeScript NodeNext);
    // la regla `no-unresolved` falla si eso dejara de cumplirse.
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
      mainFields: ['module', 'main', 'types', 'typings'],
    },
  },
};
