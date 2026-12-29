import { useMemo, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim, bytesToBase64 } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import {
  BookOpen,
  Bug,
  Cake,
  CalendarClock,
  Camera,
  ChevronLeft,
  Heart,
  Loader2,
  NotebookPen,
  PawPrint,
  Pencil,
  Plus,
  Ruler,
  Scale,
  ShowerHead,
  Stethoscope,
  Syringe,
  Trash2,
  TrendingDown,
  TrendingUp,
  UtensilsCrossed,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";

const FIELDS = actionFields<typeof Actions>();

type State = ApiResponse<typeof api, "getState">;
type PetRecord = State["records"][number];
type Profile = NonNullable<State["profile"]>;
type Category = PetRecord["category"];

const CATEGORIES: Array<{
  key: Category;
  label: string;
  icon: LucideIcon;
  fg: string;
  bg: string;
}> = [
  { key: "diary", label: "日记", icon: BookOpen, fg: "var(--sky)", bg: "var(--sky-bg)" },
  { key: "weight", label: "体重", icon: Scale, fg: "var(--accent-deep)", bg: "var(--surface-alt)" },
  { key: "deworm", label: "驱虫", icon: Bug, fg: "var(--rose)", bg: "var(--rose-bg)" },
  { key: "vaccine", label: "疫苗", icon: Syringe, fg: "var(--accent-deep)", bg: "var(--surface-alt)" },
  { key: "diet", label: "饮食", icon: UtensilsCrossed, fg: "var(--honey)", bg: "var(--honey-bg)" },
  { key: "grooming", label: "洗护", icon: ShowerHead, fg: "var(--violet)", bg: "var(--violet-bg)" },
  { key: "note", label: "记事", icon: NotebookPen, fg: "var(--honey)", bg: "var(--honey-bg)" },
  { key: "length", label: "体长", icon: Ruler, fg: "var(--sky)", bg: "var(--sky-bg)" },
  { key: "medical", label: "病历", icon: Stethoscope, fg: "var(--rose)", bg: "var(--rose-bg)" },
];
const catMeta = (key: Category) => CATEGORIES.find((c) => c.key === key) ?? CATEGORIES[0]!;

// ---------- date helpers (plain calendar dates) ----------
function parseDate(s: string): Date {
  return new Date(`${s}T00:00:00`);
}
function todayStr(): string {
  const now = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}
function diffDays(from: string, to: string): number {
  return Math.round((parseDate(to).getTime() - parseDate(from).getTime()) / 86400000);
}
function ageLabel(birthday: string, on: string): string {
  const b = parseDate(birthday);
  const o = parseDate(on);
  let months = (o.getFullYear() - b.getFullYear()) * 12 + (o.getMonth() - b.getMonth());
  let anchor = new Date(b.getFullYear(), b.getMonth() + months, b.getDate());
  if (anchor > o) {
    months -= 1;
    anchor = new Date(b.getFullYear(), b.getMonth() + months, b.getDate());
  }
  const days = Math.round((o.getTime() - anchor.getTime()) / 86400000);
  const years = Math.floor(months / 12);
  const restMonths = months % 12;
  if (years > 0) return `${years}岁${restMonths > 0 ? `${restMonths}个月` : ""}${days > 0 ? `${days}天` : ""}`;
  if (months > 0) return `${months}个月${days > 0 ? `${days}天` : ""}`;
  return `${days}天`;
}
function addMonths(date: string, n: number): string {
  const d = parseDate(date);
  const out = new Date(d.getFullYear(), d.getMonth() + n, d.getDate());
  const p = (x: number) => String(x).padStart(2, "0");
  return `${out.getFullYear()}-${p(out.getMonth() + 1)}-${p(out.getDate())}`;
}
function monthDay(date: string): string {
  const d = parseDate(date);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}
function fmtValue(v: number): string {
  return String(Math.round(v * 100) / 100);
}
function fmtDelta(d: number): string {
  const r = Math.round(d * 100) / 100;
  if (r === 0) return "持平";
  return `${r > 0 ? "+" : ""}${fmtValue(r)}kg`;
}

// Center-crop the picked photo to a square and shrink it, so a phone photo
// uploads as a small JPEG instead of several megabytes.
async function processAvatarFile(file: File): Promise<{ dataBase64: string; mimeType: "image/jpeg" }> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    bitmap = await createImageBitmap(file);
  }
  const size = 512;
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx2d = canvas.getContext("2d");
  if (!ctx2d) throw new Error("这张照片处理不了，换一张试试");
  ctx2d.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  if (!blob) throw new Error("这张照片处理不了，换一张试试");
  return { dataBase64: bytesToBase64(new Uint8Array(await blob.arrayBuffer())), mimeType: "image/jpeg" };
}

// ---------- small pieces ----------
// The pet's photo, or a paw-print placeholder until the user picks one.
function Avatar({
  url,
  name,
  sizeCls,
  iconSize,
}: {
  url: string | null;
  name: string;
  sizeCls: string;
  iconSize: number;
}) {
  if (url) {
    return (
      <img
        src={url}
        alt={`${name}的头像`}
        className={`${sizeCls} shrink-0 rounded-full object-cover ring-4`}
        style={{ ["--tw-ring-color" as string]: "var(--surface-alt)" }}
      />
    );
  }
  return (
    <span
      role="img"
      aria-label={`${name}还没有头像`}
      className={`${sizeCls} flex shrink-0 items-center justify-center rounded-full ring-4`}
      style={{
        color: "var(--accent-deep)",
        background: "var(--surface-alt)",
        ["--tw-ring-color" as string]: "var(--surface-alt)",
      }}
    >
      <PawPrint size={iconSize} strokeWidth={1.8} />
    </span>
  );
}

