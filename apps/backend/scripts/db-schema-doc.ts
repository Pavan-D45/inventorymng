/**
 * Writes docs/database-schema.md from the REAL database.
 *
 * Run:  npm run db:doc --workspace @em/backend
 *
 * Why generate it? A hand-written schema document goes out of date the first
 * time someone changes a migration. This one is produced by asking PostgreSQL
 * itself, so it is always exactly what the database contains. Re-run it after
 * every migration and commit the result.
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';

/** What each table is for, and the requirement it serves. Reading order too. */
const tables: { name: string; purpose: string }[] = [
  { name: 'users', purpose: 'Login accounts for admins and employees (US-01…04, NFR-01…04).' },
  {
    name: 'employees',
    purpose: 'The shop staff as business records. May be linked to a login (US-10…14).',
  },
  { name: 'categories', purpose: 'Product groups (US-05).' },
  {
    name: 'products',
    purpose: 'The catalogue: name, category, price, low-stock level. No quantity here (US-06…09).',
  },
  {
    name: 'inventory_balances',
    purpose: 'Current quantity of each product in each place (SHOP or one EMPLOYEE). BR-04.',
  },
  {
    name: 'stock_movements',
    purpose: 'The permanent, append-only history of every stock change. BR-02, BR-03, US-18.',
  },
  { name: 'stock_allocations', purpose: 'Morning allocation headers (US-19…21).' },
  { name: 'stock_allocation_items', purpose: 'The products and quantities of an allocation.' },
  { name: 'stock_returns', purpose: 'Daily return headers (US-22, US-23).' },
  {
    name: 'stock_return_items',
    purpose: 'Per product: held, unsold, sold and the price that day (BR-10, BR-12).',
  },
  {
    name: 'sales',
    purpose:
      'Each sale an employee entered and how the customer paid. Does not move stock (US-26…28).',
  },
  {
    name: 'stock_entries',
    purpose:
      'One row per opening stock, receipt or correction, so a repeated save counts once (BR-14).',
  },
  {
    name: 'document_counters',
    purpose: 'Hands out readable numbers (EMP-0001, ALC-000001, RET-000001) safely.',
  },
];

