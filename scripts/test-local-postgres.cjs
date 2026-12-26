const { spawnSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');

const name = `mateo-postgres-test-${randomUUID().slice(0, 8)}`;
const docker = (args, options = {}) => spawnSync('docker', args, { encoding: 'utf8', ...options });

async function main() {
  const started = docker([
    'run',
    '-d',
    '--rm',
    '--name',
    name,
    '-e',
    'POSTGRES_PASSWORD=local-test-only',
    'postgres:16',
  ]);
  if (started.status !== 0) throw new Error(started.stderr || 'Could not start local PostgreSQL');
  try {
    let ready = false;
    for (let attempt = 0; attempt < 30; attempt++) {
      if (docker(['exec', name, 'pg_isready', '-U', 'postgres']).status === 0) {
        ready = true;
        break;
      }
      await delay(1000);
    }
    if (!ready) throw new Error('Local PostgreSQL did not become ready');
    const suites = [
      {
        name: 'reconciliation',
        db: 'postgres',
        files: [
          'tests/local-postgres/reconciliation-setup.sql',
          'supabase/migrations/20261123010000_atomic_reconciliation.sql',
          'tests/local-postgres/reconciliation-check.sql',
        ],
      },
      {
        name: 'ekklesia-expenses-accounting',
        db: 'ekklesia_test',
        createDb: true,
        files: [
          'tests/local-postgres/ekklesia-expenses-setup.sql',
          'supabase/migrations/20261122000000_ekklesia_expenses_accounting.sql',
          'tests/local-postgres/ekklesia-expenses-check.sql',
        ],
      },
      {
        name: 'ekklesia-expenses-v2-workflow',
        db: 'ekklesia_v2_test',
        createDb: true,
        files: [
          'tests/local-postgres/ekklesia-expenses-setup.sql',
          'supabase/migrations/20261122000000_ekklesia_expenses_accounting.sql',
          'supabase/migrations/20261122000100_ekklesia_allow_admin_roles.sql',
          'supabase/migrations/20261122000200_ekklesia_super_admin_tenant_resolution.sql',
          'supabase/migrations/20261122010000_ekklesia_expenses_v2_workflow.sql',
          'supabase/migrations/20261209010000_has_role_politicas_ekklesia.sql',
          'tests/local-postgres/ekklesia-expenses-v2-check.sql',
        ],
      },
      {
        name: 'usuario-roles-backfill',
        db: 'usuario_roles_test',
        createDb: true,
        files: [
          'tests/local-postgres/usuario-roles-setup.sql',
          // Applied twice: the backfill must stay idempotent on re-runs.
          'supabase/migrations/20261207000000_usuario_roles_expand.sql',
          'supabase/migrations/20261207000000_usuario_roles_expand.sql',
          'tests/local-postgres/usuario-roles-check.sql',
        ],
      },
      {
        name: 'retirar-cargo-eclesiastico',
        db: 'cargo_eclesiastico_test',
        createDb: true,
        files: [
          'tests/local-postgres/cargo-eclesiastico-setup.sql',
          'supabase/migrations/20261209040000_condicion_membresia.sql',
          'tests/local-postgres/condicion-transicion-check.sql',
          'tests/local-postgres/cargo-eclesiastico-after-95.sql',
          // First, with uses of the column that no migration made: it must name them.
          'tests/local-postgres/cargo-eclesiastico-usos.sql',
          {
            file: 'supabase/migrations/20270101000000_retirar_cargo_eclesiastico.sql',
            falla:
              'todavía lo usan: function cargo_de(text); index otro_indice; policy politica_antigua on table beneficiarios',
          },
          'tests/local-postgres/cargo-eclesiastico-sin-usos.sql',
          // Then, with a cargo that would be lost: it must abort and change nothing.
          {
            file: 'supabase/migrations/20270101000000_retirar_cargo_eclesiastico.sql',
            falla: 'No se retira cargo_eclesiastico: 1 cargos',
          },
          'tests/local-postgres/cargo-eclesiastico-aborted-check.sql',
          'supabase/migrations/20270101000000_retirar_cargo_eclesiastico.sql',
          'supabase/migrations/20270101000000_retirar_cargo_eclesiastico.sql',
          'tests/local-postgres/cargo-eclesiastico-check.sql',
        ],
      },
    ];

    for (const suite of suites) {
      if (suite.createDb) {
        const created = docker([
          'exec',
          name,
          'psql',
          '-X',
          '-v',
          'ON_ERROR_STOP=1',
          '-U',
          'postgres',
          '-d',
          'postgres',
          '-c',
          `CREATE DATABASE ${suite.db};`,
        ]);
        if (created.status !== 0) {
          throw new Error(`CREATE DATABASE ${suite.db}: ${created.stderr || created.stdout}`);
        }
      }

      for (const paso of suite.files) {
        // `falla`: the file must be refused with that message.
        const { file, falla } = typeof paso === 'string' ? { file: paso } : paso;
        const result = docker(
          [
            'exec',
            '-i',
            name,
            'psql',
            '-X',
            '-v',
            'ON_ERROR_STOP=1',
            '-U',
            'postgres',
            '-d',
            suite.db,
          ],
          { input: readFileSync(file, 'utf8') },
        );
        if (falla) {
          if (result.status === 0 || !result.stderr.includes(falla)) {
            throw new Error(`${file}: expected «${falla}», got: ${result.stderr || 'success'}`);
          }
          continue;
        }
        if (result.status !== 0) throw new Error(`${file}: ${result.stderr || result.stdout}`);
      }
      console.log(`Local PostgreSQL ${suite.name} checks passed.`);
    }
  } finally {
    docker(['stop', name]);
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
