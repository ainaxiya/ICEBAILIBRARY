import { NextRequest, NextResponse } from "next/server";
import { SEARCH_GATE_COOKIE, evaluateSearch } from "@/lib/search-gate";

export const dynamic = "force-dynamic";

// 搜索提交前预检：这个 query 现在要不要过滑块。
// 纯读取当前 cookie 判定——不消耗免验次数、不下发新 cookie（真正跳转时由中间件结算）。
// 客户端据此决定「直接跳转出结果」还是「留在本页弹验证码」，避免先跳到 /search 才弹层。
// 用 POST 避免 CDN 缓存判定结果（GET ?q= 会被边缘缓存串状态）。
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as { q?: string } | null;
  const q = typeof body?.q === "string" ? body.q.trim().slice(0, 500) : "";
  if (!q) {
    return NextResponse.json({ allowed: true }, { headers: { "Cache-Control": "no-store" } });
  }
  const result = await evaluateSearch(req.cookies.get(SEARCH_GATE_COOKIE)?.value, q);
  return NextResponse.json(
    { allowed: result.allowed },
    { headers: { "Cache-Control": "no-store" } }
  );
}
