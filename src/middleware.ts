import { NextRequest, NextResponse } from "next/server";
import { SITE_URL } from "@/lib/site-config";
import { ADMIN_BASE, ADMIN_DIR } from "@/lib/admin-path";
import {
  SEARCH_GATE_COOKIE,
  evaluateSearch,
  gateCookieOptions,
} from "@/lib/search-gate";

// ─── v0.92：API 网关域名隔离 ───
// 后台「多线路 Base URL」配置的域名即 API 网关域名：
//   /v1/*     → 正常进应用（gateway/auth 再做白名单 + Key 鉴权）
//   其他路径  → 一律返回 JSON 文档指引（不再渲染站内首页/页面）
// 站内主域名（www 等）不受影响。域名列表经 /api/gateway-meta 读取（30s 缓存）。

let hostsCache: { hosts: string[]; at: number } | null = null;
const CACHE_MS = 30_000;

async function gatewayHosts(): Promise<string[]> {
  if (hostsCache && Date.now() - hostsCache.at < CACHE_MS) return hostsCache.hosts;
  try {
    const port = process.env.PORT || "3000";
    const r = await fetch(`http://127.0.0.1:${port}/api/gateway-meta`, { cache: "no-store" });
    const d = (await r.json()) as { hosts?: string[] };
    hostsCache = { hosts: (d.hosts || []).map((h) => h.toLowerCase()), at: Date.now() };
    return hostsCache.hosts;
  } catch {
    // 取不到域名列表时放行（应用层白名单仍兜底），避免误伤站内页面
    return hostsCache?.hosts || [];
  }
}

function normalizeHost(h: string): string {
  return h
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/:\d+$/, "");
}

// ─── 后台入口双向映射（换地址只改 admin-path.ts 的 ADMIN_BASE） ───
// 对外地址 ADMIN_BASE/* → rewrite 内部路由目录（浏览器地址不变）；
// 内部目录/* 直接访问 → redirect 到 ADMIN_BASE（隐藏真实路由目录）。
function adminPathRoute(req: NextRequest, path: string): NextResponse | null {
  const internal = `/${ADMIN_DIR}`;
  // 防自映射死循环：ADMIN_BASE 与内部目录同名时不做任何映射
  if (ADMIN_BASE === internal) return null;
  if (path === ADMIN_BASE || path.startsWith(ADMIN_BASE + "/")) {
    const url = req.nextUrl.clone();
    url.pathname = internal + path.slice(ADMIN_BASE.length);
    return NextResponse.rewrite(url);
  }
  if (path === internal || path.startsWith(internal + "/")) {
    const url = req.nextUrl.clone();
    url.pathname = ADMIN_BASE + path.slice(internal.length);
    return NextResponse.redirect(url);
  }
  return null;
}

// ─── 搜索强制验证 ───
// 所有 /search 请求（SSR / RSC / 预取 / 分页 / 筛选 / 直接拼 URL）都先过这里：
// 无有效 cookie 或新 query 次数用尽时，只给页面发 blocked 标记，页面据此不查 Meili、不渲染结果。
async function searchGate(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") || "").trim();
  if (!q) return NextResponse.next();

  const result = await evaluateSearch(req.cookies.get(SEARCH_GATE_COOKIE)?.value, q);

  if (!result.allowed) {
    const headers = new Headers(req.headers);
    headers.set("x-search-gate", "blocked");
    return NextResponse.next({ request: { headers } });
  }

  if (result.nextToken) {
    const res = NextResponse.next();
    res.cookies.set(SEARCH_GATE_COOKIE, result.nextToken, gateCookieOptions());
    return res;
  }

  return NextResponse.next();
}

export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  if (path.startsWith("/v1")) return NextResponse.next();
  if (path === "/api/gateway-meta") return NextResponse.next();

  const host = normalizeHost(req.headers.get("x-forwarded-host") || req.headers.get("host") || "");
  if (!host) return NextResponse.next();

  const hosts = await gatewayHosts();
  if (!hosts.includes(host)) {
    // 后台入口映射只在站内主域名生效（API 网关域名不暴露后台）
    const adminRes = adminPathRoute(req, path);
    if (adminRes) return adminRes;
    if (path === "/search") return await searchGate(req);
    return NextResponse.next();
  }

  // API 网关域名的非 /v1 路径：返回文档指引 JSON
  const site = SITE_URL;
  return NextResponse.json(
    {
      message: `The API documentation for this site can be found at the following URL: \`${site}/api-docs\``,
    },
    { status: 200 }
  );
}

export const config = {
  matcher: ["/((?!_next/|favicon.ico|robots.txt|sitemap.xml|sitemap-.*.xml).*)"],
};
