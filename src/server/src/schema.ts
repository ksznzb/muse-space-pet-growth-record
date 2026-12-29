import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const CATEGORIES = [
  "diary",
  "weight",
  "deworm",
  "vaccine",
  "diet",
  "grooming",
  "note",
  "length",
  "medical",
] as const;
export type Category = (typeof CATEGORIES)[number];

// Singleton row (id = 1): the pet's profile, created by the user on first open.
export const profile = sqliteTable("profile", {
  id: integer("id").primaryKey(),
  name: text("name").notNull(),
  breed: text("breed").notNull(),
  color: text("color").notNull(),
  sex: text("sex").notNull(),
  birthday: text("birthday").notNull(), // YYYY-MM-DD, or "" when unknown
  arrivedDate: text("arrived_date").notNull(), // YYYY-MM-DD or ""; companion-day counting starts here
  note: text("note").notNull().default(""),
  // ctx.blobs key of the user-uploaded avatar; null = paw-print placeholder.
  avatarBlobKey: text("avatar_blob_key"),
});

// One table for every record kind; category decides which fields the UI uses.
// weight/length carry value+unit; deworm/vaccine may carry nextDue.
export const records = sqliteTable("records", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  category: text("category", { enum: CATEGORIES }).notNull(),
  date: text("date").notNull(), // YYYY-MM-DD
  title: text("title").notNull().default(""),
  value: real("value"),
  unit: text("unit").notNull().default(""),
  detail: text("detail").notNull().default(""),
  nextDue: text("next_due"), // YYYY-MM-DD or null
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
