// One list drives the API checks, the role editor and what the interface shows.
export const PERMISSIONS = {
  contacts: ["view", "create", "edit", "delete", "export"],
  deals: ["view", "create", "edit", "delete"],
  email: ["view", "create", "edit", "delete", "send"],
  social: ["view", "create", "edit", "delete", "publish"],
  inbox: ["view", "reply", "assign", "manage"],
  campaigns: ["view", "create", "edit", "delete"],
  automations: ["view", "create", "edit", "delete", "run"],
  content: ["view", "create", "edit", "delete", "publish"],
  money: ["view", "edit", "pay"],
  growth: ["view", "create", "edit", "delete"],
  ads: ["view", "edit"],
  analytics: ["view"],
  ai: ["use", "configure"],
  integrations: ["view", "connect", "manage"],
  approvals: ["decide"],
  workspace: ["settings", "members", "roles", "audit", "api_keys"],
} as const;
type P = typeof PERMISSIONS;
export type Permission = { [K in keyof P]: `${K}.${P[K][number]}` }[keyof P];
export const ALL_PERMISSIONS = Object.entries(PERMISSIONS).flatMap(([m, a]) => a.map((x) => `${m}.${x}`)) as Permission[];
const without = (...no: string[]) => ALL_PERMISSIONS.filter((p) => !no.some((n) => p === n || (n.endsWith(".") && p.startsWith(n))));
export const SYSTEM_ROLES: Record<string, { name: string; permissions: Permission[] }> = {
  admin: { name: "Admin", permissions: ALL_PERMISSIONS },
  manager: { name: "Manager", permissions: without("workspace.", "ai.configure", "integrations.manage").concat(["workspace.audit"]) },
  marketer: { name: "Marketer", permissions: without("workspace.", "ai.configure", "integrations.manage", "integrations.connect", "approvals.", "money.pay", "email.send", "social.publish", "content.publish", "contacts.export", "contacts.delete", "deals.delete", "campaigns.delete") },
  agent: { name: "Support agent", permissions: ["inbox.view", "inbox.reply", "inbox.assign", "contacts.view", "contacts.create", "contacts.edit", "deals.view", "ai.use"] },
  viewer: { name: "Viewer", permissions: ALL_PERMISSIONS.filter((p) => p.endsWith(".view")) },
};
