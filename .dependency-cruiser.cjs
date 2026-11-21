/** Reglas de capas y mandato (ORDEN-CC-BACKEND-1 §5.2, métricas A1, A2 y A6). */
/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    { name: 'no-sin-resolver', severity: 'error', comment: 'Todo import debe resolverse; si no, las demás reglas no se pueden evaluar.',
      from: {}, to: { couldNotResolve: true } },
    { name: 'no-circular', severity: 'error', from: {}, to: { circular: true } },

    { name: 'A1-interfaces-sin-infraestructura', severity: 'error',
      from: { path: '^src/interfaces/' }, to: { path: '^src/(infraestructura|composicion)/' } },
    { name: 'A1-interfaces-dominio-solo-tipos', severity: 'error',
      from: { path: '^src/interfaces/' }, to: { path: '^src/dominio/', dependencyTypesNot: ['type-only'] } },
    { name: 'A1-interfaces-aplicacion-solo-contratos', severity: 'error',
      from: { path: '^src/interfaces/' },
      to: { path: '^src/aplicacion/', pathNot: ['^src/aplicacion/[^/]+/contrato\\.ts$', '^src/aplicacion/casos-de-uso\\.ts$'] } },

    { name: 'A1-aplicacion-capas', severity: 'error',
      from: { path: '^src/aplicacion/' }, to: { path: '^src/(infraestructura|interfaces|composicion|configuracion)/' } },
    { name: 'A1-aplicacion-sin-frameworks', severity: 'error',
      from: { path: '^src/aplicacion/' },
      to: { path: '(^|/)node_modules/(express|pg|pg-[^/]+|@supabase|@types/(express|pg))/|^(express|pg|pg-[a-z-]+|@supabase/.+)$' } },

    { name: 'A1-dominio-puro', severity: 'error',
      from: { path: '^src/dominio/' }, to: { pathNot: '^src/(dominio|compartido)/' } },
    { name: 'A1-compartido-puro', severity: 'error',
      from: { path: '^src/compartido/' }, to: { pathNot: '^src/compartido/', dependencyTypesNot: ['core'] } },
    { name: 'A1-infraestructura-capas', severity: 'error',
      from: { path: '^src/infraestructura/' }, to: { path: '^src/(aplicacion|interfaces|composicion)/' } },
    { name: 'A1-configuracion-capas', severity: 'error',
      from: { path: '^src/configuracion/' }, to: { path: '^src/(aplicacion|interfaces|infraestructura|composicion|dominio)/' } },
    { name: 'A1-worker-sin-infraestructura', severity: 'error',
      from: { path: '^src/worker\\.ts$' }, to: { path: '^src/(infraestructura|interfaces)/' } },

    { name: 'A2-pg-supabase-solo-infraestructura', severity: 'error',
      from: { path: '^src/', pathNot: '^src/infraestructura/' },
      to: { path: '(^|/)node_modules/(pg|pg-[^/]+|@supabase|@types/pg)/|^(pg|pg-[a-z-]+|@supabase/.+)$' } },

    { name: 'A6-aplicacion-contratos-entre-modulos', severity: 'error',
      from: { path: '^src/aplicacion/([^/]+)/' },
      to: { path: '^src/aplicacion/[^/]+/', pathNot: ['^src/aplicacion/$1/', '^src/aplicacion/[^/]+/contrato\\.ts$'] } },
    { name: 'A6-casos-de-uso-solo-contratos', severity: 'error',
      from: { path: '^src/aplicacion/[^/]+\\.ts$' },
      to: { path: '^src/aplicacion/[^/]+/', pathNot: '^src/aplicacion/[^/]+/contrato\\.ts$' } },
    { name: 'A6-sin-repositorios-ajenos', severity: 'error',
      from: { path: '^src/aplicacion/([^/]+)/' },
      to: { path: '^src/dominio/[^/]+/repositorios/', pathNot: '^src/dominio/$1/' } },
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
