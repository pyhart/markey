import postgres from "postgres";
import { env } from "../env.ts";

const types = { bigint: { to: 20, from: [20], serialize: (x: any) => String(x), parse: (x: string) => Number(x) } };
const base = { types: types as any, onnotice: () => {}, transform: { undefined: null } };
/** Owner connection: migrations, sign-in tables and cross-workspace scheduling only. */
export const owner = postgres(env.DATABASE_OWNER_URL, { ...base, max: Math.min(8, env.DB_MAX) });
/** Restricted connection: every tenant read and write. Row level security applies to it. */
export const appDb = postgres(env.DATABASE_APP_URL, { ...base, max: env.DB_MAX });
export type Tx = postgres.TransactionSql<any>;

/** Runs fn in a transaction that can only see one workspace. */
export function inWorkspace<T>(workspaceId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return appDb.begin(async (tx) => {
    await tx`select set_config('app.workspace_id', ${workspaceId}, true)`;
    return fn(tx as Tx);
  }) as Promise<T>;
}
export const closeDb = () => Promise.all([owner.end({ timeout: 3 }), appDb.end({ timeout: 3 })]);
