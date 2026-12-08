import { NextRequest, NextResponse } from "next/server";
import {
  SEARCH_FREE_PASSES,
  SEARCH_GATE_COOKIE,
  gateCookieOptions,
  mintGateToken,
} from "@/lib/search-gate";
import { createSlideChallenge, verifySlideAnswer } from "@/lib/search-slide";

export const dynamic = "force-dynamic";

// 发放一次滑块拼图挑战：母图 + 拼图块 + 签名令牌。
// 缺口位置（答案）只在服务端令牌里，响应体不含答案，前端无法读取。
// ?bg=<当前背景文件名>：换图时尽量避开同一张背景。
export async function GET(req: NextRequest) {
  const bg = req.nextUrl.searchParams.get("bg") || undefined;
  try {
    return NextResponse.json(await createSlideChallenge(bg), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    console.error("[search-captcha] generate failed:", err);
    return NextResponse.json(
      { ok: false, error: "验证码生成失败，请重试" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

// 服务端校验拼图块落点；通过后签发「当前 query 免验证 3 次」的签名 cookie
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as
    | { token?: string; x?: number; y?: number; q?: string }
    | null;
  const token = typeof body?.token === "string" ? body.token : "";
  const x = Number(body?.x);
  const y = Number(body?.y);
  const q = typeof body?.q === "string" ? body.q.trim().slice(0, 500) : "";

  if (!token || !(await verifySlideAnswer(token, x, y))) {
    return NextResponse.json({ ok: false, error: "验证失败，请重新拖动滑块" }, { status: 400 });
  }

  const res = NextResponse.json({ ok: true, remaining: SEARCH_FREE_PASSES });
  res.cookies.set(SEARCH_GATE_COOKIE, await mintGateToken(SEARCH_FREE_PASSES, q), gateCookieOptions());
  return res;
}
