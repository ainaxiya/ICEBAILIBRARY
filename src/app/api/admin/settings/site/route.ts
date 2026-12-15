import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { saveSetting, DEFAULT_STATS_CODE } from "@/lib/settings";
import { PERMISSIONS, requirePerm, logAdminAction, getClientIp } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const DEFAULT_SITE = {
  siteName: "冰山AI资料库",
  siteNameEn: "Iceberg AI Library",
  siteDescription: "",
  searchKeywords: "",
  footerText: "",
  logoIcon: "",
  favicon: "",
  appIcon: "",
  // 神器·全能提示词优化器（v0.80）
  optimizerApiKey: "",
  optimizerModel: "deepseek-flash",
  optimizerPrompt: "",
  friendLinks: "",
  meiliSyncSeconds: 30,
  // 神器滚动文字播放：每行一条宣传语（前端神器区无缝上下滚动）
  rotatingLines: [] as string[],
  // 全站统计代码：未在库里存过时向后台表单展示当前生效的默认值（51.la）
  statsCode: DEFAULT_STATS_CODE,
};

// GET /api/admin/settings/site
export async function GET() {
  const admin = await requireAdmin();
  if (!admin) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const { user, ok } = await requirePerm(PERMISSIONS.SETTING_READ);
  if (!user || !ok) return NextResponse.json({ error: "no permission" }, { status: 403 });

  const row = await db.siteSetting.findUnique({ where: { key: "site" } });
  let data = { ...DEFAULT_SITE };
  if (row) {
    try {
      data = { ...DEFAULT_SITE, ...JSON.parse(row.value) };
    } catch {}
  }
  return NextResponse.json(data);
}

const siteSchema = z.object({
  siteName: z.string().max(100).optional(),
  siteNameEn: z.string().max(100).optional(),
  siteDescription: z.string().max(2000).optional(),
  searchKeywords: z.string().max(500).optional(),
  footerText: z.string().max(500).optional(),
  logoIcon: z.string().max(500).optional(),
  favicon: z.string().max(500).optional(),
  appIcon: z.string().max(500).optional(),
  // 神器·全能提示词优化器（v0.80）：API Key / 模型 / 技能文档
  optimizerApiKey: z.string().max(500).optional(),
  optimizerModel: z.string().max(100).optional(),
  optimizerPrompt: z.string().max(30000).optional(),
  // 友情链接：每行「名称|URL」，最多 20 条
  friendLinks: z.string().max(8000).optional(),
  // Meilisearch 自动同步间隔（秒）：0 = 关闭自动同步，仅手动重建索引
  meiliSyncSeconds: z.coerce.number().int().min(0).max(86400).optional(),
  // 神器滚动文字播放：数组，每条一条；空数组 = 使用默认六条
  rotatingLines: z.array(z.string().max(200)).max(50).optional(),
  // 全站统计代码（HTML 原样输出）：空串 = 关闭统计
  statsCode: z.string().max(10000).optional(),
});

// PUT /api/admin/settings/site
export async function PUT(req: NextRequest) {
  const admin = await requireAdmin();
  if (!admin) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const { user, ok } = await requirePerm(PERMISSIONS.SETTING_WRITE);
  if (!user || !ok) return NextResponse.json({ error: "no permission" }, { status: 403 });

  const parsed = siteSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "参数错误" }, { status: 400 });
  }

  // 读取现有值合并
  const row = await db.siteSetting.findUnique({ where: { key: "site" } });
  let current = { ...DEFAULT_SITE };
  if (row) {
    try {
      current = { ...DEFAULT_SITE, ...JSON.parse(row.value) };
    } catch {}
  }
  const merged = { ...current, ...parsed.data };

  // 走 saveSetting：落库同时清空设置缓存，前台立即生效
  await saveSetting("site", merged);

  await logAdminAction({
    adminId: admin.id,
    action: "update",
    targetType: "setting",
    detail: JSON.stringify({ section: "site", keys: Object.keys(parsed.data) }),
    ip: await getClientIp(),
  });

  return NextResponse.json({ ok: true, data: merged });
}
