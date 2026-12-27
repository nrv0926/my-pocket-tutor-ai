import { randomUUID } from "node:crypto";

/**
 * An in-memory stand-in for the user-scoped Supabase client.
 *
 * It models the three things the server actions lean on the database for,
 * so a test can assert what is LEFT afterwards rather than which methods
 * were called:
 *
 *   · row-level security — a row is visible only to its owner, by the same
 *     path the real policies use (children.user_id, then child_id);
 *   · foreign keys — the ON DELETE rules in supabase/schema.sql;
 *   · storage — one private bucket, each person confined to their folder.
 *
 * It is a model, not the truth. The real policies and cascades are proven
 * against Postgres in supabase/tests/*.sql; this exists so the action code
 * can be exercised without a database. Keep the two in step.
 */

export type Row = Record<string, unknown>;

export interface StoredObject {
  bytes: Buffer;
  createdAt: string;
}

export interface FakeError {
  code: string;
  message: string;
}

export interface FakeWorld {
  userId: string | null;
  email: string;
  tables: Record<string, Row[]>;
  /** bucket -> path -> object */
  buckets: Record<string, Map<string, StoredObject>>;
  /**
   * Make a matching operation fail, e.g. fail["storage.remove"]. A function
   * is asked per call and sees what was being written, for failures that
   * depend on the row.
   */
  fail: Record<string, FakeError | ((payload: unknown) => FakeError | undefined) | undefined>;
  rpc: Record<string, (args: Row) => { data: unknown; error: FakeError | null }>;
  /**
   * Tables with no DELETE policy. Postgres does not raise for that: the
   * delete simply matches no rows, which is what this reproduces.
   */
  noDeletePolicy: string[];
  signedOut: boolean;
  /** Every write, in order, for the few tests that care about sequence. */
  writes: string[];
}

const CHILD_OWNED = [
  "learning_sessions",
  "learning_plans",
  "progress_records",
  "item_observations",
  "uploads",
];
const USER_OWNED = ["ai_calls", "ai_call_quota", "subscriptions"];

export function createWorld(over: Partial<FakeWorld> = {}): FakeWorld {
  return {
    userId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    email: "adult@example.invalid",
    tables: {
      users: [],
      children: [],
      learning_sessions: [],
      learning_plans: [],
      progress_records: [],
      item_observations: [],
      uploads: [],
      ai_calls: [],
      ai_call_quota: [],
      subscriptions: [],
      expectation_notes: [],
    },
    buckets: { "child-uploads": new Map() },
    fail: {},
    rpc: {
      consume_ai_quota: () => ({ data: [{ allowed: true, used: 1 }], error: null }),
    },
    noDeletePolicy: [],
    signedOut: false,
    writes: [],
    ...over,
  };
}

function ownerOf(world: FakeWorld, table: string, row: Row): string | null {
  if (table === "users") return String(row.id);
  if (table === "children") return String(row.user_id);
  if (USER_OWNED.includes(table)) return String(row.user_id);
  if (CHILD_OWNED.includes(table)) {
    const child = world.tables.children.find((c) => c.id === row.child_id);
    return child ? String(child.user_id) : null;
  }
  return null;
}

function visible(world: FakeWorld, table: string, row: Row): boolean {
  if (table === "expectation_notes") return true;
  return world.userId !== null && ownerOf(world, table, row) === world.userId;
}

/** The ON DELETE rules from supabase/schema.sql. */
function cascade(world: FakeWorld, table: string, gone: Row[]): void {
  const ids = new Set(gone.map((r) => r.id));
  const drop = (t: string, column: string) => {
    const removed = world.tables[t].filter((r) => ids.has(r[column]));
    world.tables[t] = world.tables[t].filter((r) => !ids.has(r[column]));
    if (removed.length > 0) cascade(world, t, removed);
  };
  const blank = (t: string, column: string) => {
    for (const r of world.tables[t]) if (ids.has(r[column])) r[column] = null;
  };

  if (table === "users") {
    drop("children", "user_id");
    for (const t of USER_OWNED) drop(t, "user_id");
    blank("expectation_notes", "created_by");
  } else if (table === "children") {
    for (const t of CHILD_OWNED) drop(t, "child_id");
    blank("ai_calls", "child_id");
  } else if (table === "learning_sessions") {
    drop("item_observations", "session_id");
    blank("progress_records", "session_id");
  } else if (table === "uploads") {
    blank("learning_sessions", "upload_id");
  }
}

