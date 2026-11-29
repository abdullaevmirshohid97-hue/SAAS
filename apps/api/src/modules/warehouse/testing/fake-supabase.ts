import { randomUUID } from 'node:crypto';

// =============================================================================
// FAQAT TESTLAR UCHUN: Sklad servisi ishlatadigan Supabase admin klienti qismi
// (control-plane jadvallari xotirada). Data-plane — haqiqiy PostgreSQL.
// =============================================================================

type Row = Record<string, unknown>;

export function fakeSupabase() {
  const tables: Record<string, Row[]> = {
    warehouse_tenants: [],
    warehouse_tenant_databases: [],
    warehouse_provisioning_events: [],
    warehouse_tenant_memberships: [],
    profiles: [],
  };
  const secrets = new Map<string, { id: string; value: string }>();

  const builder = (table: string) => {
    const filters: Array<(r: Row) => boolean> = [];
    let patch: Row | null = null;
    let limitN: number | null = null;
    const rows = () => (tables[table] ?? []).filter((r) => filters.every((f) => f(r)));
    const result = () => {
      if (patch) {
        for (const r of rows()) Object.assign(r, patch);
        return { data: null, error: null };
      }
      const out = rows().map((r) => ({ ...r }));
      return { data: limitN === null ? out : out.slice(0, limitN), error: null };
    };
    const b = {
      select: () => b,
      order: () => b,
      limit: (n: number) => {
        limitN = n;
        return b;
      },
      eq: (k: string, v: unknown) => {
        filters.push((r) => r[k] === v);
        return b;
      },
      neq: () => b,
      in: (k: string, vs: unknown[]) => {
        filters.push((r) => vs.includes(r[k]));
        return b;
      },
      ilike: (k: string, v: string) => {
        filters.push((r) => String(r[k] ?? '').toLowerCase() === v.toLowerCase());
        return b;
      },
      update: (p: Row) => {
        patch = p;
        return b;
      },
      insert: async (row: Row) => {
        (tables[table] ??= []).push({ ...row });
        return { data: null, error: null };
      },
      upsert: async (row: Row, opts?: { onConflict?: string }) => {
        const keys = (opts?.onConflict ?? 'id').split(',');
        const list = (tables[table] ??= []);
        const ex = list.find((r) => keys.every((k) => r[k] === row[k]));
        if (ex) Object.assign(ex, row);
        else list.push({ created_at: new Date().toISOString(), ...row });
        return { data: null, error: null };
      },
      maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
      then: (resolve: (v: unknown) => void) => resolve(result()),
    };
    return b;
  };

  const admin = {
    from: (t: string) => builder(t),
    rpc: async (fn: string, args: Row) => {
      if (fn === 'upsert_warehouse_db_secret') {
        const name = String(args.p_name);
        const cur = secrets.get(name) ?? { id: randomUUID(), value: '' };
        cur.value = String(args.p_secret);
        secrets.set(name, cur);
        return { data: cur.id, error: null };
      }
      if (fn === 'get_warehouse_db_secret') {
        const db = tables.warehouse_tenant_databases!.find((r) => r.tenant_id === args.p_tenant_id);
        if (!db || db.status !== 'READY') return { data: null, error: null };
        const s = [...secrets.values()].find((x) => x.id === db.vault_secret_id);
        return { data: s?.value ?? null, error: null };
      }
      return { data: null, error: { message: `unexpected rpc ${fn}` } };
    },
    auth: {
      admin: {
        getUserById: async (id: string) => ({ data: { user: { id } }, error: null }),
        createUser: async (u: { email: string; user_metadata?: { full_name?: string } }) => {
          const id = randomUUID();
          tables.profiles!.push({
            id,
            email: u.email,
            full_name: u.user_metadata?.full_name ?? null,
          });
          return { data: { user: { id } }, error: null };
        },
      },
    },
  };
  return { tables, secrets, service: { admin: () => admin } };
}
