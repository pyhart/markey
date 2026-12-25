// Envelope encryption. Each workspace has its own data key, wrapped by MASTER_KEY.
// The workspace id and record id are bound in as associated data, so a ciphertext copied to another row cannot be opened.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "../env.ts";
import { owner } from "../db/client.ts";

const master = Buffer.from(env.MASTER_KEY, "base64");
function seal(key: Buffer, plain: Buffer, aad: string) {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(Buffer.from(aad));
  const body = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([Buffer.from([1]), iv, c.getAuthTag(), body]);
}
function open(key: Buffer, blob: Uint8Array, aad: string) {
  const b = Buffer.from(blob);
  if (b[0] !== 1) throw new Error("Unknown secret format");
  const d = createDecipheriv("aes-256-gcm", key, b.subarray(1, 13));
  d.setAAD(Buffer.from(aad)); d.setAuthTag(b.subarray(13, 29));
  return Buffer.concat([d.update(b.subarray(29)), d.final()]);
}
/** Settings of the platform itself belong to no workspace, so the master key covers them directly. */
export const sealPlatform = (key: string, value: unknown) => seal(master, Buffer.from(JSON.stringify(value)), `platform:${key}`);
export const openPlatform = <T = any>(key: string, blob: Uint8Array): T => JSON.parse(open(master, blob, `platform:${key}`).toString());
export const newWorkspaceKey = (workspaceId: string) => seal(master, randomBytes(32), `dek:${workspaceId}`);
const keys = new Map<string, Buffer>();
async function dataKey(ws: string) {
  let k = keys.get(ws);
  if (!k) {
    const [row] = await owner`select data_key from workspaces where id = ${ws}`;
    if (!row) throw new Error("Workspace not found");
    keys.set(ws, (k = open(master, row.data_key, `dek:${ws}`)));
  }
  return k;
}
export const encryptSecret = async (ws: string, recordId: string, value: unknown) =>
  seal(await dataKey(ws), Buffer.from(JSON.stringify(value)), `${ws}:${recordId}`);
export const decryptSecret = async <T = any>(ws: string, recordId: string, blob: Uint8Array): Promise<T> =>
  JSON.parse(open(await dataKey(ws), blob, `${ws}:${recordId}`).toString());

export const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
export const token = (bytes = 24) => randomBytes(bytes).toString("base64url");
/** Signed, expiring value for links that leave the app (OAuth state, unsubscribe, tracking). */
export function sign(payload: object, purpose: string, ttlSeconds?: number) {
  const body = Buffer.from(JSON.stringify(ttlSeconds ? { ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds } : payload)).toString("base64url");
  return `${body}.${createHmac("sha256", env.AUTH_SECRET).update(`${purpose}.${body}`).digest("base64url").slice(0, 32)}`;
}
export function unsign<T = any>(value: string, purpose: string): T | null {
  const [body, mac] = String(value).split(".");
  if (!body || !mac) return null;
  const want = createHmac("sha256", env.AUTH_SECRET).update(`${purpose}.${body}`).digest("base64url").slice(0, 32);
  if (!safeEqual(mac, want)) return null;
  try { const p = JSON.parse(Buffer.from(body, "base64url").toString()); return p.exp && p.exp < Date.now() / 1000 ? null : p; } catch { return null; }
}
export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
export const hmacHex = (secret: string, body: string | Buffer, alg = "sha256") => createHmac(alg, secret).update(body).digest("hex");