function CategoryChip({ category }: { category: Category }) {
  const meta = catMeta(category);
  const Icon = meta.icon;
  return (
    <span
      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium"
      style={{ color: meta.fg, background: meta.bg }}
    >
      <Icon size={13} strokeWidth={2.4} />
      {meta.label}
    </span>
  );
}

function RecordRow({
  record,
  birthday,
  delta,
  onTap,
}: {
  record: PetRecord;
  birthday: string;
  delta?: number | null;
  onTap: () => void;
}) {
  const d = parseDate(record.date);
  const headline =
    record.category === "diary" || record.category === "note"
      ? record.title || record.detail.split("\n")[0] || catMeta(record.category).label
      : record.title || catMeta(record.category).label;
  const sub =
    record.category === "diary" || record.category === "note"
      ? record.title
        ? record.detail
        : record.detail.split("\n").slice(1).join(" ")
      : record.detail;
  return (
    <button
      type="button"
      onClick={onTap}
      aria-label={`编辑${monthDay(record.date)}的${catMeta(record.category).label}记录`}
      className="flex w-full items-stretch gap-3 rounded-[var(--radius)] bg-[var(--surface)] px-4 py-3.5 text-left shadow-[0_1px_3px_rgba(60,70,50,0.07)] active:bg-[var(--surface-alt)]"
    >
      <div className="flex w-20 shrink-0 flex-col items-start gap-1">
        <span className="whitespace-nowrap text-base font-bold leading-tight text-[var(--text)]">{monthDay(record.date)}</span>
        <span className="text-xs text-[var(--dim)]">{d.getFullYear()}年</span>
        <CategoryChip category={record.category} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-base font-semibold text-[var(--text)]">{headline}</p>
        {sub && <p className="mt-0.5 line-clamp-2 text-sm text-[var(--dim)]">{sub}</p>}
        <p className="mt-1 text-xs text-[var(--dim)]">
          {record.date}
          {birthday && ` · ${ageLabel(birthday, record.date)}`}
          {record.nextDue && ` · 下次 ${record.nextDue}`}
        </p>
      </div>
      {record.value != null && (
        <div className="flex shrink-0 flex-col items-end justify-center gap-1">
          <span className="text-lg font-bold text-[var(--text)]">
            {fmtValue(record.value)}
            <span className="ml-0.5 text-sm font-medium text-[var(--dim)]">{record.unit}</span>
          </span>
          {delta != null && (
            <span
              className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-xs font-semibold"
              style={
                delta < 0
                  ? { color: "var(--rose)", background: "var(--rose-bg)" }
                  : { color: "var(--accent-deep)", background: "var(--surface-alt)" }
              }
            >
              {delta > 0 && <TrendingUp size={12} />}
              {delta < 0 && <TrendingDown size={12} />}
              {fmtDelta(delta)}
            </span>
          )}
        </div>
      )}
    </button>
  );
}

function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label="关闭" onClick={onClose} className="absolute inset-0 bg-black/40" />
      <div className="relative max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-[var(--surface)] px-5 pb-safe pt-4 shadow-xl sm:rounded-3xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold text-[var(--text)]">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭表单"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--surface-alt)] text-[var(--dim)]"
          >
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

const inputCls =
  "w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-base text-[var(--text)] outline-none focus:border-[var(--accent)]";
const labelCls = "mb-1.5 block text-sm font-medium text-[var(--dim)]";

// ---------- record form ----------
type SheetState =
  | { kind: "add"; category: Category; lockCategory: boolean }
  | { kind: "edit"; record: PetRecord }
  | { kind: "profile" }
  | null;

const GROOMING_ITEMS = ["洗澡", "剪指甲", "梳毛", "刷牙", "掏耳朵", "剃脚毛"];

