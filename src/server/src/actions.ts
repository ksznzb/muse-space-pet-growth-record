import { defineAction, z, type ActionsModule } from "@hatch/space-sdk";
import { desc, eq } from "drizzle-orm";
import * as schema from "./schema";

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "日期格式应为 YYYY-MM-DD");
const category = z.enum(schema.CATEGORIES);

const profileFields = z.object({
  name: z.string(),
  breed: z.string(),
  color: z.string(),
  sex: z.string(),
  birthday: z.string(),
  arrivedDate: z.string(),
  note: z.string(),
});

// Response shape adds the resolved avatar URL (null = paw-print placeholder).
const profileShape = profileFields.extend({
  avatarUrl: z.string().nullable(),
});

const recordShape = z.object({
  id: z.number(),
  category,
  date: z.string(),
  title: z.string(),
  value: z.number().nullable(),
  unit: z.string(),
  detail: z.string(),
  nextDue: z.string().nullable(),
});

const recordInput = z.object({
  category,
  date: dateStr,
  title: z.string().trim().max(60).default(""),
  value: z.number().positive().max(1000).nullable().default(null),
  unit: z.string().trim().max(10).default(""),
  detail: z.string().trim().max(2000).default(""),
  nextDue: dateStr.nullable().default(null),
});

export const Actions = {
  getState: defineAction({
    description: "Returns the pet's profile (null before first setup) and every record, newest first.",
    request: z.object({}),
    response: z.object({
      profile: profileShape.nullable(),
      records: z.array(recordShape),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const [prof] = await db.select().from(schema.profile).limit(1);
      const rows = await db
        .select()
        .from(schema.records)
        .orderBy(desc(schema.records.date), desc(schema.records.id));
      return {
        profile: prof
          ? {
              name: prof.name,
              breed: prof.breed,
              color: prof.color,
              sex: prof.sex,
              birthday: prof.birthday,
              arrivedDate: prof.arrivedDate,
              note: prof.note,
              avatarUrl: prof.avatarBlobKey ? await ctx.blobs.getUrl(prof.avatarBlobKey) : null,
            }
          : null,
        records: rows.map((r) => ({
          id: r.id,
          category: r.category,
          date: r.date,
          title: r.title,
          value: r.value,
          unit: r.unit,
          detail: r.detail,
          nextDue: r.nextDue,
        })),
      };
    },
  }),

  addRecord: defineAction({
    description: "Adds one record (weight, deworming, vaccine, diet, grooming, diary, note, length or medical).",
    request: recordInput,
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [inserted] = await db.insert(schema.records).values(args).returning();
      if (!inserted) throw new Error("记录没存上，再试一次");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  updateRecord: defineAction({
    description: "Edits an existing record by id.",
    request: recordInput.extend({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const { id, ...fields } = args;
      await db.update(schema.records).set(fields).where(eq(schema.records.id, id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteRecord: defineAction({
    description: "Deletes one record by id.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.records).where(eq(schema.records.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  updateProfile: defineAction({
    description: "Creates or updates the pet's profile (name, breed, color, sex, birthday, arrival date, note; birthday and arrival date may be left empty).",
    request: profileFields.extend({
      name: z.string().trim().min(1, "名字不能为空").max(30),
      breed: z.string().trim().max(30),
      color: z.string().trim().max(30),
      sex: z.string().trim().max(10),
      birthday: dateStr.or(z.literal("")),
      arrivedDate: dateStr.or(z.literal("")),
      note: z.string().trim().max(200),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .insert(schema.profile)
        .values({ id: 1, ...args })
        .onConflictDoUpdate({ target: schema.profile.id, set: args });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  updateAvatar: defineAction({
    description: "Replaces the pet's avatar with an uploaded photo (base64 image bytes).",
    request: z.object({
      // Client crops/resizes to a small square JPEG before sending; cap ~2 MB.
      dataBase64: z.string().min(1).max(2_800_000),
      mimeType: z.enum(["image/jpeg", "image/png", "image/webp", "image/gif"]),
    }),
    response: z.object({ avatarUrl: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [prof] = await db.select().from(schema.profile).limit(1);
      if (!prof) throw new Error("档案还没建好，先保存一次档案");

      let bytes: Uint8Array;
      try {
        const binary = atob(args.dataBase64);
        bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      } catch {
        throw new Error("这张照片读不出来，换一张试试");
      }
      if (bytes.length === 0) throw new Error("这张照片读不出来，换一张试试");

      const ext = args.mimeType.split("/")[1] ?? "jpg";
      // Unique key per upload so the new avatar never serves from cache.
      const key = `avatar/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;
      await ctx.blobs.put(key, bytes, { contentType: args.mimeType });
      await db.update(schema.profile).set({ avatarBlobKey: key }).where(eq(schema.profile.id, prof.id));
      if (prof.avatarBlobKey) {
        try {
          await ctx.blobs.delete(prof.avatarBlobKey);
        } catch {
          // Old blob cleanup is best-effort; the new avatar is already saved.
        }
      }
      ctx.invalidateQueries();
      return { avatarUrl: await ctx.blobs.getUrl(key) };
    },
  }),

  removeAvatar: defineAction({
    description: "Removes the uploaded avatar, reverting to the paw-print placeholder.",
    request: z.object({}),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const [prof] = await db.select().from(schema.profile).limit(1);
      if (prof?.avatarBlobKey) {
        await db.update(schema.profile).set({ avatarBlobKey: null }).where(eq(schema.profile.id, prof.id));
        try {
          await ctx.blobs.delete(prof.avatarBlobKey);
        } catch {
          // Best-effort cleanup.
        }
        ctx.invalidateQueries();
      }
      return { ok: true };
    },
  }),

} satisfies ActionsModule;