function failureFor(world: FakeWorld, key: string, payload: unknown): FakeError | undefined {
  const configured = world.fail[key];
  return typeof configured === "function" ? configured(payload) : configured;
}

type Filter = (row: Row) => boolean;

class Query implements PromiseLike<{ data: unknown; error: FakeError | null }> {
  private filters: Filter[] = [];
  private op: "select" | "insert" | "update" | "delete" = "select";
  private payload: Row | Row[] | null = null;
  private returning = false;
  private one: "single" | "maybe" | null = null;
  private max: number | null = null;
  private sort: { column: string; ascending: boolean } | null = null;

  constructor(
    private world: FakeWorld,
    private table: string,
  ) {}

  select(columns?: string): this {
    if (this.op !== "select") this.returning = true;
    else this.payload = { columns: columns ?? "*" };
    return this;
  }
  insert(payload: Row | Row[]): this {
    this.op = "insert";
    this.payload = payload;
    return this;
  }
  update(payload: Row): this {
    this.op = "update";
    this.payload = payload;
    return this;
  }
  upsert(payload: Row): this {
    this.op = "insert";
    this.payload = payload;
    return this;
  }
  delete(): this {
    this.op = "delete";
    return this;
  }
  eq(column: string, value: unknown): this {
    this.filters.push((r) => r[column] === value);
    return this;
  }
  /** IS NULL, which is a different question from "= null". */
  is(column: string, value: null): this {
    this.filters.push((r) => (r[column] ?? null) === value);
    return this;
  }
  /**
   * Faithful to PostgREST, including the trap: every pair becomes
   * `column=eq.value`, and `eq.null` is a comparison with the text "null",
   * so a null here matches no row at all.
   */
  match(query: Row): this {
    for (const [column, value] of Object.entries(query)) {
      if (value === undefined) continue;
      this.filters.push((r) => value !== null && r[column] === value);
    }
    return this;
  }
  in(column: string, values: unknown[]): this {
    this.filters.push((r) => values.includes(r[column]));
    return this;
  }
  gte(column: string, value: string): this {
    this.filters.push((r) => String(r[column]) >= value);
    return this;
  }
  lt(column: string, value: string): this {
    this.filters.push((r) => String(r[column]) < value);
    return this;
  }
  order(column: string, opts: { ascending?: boolean } = {}): this {
    this.sort = { column, ascending: opts.ascending ?? true };
    return this;
  }
  limit(n: number): this {
    this.max = n;
    return this;
  }
  single(): this {
    this.one = "single";
    return this;
  }
  maybeSingle(): this {
    this.one = "maybe";
    return this;
  }