function RecordForm({
  sheet,
  onClose,
}: {
  sheet: Extract<SheetState, { kind: "add" | "edit" }>;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const editing = sheet.kind === "edit" ? sheet.record : null;
  const [category, setCategory] = useState<Category>(editing?.category ?? (sheet.kind === "add" ? sheet.category : "diary"));
  const [date, setDate] = useState(editing?.date ?? todayStr());
  const [title, setTitle] = useState(editing?.title ?? "");
  const [value, setValue] = useState(editing?.value != null ? String(editing.value) : "");
  const [detail, setDetail] = useState(editing?.detail ?? "");
  const [nextDue, setNextDue] = useState(editing?.nextDue ?? "");
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["state"] });
  const save = useMutation({
    mutationFn: async () => {
      const payload = {
        category,
        date,
        title: title.trim(),
        value: category === "weight" || category === "length" ? Number(value) : null,
        unit: category === "weight" ? "kg" : category === "length" ? "cm" : "",
        detail: detail.trim(),
        nextDue: (category === "deworm" || category === "vaccine") && nextDue ? nextDue : null,
      };
      return editing ? await api.updateRecord({ id: editing.id, ...payload }) : await api.addRecord(payload);
    },
    onSuccess: () => {
      invalidate();
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "保存失败，再试一次"),
  });
  const remove = useMutation({
    mutationFn: async () => api.deleteRecord({ id: editing!.id }),
    onSuccess: () => {
      invalidate();
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "删除失败，再试一次"),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!date) return setError("选一下日期");
    if ((category === "weight" || category === "length") && !(Number(value) > 0)) {
      return setError(category === "weight" ? "填一下体重（kg）" : "填一下体长（cm）");
    }
    if ((category === "diary" || category === "note") && !title.trim() && !detail.trim()) {
      return setError("写点内容再保存");
    }
    setError("");
    save.mutate();
  };

  const toggleGrooming = (item: string) => {
    const parts = detail.split(/\s+/).filter(Boolean);
    setDetail(parts.includes(item) ? parts.filter((p) => p !== item).join(" ") : [...parts, item].join(" "));
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 pb-4">
      {sheet.kind === "add" && !sheet.lockCategory && (
        <div>
          <span className={labelCls}>记什么</span>
          <div className="grid grid-cols-5 gap-2">
            {CATEGORIES.map((c) => {
              const Icon = c.icon;
              const active = category === c.key;
              return (
                <button
                  key={c.key}
                  type="button"
                  aria-label={`记${c.label}`}
                  aria-pressed={active}
                  onClick={() => setCategory(c.key)}
                  className="flex flex-col items-center gap-1 rounded-xl px-1 py-2.5 text-sm font-medium"
                  style={
                    active
                      ? { color: "var(--on-accent)", background: "var(--accent)" }
                      : { color: c.fg, background: c.bg }
                  }
                >
                  <Icon size={20} strokeWidth={2.2} />
                  {c.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div>
        <label className={labelCls} htmlFor="record-date">日期</label>
        <input {...FIELDS.addRecord.date} id="record-date" type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} />
      </div>

      {(category === "weight" || category === "length") && (
        <div>
          <label className={labelCls} htmlFor="record-value">{category === "weight" ? "体重（kg）" : "体长（cm）"}</label>
          <input
            {...FIELDS.addRecord.value}
            id="record-value"
            type="number"
            inputMode="decimal"
            step="0.01"
            placeholder={category === "weight" ? "比如 5.2" : "比如 80"}
            className={inputCls}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </div>
      )}

      {category === "deworm" && (
        <div>
          <span className={labelCls}>驱虫类型</span>
          <div className="flex gap-2">
            {["内驱", "外驱", "内外同驱"].map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={title === t}
                onClick={() => setTitle(t)}
                className="flex-1 rounded-xl px-3 py-2.5 text-base font-medium"
                style={
                  title === t
                    ? { color: "var(--on-accent)", background: "var(--accent)" }
                    : { color: "var(--text)", background: "var(--surface-alt)" }
                }
              >
                {t}
              </button>
            ))}
          </div>
        </div>
      )}

      {category !== "weight" && category !== "length" && category !== "deworm" && (
        <div>
          <label className={labelCls} htmlFor="record-title">
            {category === "vaccine" ? "疫苗类型" : category === "diet" ? "吃的什么" : category === "medical" ? "病症 / 就诊" : "标题（可不填）"}
          </label>
          <input
            {...FIELDS.addRecord.title}
            id="record-title"
            placeholder={
              category === "vaccine" ? "比如 传染病 / 狂犬病" : category === "diet" ? "比如 主粮 / 罐头 / 零食" : category === "grooming" ? "洗护记录" : ""
            }
            className={inputCls}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
      )}

      {category === "grooming" && (
        <div>
          <span className={labelCls}>做了哪些</span>
          <div className="flex flex-wrap gap-2">
            {GROOMING_ITEMS.map((item) => {
              const active = detail.split(/\s+/).includes(item);
              return (
                <button
                  key={item}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleGrooming(item)}
                  className="rounded-full px-3.5 py-2 text-sm font-medium"
                  style={
                    active
                      ? { color: "var(--on-accent)", background: "var(--accent)" }
                      : { color: "var(--text)", background: "var(--surface-alt)" }
                  }
                >
                  {item}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div>
        <label className={labelCls} htmlFor="record-detail">
          {category === "deworm" || category === "vaccine" ? "用的药 / 品牌" : category === "diary" ? "今天发生了什么" : "备注（可不填）"}
        </label>
        {category === "diary" || category === "note" || category === "medical" ? (
          <textarea
            {...FIELDS.addRecord.detail}
            id="record-detail"
            rows={4}
            className={inputCls}
            value={detail}
            onChange={(e) => setDetail(e.target.value)}
            placeholder={category === "diary" ? "今天发生了什么……" : ""}
          />
        ) : (
          <input
            {...FIELDS.addRecord.detail}
            id="record-detail"
            className={inputCls}
            value={detail}
            onChange={(e) => setDetail(e.target.value)}
            placeholder={category === "diet" ? "份量、爱不爱吃……" : ""}
          />
        )}
      </div>

      {(category === "deworm" || category === "vaccine") && (
        <div>
          <label className={labelCls} htmlFor="record-next-due">下次{catMeta(category).label}日期（到期提醒，可不填）</label>
          <input id="record-next-due" type="date" className={inputCls} value={nextDue} onChange={(e) => setNextDue(e.target.value)} />
        </div>
      )}

      {error && <p role="alert" className="text-sm font-medium" style={{ color: "var(--rose)" }}>{error}</p>}

      <button
        type="submit"
        disabled={save.isPending}
        className="rounded-full py-3 text-base font-bold disabled:opacity-60"
        style={{ color: "var(--on-accent)", background: "var(--accent)" }}
      >
        {save.isPending ? "保存中…" : editing ? "保存修改" : "记好了"}
      </button>

      {editing && (
        <button
          type="button"
          disabled={remove.isPending}
          onClick={() => (confirmDelete ? remove.mutate() : setConfirmDelete(true))}
          className="flex items-center justify-center gap-1.5 rounded-full py-2.5 text-sm font-medium"
          style={{ color: "var(--rose)", background: "var(--rose-bg)" }}
        >
          <Trash2 size={15} />
          {confirmDelete ? "再点一次，确认删除这条记录" : "删除这条记录"}
        </button>
      )}
    </form>
  );
}

function ProfileForm({
  profile,
  onClose,
  onChangeAvatar,
  onRemoveAvatar,
  avatarBusy = false,
  avatarError = "",
}: {
  // null = first-run setup: no profile yet, the user creates their pet's own.
  profile: Profile | null;
  onClose: () => void;
  onChangeAvatar?: () => void;
  onRemoveAvatar?: () => void;
  avatarBusy?: boolean;
  avatarError?: string;
}) {
  const queryClient = useQueryClient();
  const setup = profile === null;
  const [form, setForm] = useState<Omit<Profile, "avatarUrl">>({
    name: profile?.name ?? "",
    breed: profile?.breed ?? "",
    color: profile?.color ?? "",
    sex: profile?.sex ?? "",
    birthday: profile?.birthday ?? "",
    arrivedDate: profile?.arrivedDate ?? todayStr(),
    note: profile?.note ?? "",
  });
  const [error, setError] = useState("");
  // Setup mode only: a photo picked before the profile exists is previewed
  // locally and uploaded right after the profile is created.
  const setupAvatarRef = useRef<HTMLInputElement>(null);
  const [pendingAvatar, setPendingAvatar] = useState<File | null>(null);
  const [pendingPreview, setPendingPreview] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: async () => {
      await api.updateProfile(form);
      if (pendingAvatar) await api.updateAvatar(await processAvatarFile(pendingAvatar));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["state"] });
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "保存失败，再试一次"),
  });
  const field = (key: keyof typeof form, label: string, type = "text", placeholder = "") => (
    <div>
      <label className={labelCls} htmlFor={`profile-${key}`}>{label}</label>
      <input
        id={`profile-${key}`}
        type={type}
        placeholder={placeholder}
        className={inputCls}
        value={form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.value })}
      />
    </div>
  );
  return (
    <form
      className="flex flex-col gap-4 pb-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!form.name.trim()) return setError("先给宠物起个名字");
        setError("");
        save.mutate();
      }}
    >
      <div className="flex items-center gap-4">
        <Avatar
          url={pendingPreview ?? profile?.avatarUrl ?? null}
          name={form.name.trim() || "宠物"}
          sizeCls="h-20 w-20"
          iconSize={36}
        />
        <div className="flex flex-col items-start gap-2">
          <button
            type="button"
            onClick={() => (setup ? setupAvatarRef.current?.click() : onChangeAvatar?.())}
            disabled={avatarBusy || save.isPending}
            className="flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-bold disabled:opacity-60"
            style={{ color: "var(--on-accent)", background: "var(--accent)" }}
          >
            {avatarBusy ? <Loader2 size={15} className="animate-spin" /> : <Camera size={15} />}
            {avatarBusy ? "换头像中…" : setup ? "选一张照片（可不选）" : "更换头像"}
          </button>
          {!setup && profile.avatarUrl && (
            <button
              type="button"
              onClick={onRemoveAvatar}
              disabled={avatarBusy}
              className="rounded-full bg-[var(--surface-alt)] px-4 py-2 text-sm font-medium text-[var(--text)] disabled:opacity-60"
            >
              移除头像
            </button>
          )}
          <p className="text-xs text-[var(--dim)]">从相册选一张，自动裁成方形</p>
          {avatarError && (
            <p role="alert" className="text-sm font-medium" style={{ color: "var(--rose)" }}>{avatarError}</p>
          )}
        </div>
        <input
          ref={setupAvatarRef}
          type="file"
          accept="image/*"
          aria-label="选择宠物照片"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            if (!file.type.startsWith("image/")) {
              setError("选的不是照片，换一张试试");
              return;
            }
            setPendingAvatar(file);
            setPendingPreview(URL.createObjectURL(file));
          }}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        {field("name", "名字", "text", "宠物的名字")}
        {field("sex", "性别（可不填）", "text", "弟弟 / 妹妹")}
        {field("breed", "品种（可不填）", "text", "比如 缅因猫 / 金毛")}
        {field("color", "毛色（可不填）", "text", "毛色花纹")}
        {field("birthday", "生日（可不填）", "date")}
        {field("arrivedDate", "到家日期", "date")}
      </div>
      {field("note", "一句话介绍（可不填）")}
      {error && <p role="alert" className="text-sm font-medium" style={{ color: "var(--rose)" }}>{error}</p>}
      <button
        type="submit"
        disabled={save.isPending}
        className="rounded-full py-3 text-base font-bold disabled:opacity-60"
        style={{ color: "var(--on-accent)", background: "var(--accent)" }}
      >
        {save.isPending ? "保存中…" : setup ? "建好档案，开始记录" : "保存档案"}
      </button>
    </form>
  );
}

