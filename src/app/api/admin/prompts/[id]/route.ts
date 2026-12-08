import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { requirePerm, PERMISSIONS, logAdminAction, getClientIp } from "@/lib/rbac";
import { diffFields, withChanges, type AuditChange } from "@/lib/audit-diff";
import { db } from "@/lib/db";
import { syncPromptToMeili, removePromptFromMeili } from "@/lib/meili";
import { detectLang } from "@/lib/langdetect";
import { normalizeEmbed, type MediaItem } from "@/lib/media";
import { getCategorySlugs } from "@/lib/categories";
import { sanitizeRich } from "@/lib/sanitize.server";
import { isHtmlContent, stripHtml, extractFirstImage, makeExcerpt } from "@/lib/rich";

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin();
  if (!admin) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const { user, ok } = await requirePerm(PERMISSIONS.PROMPT_READ);
  if (!user || !ok) return NextResponse.json({ error: "no permission" }, { status: 403 });
  const { id } = await ctx.params;
  const p = await db.prompt.findUnique({
    where: { id: parseInt(id) },
    include: { user: { select: { id: true, username: true } } },
  });
  if (!p) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json(p);
}

const patchSchema = z.object({
  title: z.string().min(2).max(200).optional(),
  type: z.enum(["text", "image", "video", "audio"]).optional(),
  category: z.string().max(50).optional(),
  model: z.string().max(60).nullable().optional(),
  language: z.string().max(10).optional(),
  promptCode: z.string().max(2000).nullable().optional(),
  sourceSite: z.string().max(100).nullable().optional(),
  sourceAuthor: z.string().max(100).nullable().optional(),
  // 统计计数：后台可直接修改
  likeCount: z.number().int().min(0).max(10_000_000).optional(),
  favoriteCount: z.number().int().min(0).max(10_000_000).optional(),
  viewCount: z.number().int().min(0).max(100_000_000).optional(),
  commentCount: z.number().int().min(0).max(10_000_000).optional(),
  // 发布时间：显式传入可修改/清空
  publishedAt: z.string().datetime({ offset: true }).nullable().optional(),
  // 原作品链接：http(s) 绝对地址或站内相对路径；空串视为清空
  sourceUrl: z
    .string()
    .max(500)
    .refine(
      (v) => {
        if (v.startsWith("/")) return true;
        try {
          const u = new URL(v);
          return u.protocol === "http:" || u.protocol === "https:";
        } catch {
          return false;
        }
      },
      "原作品链接必须是 http(s) 地址"
    )
    .nullable()
    .optional()
    .or(z.literal("")),
  tags: z.array(z.string().max(30)).max(8).optional(),
  // 单篇关闭评论
  commentsClosed: z.boolean().optional(),
  description: z.string().max(2000).nullable().optional(),
  content: z.string().min(1).max(100_000).optional(),
  coverUrl: z.string().max(1000).nullable().optional(),
  status: z.enum(["draft", "pending", "published", "rejected"]).optional(),
  featured: z.boolean().optional(),
  hot: z.boolean().optional(),
  rejectReason: z.string().max(500).nullable().optional(),
  media: z
    .array(z.object({
      type: z.enum(["image", "video", "embed"]),
      url: z.string().max(1000).refine((v) => {
        if (v.startsWith("/")) return true;
        try {
          const u = new URL(v);
          return u.protocol === "http:" || u.protocol === "https:";
        } catch {
          return false;
        }
      }, "Invalid url"),
      poster: z.string().max(1000).optional(),
    }))
    // 上限必须覆盖存量数据：库里有 3654 条采集提示词 media 达 13~19 条，
    // 原 .max(12) 会导致这些行在后台一保存就报 "Array must contain at most 12 element(s)"
    .max(50)
    .optional(),
});