  private run(): { data: unknown; error: FakeError | null } {
    const { world, table } = this;
    const failure = failureFor(world, `${table}.${this.op}`, this.payload);
    if (failure) return { data: null, error: failure };
    if (!(table in world.tables)) {
      return { data: null, error: { code: "42P01", message: `relation "${table}" does not exist` } };
    }

    const matches = (r: Row) => visible(world, table, r) && this.filters.every((f) => f(r));
    let rows: Row[];

    if (this.op === "insert") {
      const incoming = (Array.isArray(this.payload) ? this.payload : [this.payload!]).map((r) => ({
        id: randomUUID(),
        created_at: new Date().toISOString(),
        ...r,
      }));
      // WITH CHECK: you cannot insert a row you would not be allowed to see.
      if (incoming.some((r) => !visible(world, table, r))) {
        return { data: null, error: { code: "42501", message: "new row violates row-level security policy" } };
      }
      world.tables[table].push(...incoming);
      world.writes.push(`insert ${table}`);
      rows = incoming;
    } else if (this.op === "update") {
      rows = world.tables[table].filter(matches);
      for (const r of rows) Object.assign(r, this.payload);
      world.writes.push(`update ${table}`);
    } else if (this.op === "delete") {
      rows = world.noDeletePolicy.includes(table) ? [] : world.tables[table].filter(matches);
      world.tables[table] = world.tables[table].filter((r) => !rows.includes(r));
      cascade(world, table, rows);
      world.writes.push(`delete ${table}`);
    } else {
      rows = world.tables[table].filter(matches);
    }

    if (this.op !== "select" && !this.returning && !this.one) return { data: null, error: null };

    if (this.sort) {
      const { column, ascending } = this.sort;
      rows = [...rows].sort((a, b) => (String(a[column]) < String(b[column]) ? -1 : 1) * (ascending ? 1 : -1));
    }
    if (this.max !== null) rows = rows.slice(0, this.max);

    if (this.one === "single") {
      return rows.length === 1
        ? { data: rows[0], error: null }
        : { data: null, error: { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" } };
    }
    if (this.one === "maybe") return { data: rows[0] ?? null, error: null };
    return { data: rows, error: null };
  }

  then<A = { data: unknown; error: FakeError | null }, B = never>(
    onfulfilled?: ((value: { data: unknown; error: FakeError | null }) => A | PromiseLike<A>) | null,
    onrejected?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    return Promise.resolve()
      .then(() => this.run())
      .then(onfulfilled, onrejected);
  }
}

function storageFor(world: FakeWorld, bucket: string) {
  const missing: FakeError = { code: "404", message: "Bucket not found" };
  const denied: FakeError = { code: "403", message: "new row violates row-level security policy" };
  const objects = world.buckets[bucket];
  const mine = (path: string) => world.userId !== null && path.startsWith(`${world.userId}/`);
  const failing = (op: string) => failureFor(world, `storage.${op}`, null);

  return {
    async createSignedUploadUrl(path: string) {
      if (!objects) return { data: null, error: missing };
      if (failing("sign")) return { data: null, error: failing("sign")! };
      if (!mine(path)) return { data: null, error: denied };
      return { data: { signedUrl: `https://storage.invalid/${path}`, token: `token-for-${path}`, path }, error: null };
    },
    async download(path: string) {
      if (!objects) return { data: null, error: missing };
      if (failing("download")) return { data: null, error: failing("download")! };
      const found = mine(path) ? objects.get(path) : undefined;
      if (!found) return { data: null, error: { code: "404", message: "Object not found" } };
      return { data: new Blob([new Uint8Array(found.bytes)]), error: null };
    },
    async remove(paths: string[]) {
      if (!objects) return { data: null, error: missing };
      if (failing("remove")) return { data: null, error: failing("remove")! };
      const removed = paths.filter((p) => mine(p) && objects.delete(p));
      world.writes.push(`storage.remove ${removed.length}`);
      return { data: removed.map((name) => ({ name })), error: null };
    },
    async list(prefix: string, opts: { limit?: number } = {}) {
      if (!objects) return { data: null, error: missing };
      if (failing("list")) return { data: null, error: failing("list")! };
      const under = [...objects.keys()].filter((p) => mine(p) && p.startsWith(`${prefix}/`));
      const names = new Map<string, boolean>();
      for (const p of under) {
        const [head, ...rest] = p.slice(prefix.length + 1).split("/");
        names.set(head, rest.length === 0);
      }
      const entries = [...names].map(([name, isFile]) => ({ name, id: isFile ? `id-${name}` : null }));
      return { data: entries.slice(0, opts.limit ?? 100), error: null };
    },
  };
}

export function fakeSupabase(world: FakeWorld) {
  return {
    auth: {
      getUser: async () => ({
        data: { user: world.userId && !world.signedOut ? { id: world.userId, email: world.email } : null },
      }),
      signOut: async () => {
        world.signedOut = true;
        return { error: null };
      },
    },
    from: (table: string) => new Query(world, table),
    rpc: async (name: string, args: Row = {}) => {
      world.writes.push(`rpc ${name}`);
      const handler = world.rpc[name];
      if (!handler) {
        return { data: null, error: { code: "PGRST202", message: `Could not find the function public.${name}` } };
      }
      return handler(args);
    },
    storage: { from: (bucket: string) => storageFor(world, bucket) },
  };
}

/** Put a file where the browser would have, as the signed-in person. */
export function putObject(world: FakeWorld, path: string, bytes: Buffer, ageMs = 0): void {
  world.buckets["child-uploads"].set(path, {
    bytes,
    createdAt: new Date(Date.now() - ageMs).toISOString(),
  });
}

export function seedChild(world: FakeWorld, over: Row = {}): Row {
  if (!world.tables.users.some((u) => u.id === (over.user_id ?? world.userId))) {
    world.tables.users.push({ id: over.user_id ?? world.userId, email: world.email });
  }
  const child: Row = {
    id: randomUUID(),
    user_id: world.userId,
    nickname: "Learner",
    age: 8,
    kind: "student",
    grade: "3",
    location: "ON-CA",
    curriculum: "ontario",
    learning_needs: [],
    accommodations: [],
    main_concern: null,
    strengths: null,
    weaknesses: null,
    parent_goal: null,
    created_at: new Date().toISOString(),
    ...over,
  };
  world.tables.children.push(child);
  return child;
}
