// One filter language for saved views, segments, email audiences and automation conditions.
export type Rule = { field: string; op: string; value?: any };
export type Group = { match: "all" | "any"; rules: (Rule | Group)[] };
export const isGroup = (r: Rule | Group): r is Group => "rules" in r;
export type FieldType = "text" | "number" | "date" | "boolean" | "select" | "tags" | "list" | "activity";
export type FieldDef = { key: string; label: string; type: FieldType; options?: string[] };
export const STAGES = ["subscriber", "lead", "qualified", "opportunity", "customer", "former"];
export const CONTACT_FIELDS: FieldDef[] = [
  { key: "first_name", label: "First name", type: "text" }, { key: "last_name", label: "Last name", type: "text" }, { key: "email", label: "Email", type: "text" }, { key: "phone", label: "Phone", type: "text" },
  { key: "job_title", label: "Job title", type: "text" }, { key: "stage", label: "Stage", type: "select", options: STAGES }, { key: "source", label: "Source", type: "text" }, { key: "score", label: "Score", type: "number" },
  { key: "tags", label: "Tags", type: "tags" }, { key: "list", label: "List", type: "list" }, { key: "city", label: "City", type: "text" }, { key: "country", label: "Country", type: "text" }, { key: "language", label: "Language", type: "text" },
  { key: "company", label: "Company name", type: "text" }, { key: "email_consent", label: "Email consent", type: "select", options: ["unknown", "subscribed", "unsubscribed"] }, { key: "message_consent", label: "Message consent", type: "select", options: ["unknown", "subscribed", "unsubscribed"] },
  { key: "created_at", label: "Created", type: "date" }, { key: "last_seen_at", label: "Last seen", type: "date" }, { key: "last_contacted_at", label: "Last contacted", type: "date" },
  { key: "did:email.opened", label: "Opened an email", type: "activity" }, { key: "did:email.clicked", label: "Clicked an email", type: "activity" }, { key: "did:form.submitted", label: "Submitted a form", type: "activity" },
  { key: "did:page.viewed", label: "Visited the website", type: "activity" }, { key: "did:message.received", label: "Sent us a message", type: "activity" }, { key: "did:booking.created", label: "Booked a meeting", type: "activity" }, { key: "did:deal.won", label: "Won deal", type: "activity" },
];
export const OPS: Record<FieldType, { op: string; label: string; needs: "none" | "one" | "many" | "days" }[]> = {
  text: [{ op: "is", label: "is", needs: "one" }, { op: "is_not", label: "is not", needs: "one" }, { op: "contains", label: "contains", needs: "one" }, { op: "not_contains", label: "does not contain", needs: "one" }, { op: "starts", label: "starts with", needs: "one" }, { op: "empty", label: "is empty", needs: "none" }, { op: "not_empty", label: "has a value", needs: "none" }],
  number: [{ op: "eq", label: "equals", needs: "one" }, { op: "gt", label: "is more than", needs: "one" }, { op: "lt", label: "is less than", needs: "one" }, { op: "empty", label: "is empty", needs: "none" }],
  date: [{ op: "within", label: "in the last (days)", needs: "days" }, { op: "older", label: "more than (days) ago", needs: "days" }, { op: "before", label: "before", needs: "one" }, { op: "after", label: "after", needs: "one" }, { op: "empty", label: "is empty", needs: "none" }],
  boolean: [{ op: "true", label: "is yes", needs: "none" }, { op: "false", label: "is no", needs: "none" }],
  select: [{ op: "in", label: "is any of", needs: "many" }, { op: "not_in", label: "is none of", needs: "many" }],
  tags: [{ op: "has_any", label: "has any of", needs: "many" }, { op: "has_all", label: "has all of", needs: "many" }, { op: "has_none", label: "has none of", needs: "many" }],
  list: [{ op: "in", label: "is on", needs: "many" }, { op: "not_in", label: "is not on", needs: "many" }],
  activity: [{ op: "within", label: "in the last (days)", needs: "days" }, { op: "not_within", label: "not in the last (days)", needs: "days" }],
};
