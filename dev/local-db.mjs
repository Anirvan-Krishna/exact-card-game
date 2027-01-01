/**
 * An in-memory Postgres (PGlite) that runs the REAL migrations, with small
 * stand-ins for the parts Supabase provides (auth, realtime). Used by the rule
 * tests and by the offline dev server. Never part of the deployed app.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const MIGRATIONS = new URL('../supabase/migrations/', import.meta.url);

const SUPABASE_STAND_IN = `
  create role anon; create role authenticated; create role service_role;
  create schema auth; create schema realtime;
  grant usage on schema auth, realtime to anon, authenticated;
  create table auth.users (id uuid primary key, is_anonymous boolean not null default true,
                           created_at timestamptz not null default now());
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create table realtime.messages (id bigint generated always as identity,
    topic text, event text, payload jsonb, private boolean);
  alter table realtime.messages enable row level security;
  grant select, insert on realtime.messages to authenticated;
  create function realtime.topic() returns text language sql stable as
    $$ select current_setting('realtime.topic', true) $$;
  create function realtime.send(payload jsonb, event text, topic text, private boolean default true)
    returns void language plpgsql as $$
    begin
      insert into realtime.messages (topic, event, payload, private) values ($3, $2, $1, $4);
      perform pg_notify('room_events', json_build_object('topic', $3, 'payload', $1)::text);
    end $$;
`;

export async function createLocalDb() {
  const pg = await PGlite.create({ extensions: { pgcrypto } });
  await pg.exec(SUPABASE_STAND_IN);
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()) {
    if (file.includes('schedule')) continue; // pg_cron does not exist here
    await pg.exec(readFileSync(new URL(file, MIGRATIONS), 'utf8'));
  }
  return pg;
}

export async function createUser(pg) {
  const id = randomUUID();
  await pg.query('insert into auth.users (id) values ($1)', [id]);
  return id;
}

/**
 * Runs `work` exactly as a browser signed in as `user` would: role `authenticated`.
 * @param {PGlite} pg
 * @param {string | null} user
 * @param {(tx: import("@electric-sql/pglite").Transaction) => Promise<any>} work
 */
export function asUser(pg, user, work) {
  return pg.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [user ?? '']);
    await tx.exec(`set local role ${user ? 'authenticated' : 'anon'}`);
    return work(tx);
  });
}

/**
 * Calls a database function by name, like supabase.rpc().
 * @param {PGlite} pg
 * @param {string | null} user
 * @param {string} fn
 * @param {Record<string, unknown>} args
 */
export function rpc(pg, user, fn, args = {}) {
  if (!/^[a-z_]+$/.test(fn)) throw new Error('bad function name');
  const names = Object.keys(args);
  if (!names.every((n) => /^[a-z_]+$/.test(n))) throw new Error('bad argument name');
  const list = names.map((n, i) => `${n} => $${i + 1}`).join(', ');
  return asUser(pg, user, async (tx) =>
    (await tx.query(`select public.${fn}(${list}) as result`, Object.values(args))).rows[0].result);
}