// ---------- due-date reminders ----------
function ReminderRow({
  label,
  last,
  suggested,
  suggestionNote,
  onAccept,
  onEdit,
  accepting,
}: {
  label: string;
  last: PetRecord | undefined;
  suggested: string | null;
  suggestionNote: string;
  onAccept: (record: PetRecord, date: string) => void;
  onEdit: (record: PetRecord) => void;
  accepting: boolean;
}) {
  if (!last) {
    return (
      <div className="flex items-center justify-between py-2">
        <span className="text-sm font-medium text-[var(--text)]">{label}</span>
        <span className="text-sm text-[var(--dim)]">还没有记录</span>
      </div>
    );
  }
  const today = todayStr();
  return (
    <div className="py-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-[var(--text)]">
          {label}
          <span className="ml-2 font-normal text-[var(--dim)]">上次 {last.date}</span>
        </span>
        {last.nextDue ? (
          <span
            className="shrink-0 rounded-md px-2 py-0.5 text-xs font-bold"
            style={
              diffDays(today, last.nextDue) < 0
                ? { color: "var(--rose)", background: "var(--rose-bg)" }
                : diffDays(today, last.nextDue) <= 14
                  ? { color: "var(--honey)", background: "var(--honey-bg)" }
                  : { color: "var(--accent-deep)", background: "var(--surface-alt)" }
            }
          >
            {diffDays(today, last.nextDue) < 0
              ? `已过期 ${-diffDays(today, last.nextDue)} 天`
              : diffDays(today, last.nextDue) === 0
                ? "就是今天"
                : `还有 ${diffDays(today, last.nextDue)} 天`}
          </span>
        ) : (
          <span className="shrink-0 text-xs text-[var(--dim)]">未设下次日期</span>
        )}
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        {last.nextDue ? (
          <>
            <span className="text-sm text-[var(--dim)]">下次 {last.nextDue}</span>
            <button type="button" onClick={() => onEdit(last)} className="rounded-full bg-[var(--surface-alt)] px-3 py-1 text-xs font-medium text-[var(--text)]">
              改日期
            </button>
          </>
        ) : suggested ? (
          <>
            <span className="text-sm text-[var(--dim)]">建议 {suggested}（{suggestionNote}）</span>
            <button
              type="button"
              disabled={accepting}
              onClick={() => onAccept(last, suggested)}
              className="rounded-full px-3 py-1 text-xs font-bold disabled:opacity-60"
              style={{ color: "var(--on-accent)", background: "var(--accent)" }}
            >
              就按这个提醒
            </button>
            <button type="button" onClick={() => onEdit(last)} className="rounded-full bg-[var(--surface-alt)] px-3 py-1 text-xs font-medium text-[var(--text)]">
              自己选
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
}

// ---------- weight chart ----------
function WeightChart({ weights }: { weights: PetRecord[] }) {
  const data = [...weights]
    .filter((w) => w.value != null)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((w) => ({ date: monthDay(w.date), kg: w.value as number }));
  if (data.length < 2) return null;
  const values = data.map((d) => d.kg);
  const min = Math.min(...values);
  const max = Math.max(...values);
  return (
    <div className="rounded-[var(--radius)] bg-[var(--surface)] px-2 pb-2 pt-4 shadow-[0_1px_3px_rgba(60,70,50,0.07)]">
      <p className="px-3 text-sm font-semibold text-[var(--text)]">体重走势</p>
      <ResponsiveContainer width="100%" height={210}>
        <LineChart data={data} margin={{ top: 12, right: 16, bottom: 0, left: -14 }}>
          <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="date" tick={{ fontSize: 12, fill: "var(--dim)" }} axisLine={false} tickLine={false} />
          <YAxis
            domain={[Math.floor((min - 0.3) * 10) / 10, Math.ceil((max + 0.3) * 10) / 10]}
            tick={{ fontSize: 12, fill: "var(--dim)" }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v: number) => `${v}`}
          />
          <Tooltip
            formatter={(v) => [`${fmtValue(Number(v))} kg`, "体重"]}
            contentStyle={{
              borderRadius: 12,
              border: "1px solid var(--border)",
              background: "var(--surface)",
              color: "var(--text)",
              fontSize: 13,
            }}
          />
          <Line
            type="monotone"
            dataKey="kg"
            stroke="var(--accent)"
            strokeWidth={2.5}
            dot={{ r: 3.5, fill: "var(--accent)", strokeWidth: 0 }}
            activeDot={{ r: 5 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

// ---------- app ----------
export function App() {
  const queryClient = useQueryClient();
  const state = useQuery({ queryKey: ["state"], queryFn: () => api.getState({}) });
  const [view, setView] = useState<Category | "home">("home");
  const [sheet, setSheet] = useState<SheetState>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState("");

  const uploadAvatar = useMutation({
    mutationFn: async (file: File) => api.updateAvatar(await processAvatarFile(file)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["state"] }),
    onError: (e) => setAvatarError(e instanceof Error ? e.message : "头像没换上，再试一次"),
    onSettled: () => setAvatarBusy(false),
  });
  const removeAvatar = useMutation({
    mutationFn: async () => api.removeAvatar({}),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["state"] }),
    onError: (e) => setAvatarError(e instanceof Error ? e.message : "没恢复成，再试一次"),
    onSettled: () => setAvatarBusy(false),
  });
  const pickAvatar = () => {
    setAvatarError("");
    avatarInputRef.current?.click();
  };
  const onAvatarFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setAvatarError("选的不是照片，换一张试试");
      return;
    }
    setAvatarBusy(true);
    uploadAvatar.mutate(file);
  };

  const acceptSuggestion = useMutation({
    mutationFn: async ({ record, date }: { record: PetRecord; date: string }) =>
      api.updateRecord({
        id: record.id,
        category: record.category,
        date: record.date,
        title: record.title,
        value: record.value,
        unit: record.unit,
        detail: record.detail,
        nextDue: date,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["state"] }),
    onError: () => {},
  });

  const data = state.data;
  const records = useMemo(() => data?.records ?? [], [data]);
  const profile = data?.profile ?? null;

  const weightDelta = useMemo(() => {
    const map = new Map<number, number | null>();
    const asc = records
      .filter((r) => r.category === "weight" && r.value != null)
      .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
    asc.forEach((r, i) => {
      const prev = asc[i - 1];
      map.set(r.id, prev?.value != null && r.value != null ? r.value - prev.value : null);
    });
    return map;
  }, [records]);

  if (state.isPending) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg)]">
        <SafeAreaTopScrim backgroundColor="var(--bg)" />
        <p className="flex items-center gap-2 text-[var(--dim)]">
          <PawPrint size={20} className="animate-pulse" /> 正在打开档案…
        </p>
      </div>
    );
  }
  if (state.error) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[var(--bg)] px-6 text-center">
        <SafeAreaTopScrim backgroundColor="var(--bg)" />
        <PawPrint size={36} className="text-[var(--dim)]" />
        <p className="text-[var(--text)]">档案没打开，网络可能不稳</p>
        <button
          type="button"
          onClick={() => state.refetch()}
          className="rounded-full px-5 py-2.5 font-bold"
          style={{ color: "var(--on-accent)", background: "var(--accent)" }}
        >
          再试一次
        </button>
      </div>
    );
  }
  if (!profile) {
    // First open: nothing is pre-filled — the user creates their pet's profile.
    return (
      <div className="min-h-screen bg-[var(--bg)]">
        <SafeAreaTopScrim backgroundColor="var(--bg)" />
        <main className="mx-auto w-full max-w-lg px-4 pb-10 pt-10">
          <div className="text-center">
            <span
              className="mx-auto flex h-16 w-16 items-center justify-center rounded-full"
              style={{ color: "var(--accent-deep)", background: "var(--surface-alt)" }}
            >
              <PawPrint size={32} strokeWidth={1.8} />
            </span>
            <h1 className="mt-4 text-2xl font-bold text-[var(--text)]">宠物成长记录</h1>
            <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">
              先给你的宠物建个档案，体重、驱虫、疫苗、洗护、日记都记在这里，
              到期还会提醒你。
            </p>
          </div>
          <section aria-label="建宠物档案" className="mt-6 rounded-3xl bg-[var(--surface)] p-5 shadow-[0_1px_3px_rgba(60,70,50,0.07)]">
            <ProfileForm profile={null} onClose={() => {}} />
          </section>
        </main>
      </div>
    );
  }

  const today = todayStr();
  const latestWeight = records.find((r) => r.category === "weight" && r.value != null);
  const latestLength = records.find((r) => r.category === "length" && r.value != null);
  const lastDewormIn = records.find((r) => r.category === "deworm" && r.title.includes("内"));
  const lastDewormOut = records.find((r) => r.category === "deworm" && r.title.includes("外"));
  const lastVaccine = records.find((r) => r.category === "vaccine");
  const viewRecords = view === "home" ? records : records.filter((r) => r.category === view);
  const weights = records.filter((r) => r.category === "weight" && r.value != null);
  const weightValues = weights.map((w) => w.value as number);

  return (
    <div className="min-h-screen bg-[var(--bg)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto w-full max-w-2xl px-4 pb-28">
        {view === "home" ? (
          <>
            {/* category chips */}
            <nav aria-label="记录类目" className="grid grid-cols-5 gap-2 pt-4">
              {CATEGORIES.map((c) => {
                const Icon = c.icon;
                const count = records.filter((r) => r.category === c.key).length;
                return (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => setView(c.key)}
                    aria-label={`看${c.label}记录，共${count}条`}
                    className="relative flex flex-col items-center gap-1 rounded-2xl bg-[var(--surface)] px-1 py-3 shadow-[0_1px_3px_rgba(60,70,50,0.07)] active:bg-[var(--surface-alt)]"
                  >
                    <span className="flex h-9 w-9 items-center justify-center rounded-full" style={{ color: c.fg, background: c.bg }}>
                      <Icon size={19} strokeWidth={2.2} />
                    </span>
                    <span className="text-sm font-medium text-[var(--text)]">{c.label}</span>
                    {count > 0 && <span className="text-xs leading-none text-[var(--dim)]">{count} 条</span>}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setSheet({ kind: "profile" })}
                aria-label={`编辑${profile.name}的档案`}
                className="flex flex-col items-center gap-1 rounded-2xl bg-[var(--surface)] px-1 py-3 shadow-[0_1px_3px_rgba(60,70,50,0.07)] active:bg-[var(--surface-alt)]"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-full" style={{ color: "var(--violet)", background: "var(--violet-bg)" }}>
                  <Pencil size={17} strokeWidth={2.2} />
                </span>
                <span className="text-sm font-medium text-[var(--text)]">档案</span>
                <span className="text-xs leading-none text-[var(--dim)]">编辑</span>
              </button>
            </nav>

            {/* profile header */}
            <section aria-label={`${profile.name}的档案`} className="mt-4 rounded-3xl bg-[var(--surface)] p-5 shadow-[0_1px_3px_rgba(60,70,50,0.07)]">
              <div className="flex items-center gap-4">
                <button
                  type="button"
                  onClick={pickAvatar}
                  disabled={avatarBusy}
                  aria-label={`更换${profile.name}的头像`}
                  className="relative shrink-0 rounded-full disabled:opacity-70"
                >
                  <Avatar url={profile.avatarUrl} name={profile.name} sizeCls="h-24 w-24" iconSize={44} />
                  <span
                    className="absolute bottom-0 right-0 flex h-8 w-8 items-center justify-center rounded-full ring-2"
                    style={{
                      color: "var(--on-accent)",
                      background: "var(--accent)",
                      ["--tw-ring-color" as string]: "var(--surface)",
                    }}
                  >
                    {avatarBusy ? <Loader2 size={16} className="animate-spin" /> : <Camera size={16} />}
                  </span>
                </button>
                <div className="min-w-0">
                  <h1 className="text-2xl font-bold text-[var(--text)]">{profile.name}</h1>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {profile.breed && (
                      <span className="rounded-full px-2.5 py-0.5 text-sm font-semibold" style={{ color: "var(--violet)", background: "var(--violet-bg)" }}>
                        {profile.breed}
                      </span>
                    )}
                    {profile.sex && (
                      <span className="rounded-full px-2.5 py-0.5 text-sm font-semibold" style={{ color: "var(--sky)", background: "var(--sky-bg)" }}>
                        {profile.sex}
                      </span>
                    )}
                    {latestWeight?.value != null && (
                      <span className="rounded-full px-2.5 py-0.5 text-sm font-semibold" style={{ color: "var(--accent-deep)", background: "var(--surface-alt)" }}>
                        {fmtValue(latestWeight.value)}kg
                      </span>
                    )}
                  </div>
                  {profile.note && <p className="mt-2 text-sm text-[var(--dim)]">{profile.note}</p>}
                </div>
              </div>
              {avatarError && sheet?.kind !== "profile" && (
                <p role="alert" className="mt-3 text-sm font-medium" style={{ color: "var(--rose)" }}>{avatarError}</p>
              )}
              <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-[var(--border)] pt-4 text-sm sm:grid-cols-4">
                <div>
                  <dt className="flex items-center gap-1 text-[var(--dim)]"><PawPrint size={14} /> 年龄</dt>
                  <dd className="mt-0.5 text-base font-bold text-[var(--text)]">{profile.birthday ? ageLabel(profile.birthday, today) : "未填"}</dd>
                </div>
                <div>
                  <dt className="flex items-center gap-1 text-[var(--dim)]"><Cake size={14} /> 生日</dt>
                  <dd className="mt-0.5 text-base font-bold text-[var(--text)]">{profile.birthday || "未填"}</dd>
                </div>
                <div>
                  <dt className="flex items-center gap-1 text-[var(--dim)]"><Heart size={14} /> 陪伴</dt>
                  <dd className="mt-0.5 text-base font-bold text-[var(--text)]">{profile.arrivedDate ? `${diffDays(profile.arrivedDate, today)} 天` : "未填"}</dd>
                </div>
                <div>
                  <dt className="flex items-center gap-1 text-[var(--dim)]"><Ruler size={14} /> 体长</dt>
                  <dd className="mt-0.5 text-base font-bold text-[var(--text)]">
                    {latestLength?.value != null ? `${fmtValue(latestLength.value)}cm` : "还没量"}
                  </dd>
                </div>
              </dl>
            </section>

            {/* reminders */}
            <section aria-label="到期提醒" className="mt-4 rounded-3xl bg-[var(--surface)] px-5 py-3 shadow-[0_1px_3px_rgba(60,70,50,0.07)]">
              <h2 className="flex items-center gap-1.5 pt-1 text-base font-bold text-[var(--text)]">
                <CalendarClock size={18} style={{ color: "var(--honey)" }} /> 到期提醒
              </h2>
              <div className="divide-y divide-[var(--border)]">
                <ReminderRow
                  label="内驱"
                  last={lastDewormIn}
                  suggested={lastDewormIn && !lastDewormIn.nextDue ? addMonths(lastDewormIn.date, 3) : null}
                  suggestionNote="上次 + 3 个月"
                  onAccept={(record, date) => acceptSuggestion.mutate({ record, date })}
                  onEdit={(record) => setSheet({ kind: "edit", record })}
                  accepting={acceptSuggestion.isPending}
                />
                <ReminderRow
                  label="外驱"
                  last={lastDewormOut}
                  suggested={lastDewormOut && !lastDewormOut.nextDue ? addMonths(lastDewormOut.date, 1) : null}
                  suggestionNote="上次 + 1 个月"
                  onAccept={(record, date) => acceptSuggestion.mutate({ record, date })}
                  onEdit={(record) => setSheet({ kind: "edit", record })}
                  accepting={acceptSuggestion.isPending}
                />
                <ReminderRow
                  label="疫苗"
                  last={lastVaccine}
                  suggested={lastVaccine && !lastVaccine.nextDue ? addMonths(lastVaccine.date, 12) : null}
                  suggestionNote="上次 + 1 年"
                  onAccept={(record, date) => acceptSuggestion.mutate({ record, date })}
                  onEdit={(record) => setSheet({ kind: "edit", record })}
                  accepting={acceptSuggestion.isPending}
                />
              </div>
            </section>
          </>
        ) : (
          <>
            <header className="flex items-center gap-2 pt-4">
              <button
                type="button"
                onClick={() => setView("home")}
                aria-label="回到首页"
                className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--text)] shadow-[0_1px_3px_rgba(60,70,50,0.07)]"
              >
                <ChevronLeft size={22} />
              </button>
              <h1 className="text-xl font-bold text-[var(--text)]">{catMeta(view).label}记录</h1>
              <span className="text-sm text-[var(--dim)]">共 {viewRecords.length} 条</span>
            </header>

            {view === "weight" && weights.length > 0 && (
              <div className="mt-4 flex flex-col gap-3">
                <div className="grid grid-cols-4 gap-2 text-center">
                  {[
                    { label: "最新", value: latestWeight?.value != null ? `${fmtValue(latestWeight.value)}kg` : "—" },
                    { label: "最高", value: `${fmtValue(Math.max(...weightValues))}kg` },
                    { label: "最低", value: `${fmtValue(Math.min(...weightValues))}kg` },
                    {
                      label: "累计增重",
                      value: fmtDelta((latestWeight?.value ?? 0) - (weights[weights.length - 1]?.value ?? 0)),
                    },
                  ].map((s) => (
                    <div key={s.label} className="rounded-2xl bg-[var(--surface)] px-1 py-3 shadow-[0_1px_3px_rgba(60,70,50,0.07)]">
                      <p className="text-base font-bold text-[var(--text)]">{s.value}</p>
                      <p className="mt-0.5 text-xs text-[var(--dim)]">{s.label}</p>
                    </div>
                  ))}
                </div>
                <WeightChart weights={weights} />
              </div>
            )}
          </>
        )}

        {/* record list */}
        <section aria-label={view === "home" ? "全部记录" : `${catMeta(view as Category).label}列表`} className="mt-4 flex flex-col gap-2.5">
          {view === "home" && <h2 className="px-1 text-base font-bold text-[var(--text)]">成长记录</h2>}
          {viewRecords.length === 0 ? (
            <div className="rounded-[var(--radius)] bg-[var(--surface)] px-5 py-10 text-center shadow-[0_1px_3px_rgba(60,70,50,0.07)]">
              <PawPrint size={32} className="mx-auto text-[var(--dim)]" />
              <p className="mt-3 text-[var(--dim)]">
                {view === "home" ? "还没有记录，点右下角记一笔" : `${catMeta(view as Category).label}还没有记录`}
              </p>
            </div>
          ) : (
            viewRecords.map((r) => (
              <RecordRow
                key={r.id}
                record={r}
                birthday={profile.birthday}
                delta={r.category === "weight" ? weightDelta.get(r.id) : undefined}
                onTap={() => setSheet({ kind: "edit", record: r })}
              />
            ))
          )}
        </section>
      </main>

      {/* floating add button */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-end px-5 pb-safe">
        <button
          type="button"
          onClick={() =>
            view === "home"
              ? setSheet({ kind: "add", category: "diary", lockCategory: false })
              : setSheet({ kind: "add", category: view, lockCategory: true })
          }
          aria-label={view === "home" ? "记一下" : `新增${catMeta(view as Category).label}记录`}
          className="pointer-events-auto mb-5 flex items-center gap-1.5 rounded-full px-6 py-3.5 text-base font-bold shadow-lg active:scale-95"
          style={{ color: "var(--on-accent)", background: "var(--accent)" }}
        >
          <Plus size={20} strokeWidth={2.6} />
          {view === "home" ? "记一下" : "新增记录"}
        </button>
      </div>

      <input
        ref={avatarInputRef}
        type="file"
        accept="image/*"
        aria-label="选择头像照片"
        className="hidden"
        onChange={onAvatarFile}
      />

      {sheet?.kind === "profile" && (
        <Sheet title={`${profile.name}的档案`} onClose={() => setSheet(null)}>
          <ProfileForm
            profile={profile}
            onClose={() => setSheet(null)}
            onChangeAvatar={pickAvatar}
            onRemoveAvatar={() => {
              setAvatarBusy(true);
              removeAvatar.mutate();
            }}
            avatarBusy={avatarBusy}
            avatarError={avatarError}
          />
        </Sheet>
      )}
      {(sheet?.kind === "add" || sheet?.kind === "edit") && (
        <Sheet
          title={
            sheet.kind === "edit"
              ? `编辑${catMeta(sheet.record.category).label}记录`
              : sheet.lockCategory
                ? `新增${catMeta(sheet.category).label}记录`
                : "记一下"
          }
          onClose={() => setSheet(null)}
        >
          <RecordForm sheet={sheet} onClose={() => setSheet(null)} />
        </Sheet>
      )}
    </div>
  );
}
