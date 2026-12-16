import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { rateLimit, clientIp } from "@/lib/rate-limit";
import bcrypt from "bcryptjs";

export const dynamic = "force-dynamic";

// ─── 安装向导 API（v1.0.147，Docker 首次部署用）───
// GET  /api/install → { installed, dbReady }
//   installed=true ：已有超级管理员 → 安装完成，页面跳走
//   dbReady=true   ：adminAccount 表存在（数据库已初始化）
// POST { action: "init" }         → 执行 prisma db push 初始化表结构（仅未初始化时）
// POST { action: "create-admin" } → 创建首个超级管理员（仅未安装时）
// 安装完成后所有写操作403 锁死。

async function getInstallState(): Promise<{ installed: boolean; dbReady: boolean }> {
  try {
    const n = await db.adminAccount.count();
    return { installed: n > 0, dbReady: true };
  } catch {
    // 表不存在 / 库连不上 = 未初始化
    return { installed: false, dbReady: false };
  }
}

export async function GET() {
  const state = await getInstallState();
  if (state.installed) return NextResponse.json({ installed: true, dbReady: true });
  return NextResponse.json({ installed: false, dbReady: state.dbReady });
}

export async function POST(req: NextRequest) {
  if (!rateLimit(`install:${clientIp(req)}`, 15, 60_000)) {
    return NextResponse.json({ error: "请求过于频繁" }, { status: 429 });
  }

  const body = (await req.json().catch(() => null)) as Record<string, string> | null;
  const action = body?.action;
  const state = await getInstallState();

  if (action === "init") {
    if (state.installed) return NextResponse.json({ error: "已安装" }, { status: 403 });

    // 1) 目标库检测：DATABASE_URL 指向的库不存在 → 连接 postgres 系统库自动创建
    const rawUrl = (process.env.DATABASE_URL || "").trim();
    if (!rawUrl) return NextResponse.json({ error: "缺少 DATABASE_URL" }, { status: 500 });
    let dbName = "";
    try {
      const { parse } = await import("pg-connection-string");
      const cfg = parse(rawUrl);
      dbName = cfg.database || "";
      if (!cfg.host || !cfg.user || !dbName) throw new Error("连接串缺少 host/user/database");
      const port = cfg.port ? Number(cfg.port) : 5432;

      const { Client, escapeIdentifier } = await import("pg");
      const admin = new Client({
        host: cfg.host,
        port,
        user: cfg.user,
        password: cfg.password || undefined,
        database: "postgres", // 系统库：检测/创建目标库都要从这里连
        connectionTimeoutMillis: 10_000,
      });
      await admin.connect();
      try {
        const r = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
        if (r.rowCount === 0) {
          await admin.query(`CREATE DATABASE ${escapeIdentifier(dbName)}`);
        }
      } finally {
        await admin.end();
      }
    } catch (e) {
      return NextResponse.json({ error: `数据库检测/创建失败：${(e as Error).message.slice(0, 400)}` }, { status: 500 });
    }

    // 2) 表结构初始化：force-reset = 与 schema 同名的表删除重建（干净安装语义）
    const { execFile } = await import("child_process");
    const bin = process.platform === "win32" ? "node_modules/.bin/prisma.cmd" : "node_modules/.bin/prisma";
    try {
      await new Promise<void>((resolve, reject) => {
        execFile(
          bin,
          ["db", "push", "--force-reset", "--skip-generate", "--accept-data-loss"],
          { cwd: process.cwd(), timeout: 120_000, shell: process.platform === "win32" },
          (err, stdout, stderr) => {
            if (err) reject(new Error(stderr || stdout || err.message));
            else resolve();
          }
        );
      });
    } catch (e) {
      return NextResponse.json({ error: `表结构初始化失败：${(e as Error).message.slice(0, 500)}` }, { status: 500 });
    }

    const after = await getInstallState();
    if (!after.dbReady) return NextResponse.json({ error: "初始化后仍未检测到数据表，请检查 DATABASE_URL" }, { status: 500 });
    return NextResponse.json({ ok: true, database: dbName, recreated: true });
  }

  if (action === "create-admin") {
    if (state.installed) return NextResponse.json({ error: "已安装" }, { status: 403 });
    if (!state.dbReady) return NextResponse.json({ error: "请先初始化数据库" }, { status: 400 });

    const username = (body?.username || "").trim();
    const password = body?.password || "";
    if (username.length < 2 || username.length > 64) {
      return NextResponse.json({ error: "用户名需 2-64 个字符" }, { status: 400 });
    }
    if (password.length < 6 || password.length > 128) {
      return NextResponse.json({ error: "密码需 6-128 个字符" }, { status: 400 });
    }

    try {
      const passwordHash = await bcrypt.hash(password, 10);
      await db.adminAccount.create({
        data: { username, nickname: username, passwordHash, isSuper: true, status: "active" },
      });
    } catch (e) {
      // username unique 并发兜底
      return NextResponse.json({ error: `创建失败（用户名可能已存在）：${(e as Error).message.slice(0, 200)}` }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "未知 action" }, { status: 400 });
}
