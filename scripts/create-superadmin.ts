/**
 * `npm run create-superadmin` (§6.1, CP1.5): crea el primer administrador de nivel superadmin. Lo corre Randy una
 * vez, después de aplicar M-001 y M-002. Pide los datos por la terminal; la contraseña no se muestra ni se registra.
 */
import fs from 'node:fs';
import readline from 'node:readline';
import { crearAdaptadores } from '../src/composition/adapters.js';
import { cargarConfiguracion, ErrorConfiguracion } from '../src/config/config.js';
import { RelojSistema } from '../src/infrastructure/adapters/system-clock.js';
import { crearPool } from '../src/infrastructure/db/pool.js';
import { loggerNulo } from '../src/shared/log.js';
import { createSuperadmin, InvalidSuperadminInputError, SuperadminAlreadyExistsError } from './support/superadmin.js';
import { SuperadminStorePg } from './support/superadmin-store.pg.js';

/** Pregunta por la terminal; con `hidden`, lo escrito no se muestra. */
function ask(question: string, hidden = false): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  if (hidden) {
    // readline no tiene modo oculto: se reemplaza el eco por nada después de mostrar la pregunta.
    const internal = rl as unknown as { _writeToOutput: (s: string) => void };
    internal._writeToOutput = (s: string) => {
      if (s.includes(question)) process.stdout.write(s);
    };
  }
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer);
    });
  });
}

async function main(): Promise<number> {
  if (fs.existsSync('.env')) process.loadEnvFile('.env');
  const config = cargarConfiguracion(process.env);

  console.log('Crear el primer superadmin de Poppins. Ctrl+C para cancelar.\n');
  const email = await ask('Correo: ');
  const firstNames = await ask('Nombres: ');
  const lastNames = await ask('Apellidos: ');
  const policyVersion = await ask('Versión de la política de privacidad aceptada: ');
  const password = await ask('Contraseña (no se muestra): ', true);
  const confirmation = await ask('Repita la contraseña: ', true);
  if (password !== confirmation) {
    console.error('Las contraseñas no coinciden. No se creó nada.');
    return 1;
  }

  const pool = crearPool({
    url: config.bd.url, caRuta: config.bd.caRuta, tamano: 2, statementTimeoutMs: config.bd.statementTimeoutMs, logger: loggerNulo,
  });
  try {
    const adapters = crearAdaptadores(config, loggerNulo, new RelojSistema());
    const { adminId } = await createSuperadmin(
      { email, password, firstNames, lastNames, policyVersion },
      { auth: adapters.administradorAuth, store: new SuperadminStorePg(pool) },
    );
    console.log(`\nSuperadmin creado (id_administrador ${adminId}).`);
    console.log('Siguiente paso: iniciar sesión y enrolar el segundo factor TOTP; sin él no entra a /admin (D-34).');
    return 0;
  } finally {
    await pool.end();
  }
}

main().then(
  (code) => process.exit(code),
  (e: unknown) => {
    if (e instanceof ErrorConfiguracion || e instanceof InvalidSuperadminInputError || e instanceof SuperadminAlreadyExistsError) {
      console.error(e.message);
    } else {
      // Sin detalles internos ni secretos: solo el mensaje.
      console.error(`No se pudo crear el superadmin: ${(e as Error).message}`);
    }
    process.exit(1);
  },
);
