import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSharedRedis, redisEnabled } from "@/lib/redis";
import { APP_VERSION } from "@/lib/version";

// 容器 HEALTHCHECK / 切流前置探针：只做轻量存活检查，不查业务表、不带缓存。
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const TIMEOUT_MS = 2_000;

function withTimeout<T>(p: Promise<T>, label: string): Promise<T | "timeout"> {
  return Promise.race([
    p,
    new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), TIMEOUT_MS)),
  ]);
}

async function checkDb(): Promise<"ok" | "error" | "timeout"> {
  try {
    const r = await withTimeout(db.$queryRaw`SELECT 1`, "db");
    return r === "timeout" ? "timeout" : "ok";
  } catch {
    return "error";
  }
}

async function checkRedis(): Promise<"ok" | "error" | "timeout" | "disabled"> {
  if (!redisEnabled()) return "disabled";
  const client = getSharedRedis();
  if (!client) return "error";
  try {
    const r = await withTimeout(client.ping(), "redis");
    return r === "timeout" ? "timeout" : r === "PONG" ? "ok" : "error";
  } catch {
    return "error";
  }
}

export async function GET() {
  const [dbState, redisState] = await Promise.all([checkDb(), checkRedis()]);
  const ok = dbState === "ok" && (redisState === "ok" || redisState === "disabled");
  return NextResponse.json(
    {
      ok,
      version: APP_VERSION,
      db: dbState,
      redis: redisState,
      uptime: Math.round(process.uptime()),
    },
    { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } }
  );
}