const cell = (s: unknown) =>
  String(s ?? '')
    .replace(/\|/g, '\\|')
    .replace(/\s+/g, ' ')
    .trim();

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set (run with --env-file=.env).');
  const client = new pg.Client({ connectionString: url });
  await client.connect();

  const columns = await client.query(`
    SELECT c.relname AS tbl, a.attname AS col,
           format_type(a.atttypid, a.atttypmod) AS type,
           a.attnotnull AS not_null,
           pg_get_expr(d.adbin, d.adrelid) AS dflt
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
      LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
     WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname <> '_prisma_migrations'
     ORDER BY c.relname, a.attnum`);

  // A new table must be described above, or it would silently be left out.
  const known = new Set(tables.map((t) => t.name));
  const missing = [...new Set(columns.rows.map((c) => c.tbl as string))].filter(
    (t) => !known.has(t),
  );
  if (missing.length > 0) {
    await client.end();
    throw new Error(`Describe these tables in ${import.meta.url}: ${missing.join(', ')}`);
  }

  const constraints = await client.query(`
    SELECT conrelid::regclass::text AS tbl, conname, contype, pg_get_constraintdef(oid) AS def
      FROM pg_constraint
     WHERE connamespace = 'public'::regnamespace
     ORDER BY conrelid::regclass::text, contype, conname`);

  const indexes = await client.query(`
    SELECT tablename AS tbl, indexname, indexdef
      FROM pg_indexes
     WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
     ORDER BY tablename, indexname`);

  const triggers = await client.query(`
    SELECT tgrelid::regclass::text AS tbl, tgname, pg_get_triggerdef(oid) AS def
      FROM pg_trigger WHERE NOT tgisinternal ORDER BY 1, 2`);

  const enums = await client.query(`
    SELECT t.typname AS name, array_agg(e.enumlabel::text ORDER BY e.enumsortorder) AS labels
      FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid
     GROUP BY t.typname ORDER BY t.typname`);

  const migrations = await client.query(
    `SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY migration_name`,
  );
  const version = await client.query('SHOW server_version');
  await client.end();

  const kind: Record<string, string> = {
    p: 'PRIMARY KEY',
    f: 'FOREIGN KEY',
    c: 'CHECK',
    u: 'UNIQUE',
  };
  const out: string[] = [];

  out.push('# Database schema reference');
  out.push('');
  out.push(
    '> **Generated** from the live PostgreSQL database by `npm run db:doc --workspace @em/backend`. Do not edit by hand: change a migration, apply it, and regenerate.',
  );
  out.push('');
  out.push(
    `PostgreSQL ${version.rows[0].server_version} · ${tables.length} tables · ${enums.rows.length} enums`,
  );
  out.push('');
  out.push('Migrations applied:');
  out.push('');
  for (const m of migrations.rows) out.push(`- \`${m.migration_name}\``);
  out.push('');

  out.push('## Tables at a glance');
  out.push('');
  out.push('| Table | Rows describe | Columns |');
  out.push('|---|---|---:|');
  for (const t of tables) {
    const n = columns.rows.filter((c) => c.tbl === t.name).length;
    out.push(`| [\`${t.name}\`](#${t.name}) | ${t.purpose} | ${n} |`);
  }
  out.push('');

  out.push('## Enumerated types');
  out.push('');
  out.push('| Type | Values |');
  out.push('|---|---|');
  for (const e of enums.rows) {
    out.push(`| \`${e.name}\` | ${(e.labels as string[]).map((l) => `\`${l}\``).join(', ')} |`);
  }
  out.push('');

  for (const t of tables) {
    out.push(`## ${t.name}`);
    out.push('');
    out.push(t.purpose);
    out.push('');
    out.push('| Column | Type | Required | Default |');
    out.push('|---|---|:---:|---|');
    for (const c of columns.rows.filter((r) => r.tbl === t.name)) {
      out.push(
        `| \`${c.col}\` | ${cell(c.type)} | ${c.not_null ? 'yes' : ''} | ${c.dflt ? `\`${cell(c.dflt)}\`` : ''} |`,
      );
    }
    out.push('');

    const cons = constraints.rows.filter((r) => r.tbl === t.name);
    if (cons.length) {
      out.push('**Constraints** (rules the database itself enforces)');
      out.push('');
      out.push('| Name | Kind | Definition |');
      out.push('|---|---|---|');
      for (const c of cons) {
        out.push(`| \`${c.conname}\` | ${kind[c.contype] ?? c.contype} | \`${cell(c.def)}\` |`);
      }
      out.push('');
    }

    const idx = indexes.rows.filter((r) => r.tbl === t.name && !r.indexname.endsWith('_pkey'));
    if (idx.length) {
      out.push('**Indexes**');
      out.push('');
      out.push('| Name | Definition |');
      out.push('|---|---|');
      for (const i of idx) {
        const def = String(i.indexdef).replace(/^CREATE (UNIQUE )?INDEX \S+ ON public\.\S+ /, '$1');
        out.push(`| \`${i.indexname}\` | ${cell(def)} |`);
      }
      out.push('');
    }

    const trg = triggers.rows.filter((r) => r.tbl === t.name);
    if (trg.length) {
      out.push('**Triggers**');
      out.push('');
      for (const g of trg) out.push(`- \`${g.tgname}\`: \`${cell(g.def)}\``);
      out.push('');
    }
  }

  const file = resolve(process.cwd(), '../../docs/database-schema.md');
  writeFileSync(file, out.join('\n') + '\n', 'utf8');
  console.log(`Wrote ${file} (${out.length} lines)`);
}

main().catch((err: unknown) => {
  console.error('Could not generate the schema document:', err);
  process.exitCode = 1;
});
