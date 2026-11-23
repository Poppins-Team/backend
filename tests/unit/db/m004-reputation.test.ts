import type { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyFile, createReferenceDb } from '../../support/db/ephemeral-db.js';

/** M-004 sobre una base efímera (CP4.5): una reseña reportada sigue contando hasta que el administrador la oculte. */
let db: PGlite;
let companyId: string;
let reviews: string[];

async function one<T>(sql: string, params: unknown[] = []): Promise<T> {
  return (await db.query<T>(sql, params)).rows[0]!;
}

const reputation = () => one<{ calificacion_promedio: string; total_resenas: number }>(
  'select calificacion_promedio::text, total_resenas from public.empresa where id_empresa = $1', [companyId]);
const moderate = (reviewId: string, state: string) =>
  db.query('update public.resena set estado_moderacion = $2::public.estado_moderacion_resena where id_resena = $1', [reviewId, state]);

beforeAll(async () => {
  db = await createReferenceDb();
  const user = await one<{ id: string }>(
    "insert into public.usuario (nombres, apellidos, correo) values ('Ana', 'Hogar', 'ana@x.invalid') returning id_usuario as id");
  companyId = (await one<{ id: string }>(
    `insert into public.empresa (razon_social, nombre_comercial, rnc, correo_empresarial, telefono_contacto, direccion_fiscal, estado_operativo)
     values ('E SRL', 'E', '101', 'e@x.invalid', '809', 'Calle 1', 'certificada') returning id_empresa as id`)).id;
  const category = await one<{ id: string }>("insert into public.categoria_servicio (nombre) values ('General') returning id_categoria as id");
  const slot = await one<{ id: string }>(
    `insert into public.cupo (id_empresa, fecha_hora_inicio, fecha_hora_fin, capacidad)
     values ($1, now() - interval '2 days', now() - interval '2 days' + interval '2 hours', 3) returning id_cupo as id`, [companyId]);
  reviews = [];
  for (const [n, rating] of [[1, 5], [2, 1]] as const) {
    // Reserva completada (el trigger de reseñas lo exige, RN-02).
    const booking = await one<{ id: string }>(
      `insert into public.reserva (codigo_reserva, id_usuario, id_empresa, id_categoria, id_cupo, direccion_calle, direccion_sector,
         direccion_ciudad, fecha_hora, precio_categoria, subtotal, precio_total, estado_reserva)
       values ($1, $2, $3, $4, $5, 'Calle 2', 'Naco', 'SD', now() - interval '2 days', 1000, 1000, 1000, 'completada') returning id_reserva as id`,
      [`R-${n}`, user.id, companyId, category.id, slot.id]);
    reviews.push((await one<{ id: string }>('insert into public.resena (id_reserva, calificacion) values ($1, $2) returning id_resena as id', [booking.id, rating])).id);
  }
}, 60_000);

afterAll(async () => {
  await db?.close();
});

describe('M-004: reseñas reportadas en la reputación', () => {
  it('PR-45-001 · sin M-004 (esquema de referencia) reportar ya saca la reseña del promedio; con M-004 sigue contando y solo deja de contar al ocultarla; aplicarla dos veces no cambia nada [CP4.5]', async () => {
    expect(await reputation()).toEqual({ calificacion_promedio: '3.00', total_resenas: 2 });
    await moderate(reviews[1]!, 'reportada');
    expect(await reputation()).toEqual({ calificacion_promedio: '5.00', total_resenas: 1 }); // el problema que corrige M-004

    await applyFile(db, 'm004'); // además recalcula las empresas que ya tienen reseñas
    expect(await reputation()).toEqual({ calificacion_promedio: '3.00', total_resenas: 2 });
    await applyFile(db, 'm004');
    expect(await reputation()).toEqual({ calificacion_promedio: '3.00', total_resenas: 2 });
    await moderate(reviews[1]!, 'oculta');
    expect(await reputation()).toEqual({ calificacion_promedio: '5.00', total_resenas: 1 });
    await moderate(reviews[1]!, 'reportada');
    expect(await reputation()).toEqual({ calificacion_promedio: '3.00', total_resenas: 2 });
  });

  it('PR-45-002 · la reversa de M-004 vuelve a contar solo las visibles y recalcula [Anexo C]', async () => {
    await applyFile(db, 'm004Reverse');
    expect(await reputation()).toEqual({ calificacion_promedio: '5.00', total_resenas: 1 });
    await applyFile(db, 'm004');
    expect(await reputation()).toEqual({ calificacion_promedio: '3.00', total_resenas: 2 });
  });
});
