// ─── 搜索安全验证：服务端签名 cookie（Edge / Node 通用）───
// 通过一次验证后，后续 3 次「新搜索」免验证；第 4 次及以后重新验证。
// 同一 query 的翻页、筛选、后退不消耗次数。
// cookie 由服务端 HMAC 签名并 httpOnly，前端无法通过改 localStorage / 改 cookie 绕过。

export const SEARCH_GATE_COOKIE = "ice_search_gate";
export const SEARCH_FREE_PASSES = 3;

const GATE_TTL_DAYS = 7;

function secret(): string {
  const raw = (process.env.JWT_SECRET || "").trim();
  if (raw) return raw;
  if (process.env.NODE_ENV === "production") {
    throw new Error("[security] JWT_SECRET is required in production");
  }
  return "dev-secret";
}

function toB64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64Url(value: string): Uint8Array<ArrayBuffer> {
  const pad = value.length % 4 ? "=".repeat(4 - (value.length % 4)) : "";
  const bin = atob(value.replace(/-/g, "+").replace(/_/g, "/") + pad);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function sign(body: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  return toB64Url(new Uint8Array(sig));
}

/** 服务端签名负载：验证码挑战令牌与免验证 cookie 共用同一套 HMAC（仅服务端可读写） */
export async function pack(payload: Record<string, unknown>): Promise<string> {
  const body = toB64Url(new TextEncoder().encode(JSON.stringify(payload)));
  return `${body}.${await sign(body)}`;
}

export async function unpack(token: string | undefined | null): Promise<Record<string, unknown> | null> {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret()),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );
    const ok = await crypto.subtle.verify(
      "HMAC",
      key,
      fromB64Url(sig),
      new TextEncoder().encode(body)
    );
    if (!ok) return null;
    const obj = JSON.parse(new TextDecoder().decode(fromB64Url(body)));
    return obj && typeof obj === "object" ? (obj as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export type GateState = { remaining: number; query: string };

/** 读取当前验证状态；无效 / 过期 / 被篡改返回 null */
export async function readGate(token: string | undefined | null): Promise<GateState | null> {
  const p = await unpack(token);
  if (!p || p.t !== "g") return null;
  const exp = Number(p.exp);
  const n = Number(p.n);
  if (!Number.isFinite(exp) || Date.now() > exp) return null;
  if (!Number.isFinite(n) || n < 0) return null;
  return {
    remaining: Math.min(SEARCH_FREE_PASSES, Math.floor(n)),
    query: typeof p.q === "string" ? p.q : "",
  };
}

export function mintGateToken(remaining: number, query: string): Promise<string> {
  return pack({
    t: "g",
    n: remaining,
    q: query,
    exp: Date.now() + GATE_TTL_DAYS * 864e5,
  });
}

/**
 * 判定一次 /search 请求是否放行：
 * - 同一 query（翻页 / 筛选 / 后退）直接放行，不消耗次数
 * - 新 query 且还有次数：消耗 1 次并下发新 cookie
 * - 新 query 且次数为 0 / 无 cookie：拦截
 */
export async function evaluateSearch(
  token: string | undefined | null,
  query: string
): Promise<{ allowed: boolean; remaining: number; nextToken: string | null }> {
  const st = await readGate(token);
  if (st && st.query === query) {
    return { allowed: true, remaining: st.remaining, nextToken: null };
  }
  if (st && st.remaining > 0) {
    const remaining = st.remaining - 1;
    return { allowed: true, remaining, nextToken: await mintGateToken(remaining, query) };
  }
  return { allowed: false, remaining: st ? st.remaining : 0, nextToken: null };
}

export function gateCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: GATE_TTL_DAYS * 86400,
  };
}

