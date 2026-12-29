// What the pages of the developer share: who may open them, what they write down, invitation links and holds.
import type { MiddlewareHandler } from "hono";
import { z } from "zod";
import { owner } from "../db/client.ts";
import { env } from "../env.ts";
import { type Ctx, type Env, fail, ip } from "./http.ts";
import { note } from "./log.ts";
import { isOwner } from "./platform.ts";
import { hmacHex } from "./vault.ts";

export const only: MiddlewareHandler<Env> = async (c, next) => { if (!isOwner(c.get("user") as any)) fail(403, "Only the developer of the platform can do this"); await next(); };
export const PAGE = 50;
export const did = (c: Ctx, action: string, who: { id: string; email: string } | null, detail: object = {}, ws?: string) => note("owner", action, { user: c.get("user").id, ws, ip: ip(c), detail: { ...(who ? { about: who.id, email: who.email } : {}), ...detail } });
export const credits = (ws: any) => owner`coalesce((select sum(total - used) from credit_lots l where l.workspace_id = ${ws} and (ends_at is null or ends_at > now())), 0)::int`;
/** The link of an invitation can be shown again at any time, because it follows from its number and the secret of the server. */
export const inviteToken = (i: string) => hmacHex(env.AUTH_SECRET, `invite:${i}`);
export const inviteUrl = (i: string) => `${env.APP_URL}/invite/${inviteToken(i)}`;
export const holdBody = z.object({ level: z.enum(["view", "none"]).default("none"), hours: z.number().int().min(1).max(24 * 366).nullish(), reason: z.string().trim().max(500).default("") });
export const until = (h?: number | null) => (h ? new Date(Date.now() + h * 3_600_000) : null);