// 审计日志「变更前后」字段（正文/媒体体积大，只记是否更新）
const PROMPT_AUDIT_FIELDS = [
  "title",
  "category",
  "status",
  "featured",
  "hot",
  "commentsClosed",
  "coverUrl",
  "sourceUrl",
  "publishedAt",
  "tags",
  "description",
  "language",
  "rejectReason",
] as const;
const PROMPT_FIELD_LABELS: Record<string, string> = {
  title: "标题",
  category: "分类",
  status: "状态",
  featured: "精选",
  hot: "热门",
  commentsClosed: "关闭评论",
  coverUrl: "封面",
  sourceUrl: "原作品链接",
  publishedAt: "发布时间",
  tags: "标签",
  description: "简介",
  language: "语言",
  rejectReason: "驳回原因",
};

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin();
  if (!admin) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const { user, ok } = await requirePerm(PERMISSIONS.PROMPT_WRITE);
  if (!user || !ok) return NextResponse.json({ error: "no permission" }, { status: 403 });

  const { id } = await ctx.params;
  const pid = parseInt(id);
  const existing = await db.prompt.findUnique({ where: { id: pid } });
  if (!existing) return NextResponse.json({ error: "not found" }, { status: 404 });

  const parsed = patchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "bad params" }, { status: 400 });
  }
  const d: any = { ...parsed.data };
  // 空字符串视为清空原作品链接
  if ("sourceUrl" in d) d.sourceUrl = (d.sourceUrl || "").trim() || null;
  if (d.category) {
    const slugs = await getCategorySlugs();
    if (!slugs.includes(d.category)) d.category = existing.category;
  }
  if (d.media) {
    d.media = (d.media as MediaItem[])
      .map((m) => (m.type === "embed" ? normalizeEmbed(m.url) ?? m : m))
      .filter(Boolean);
  }
  if (typeof d.content === "string") {
    d.content = isHtmlContent(d.content) ? sanitizeRich(d.content) : d.content.trim();
  }
  // 封面：显式值优先；未提供但内容变更时，从内容首图/媒体库自动提取
  const effectiveContent = d.content || existing.content;
  if ("coverUrl" in d || "content" in d) {
    d.coverUrl =
      d.coverUrl ||
      extractFirstImage(effectiveContent) ||
      (d.media ? (d.media as MediaItem[]).find((m) => m.type === "image")?.url || null : existing.coverUrl);
  }
  // 仅当本次提交显式清空简介且带内容时自动提取；未提交简介则保持原值
  if ((d.description === "" || d.description === null) && "content" in d) {
    d.description = makeExcerpt(effectiveContent) || existing.description;
  } else if (d.description === null || d.description === undefined) {
    delete d.description;
  }
  if (!d.language && (d.content || d.title)) {
    d.language = detectLang(`${d.title || existing.title}\n${stripHtml(effectiveContent)}`);
  }
  // 发布时间：显式传入（含清空）优先；否则首次发布时记录当前时间
  if ("publishedAt" in d) {
    d.publishedAt = d.publishedAt ? new Date(d.publishedAt) : null;
  } else if (d.status === "published" && !existing.publishedAt) {
    d.publishedAt = new Date();
  }

  const updated = await db.prompt.update({ where: { id: pid }, data: d });

  // 审计日志：记录字段级变更前后（此前该接口未写审计日志）
  const changes: AuditChange[] = diffFields(existing, updated, PROMPT_AUDIT_FIELDS, PROMPT_FIELD_LABELS);
  if (typeof d.content === "string") changes.push({ field: "content", label: "正文", before: null, after: "已更新" });
  if (Array.isArray(d.media)) changes.push({ field: "media", label: "媒体", before: null, after: `${d.media.length} 项` });
  await logAdminAction({
    adminId: admin.id,
    action: "update",
    targetType: "prompt",
    targetId: pid,
    detail: withChanges({ title: updated.title, fields: Object.keys(d) }, changes),
    ip: (await getClientIp()) || undefined,
  });

  // 搜索索引同步
  try {
    if (updated.status === "published") await syncPromptToMeili(updated);
    else await removePromptFromMeili(pid);
  } catch (e) {
    console.warn("[meili] admin sync failed:", pid, e);
  }

  return NextResponse.json({ ok: true, status: updated.status });
}

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin();
  if (!admin) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const { user, ok } = await requirePerm(PERMISSIONS.PROMPT_DELETE);
  if (!user || !ok) return NextResponse.json({ error: "no permission" }, { status: 403 });

  const { id } = await ctx.params;
  const pid = parseInt(id);
  await db.prompt.delete({ where: { id: pid } }).catch(() => null);
  try {
    await removePromptFromMeili(pid);
  } catch {}
  return NextResponse.json({ ok: true });
}
