"use client";

import { useEffect, useState } from "react";

// ─── 安装向导（v1.0.147，Docker 首次部署）───
// 状态流：检测 installed/dbReady → （可选）初始化数据库 → 创建超级管理员 → 跳转登录
type Status = { installed: boolean; dbReady: boolean } | null;

const cardCls = "rounded-2xl border border-sky-800/40 bg-[#071634]/85 p-6 shadow-[0_24px_70px_-24px_rgba(29,78,216,0.55)] backdrop-blur";
const inputCls =
  "w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-sm text-zinc-100 outline-none focus:border-sky-500";
const primaryBtn =
  "w-full rounded-lg bg-gradient-to-r from-sky-500 to-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:from-sky-400 hover:to-blue-500 disabled:opacity-50";

function Dot({ ok }: { ok: boolean | null }) {
  return (
    <span
      className={`inline-block h-2.5 w-2.5 rounded-full ${ok === null ? "bg-zinc-500" : ok ? "bg-emerald-400" : "bg-red-400"}`}
    />
  );
}

export default function InstallWizard() {
  const [status, setStatus] = useState<Status>(null);
  const [redisOk, setRedisOk] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");

  const load = async () => {
    try {
      const [s, h] = await Promise.all([
        fetch("/api/install").then((r) => r.json()),
        fetch("/api/health").then((r) => r.json()).catch(() => null),
      ]);
      setStatus(s);
      setRedisOk(h ? h.redis === "ok" : null);
      if (s.installed) window.location.replace("/");
    } catch {
      setError("无法获取安装状态，请刷新重试");
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const initDb = async () => {
    setBusy("init");
    setError("");
    setMsg("");
    try {
      const r = await fetch("/api/install", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "init" }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "初始化失败");
      setMsg(d.already ? "数据库已初始化" : "数据库表结构初始化完成 ✓");
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const createAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== password2) {
      setError("两次输入的密码不一致");
      return;
    }
    setBusy("admin");
    setError("");
    setMsg("");
    try {
      const r = await fetch("/api/install", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create-admin", username, password }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "创建失败");
      setMsg("超级管理员创建成功，正在跳转登录…");
      setTimeout(() => window.location.replace("/login"), 800);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  if (!status) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#060f26] text-zinc-400">检测环境中…</div>
    );
  }

  const dbReady = status.dbReady;

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#060f26] px-4 py-10">
      <div className="w-full max-w-[520px]">
        <div className="mb-6 text-center">
          <h1 className="text-2xl font-bold text-white">冰山AI资料库 · 安装向导</h1>
          <p className="mt-2 text-sm text-zinc-400">首次部署（Docker / 全新环境）时完成初始化；已安装的站点会自动跳过本页。</p>
        </div>

        <div className={cardCls}>
          {/* 环境状态 */}
          <div className="mb-5 space-y-2.5 rounded-xl border border-zinc-800 bg-zinc-950/60 p-4 text-sm">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-zinc-300"><Dot ok={dbReady} /> 数据库（DATABASE_URL）</span>
              <span className="text-xs text-zinc-500">{dbReady ? "已连接 · 表结构就绪" : status.installed ? "已连接" : "未初始化"}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-zinc-300"><Dot ok={redisOk} /> Redis</span>
              <span className="text-xs text-zinc-500">{redisOk === null ? "检测中…" : redisOk ? "已连接" : "不可用"}</span>
            </div>
          </div>

          {error && (
            <p className="mb-4 rounded-lg border border-red-800/60 bg-red-950/40 px-3 py-2 text-sm text-red-300">{error}</p>
          )}
          {msg && (
            <p className="mb-4 rounded-lg border border-emerald-800/60 bg-emerald-950/40 px-3 py-2 text-sm text-emerald-300">{msg}</p>
          )}

          {/* 步骤1：初始化数据库 */}
          <div className="mb-5">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-zinc-200">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-sky-500/20 text-xs text-sky-300">1</span>
              初始化数据库
            </div>
            {dbReady ? (
              <p className="pl-7 text-sm text-emerald-400">✓ 表结构已就绪，无需重复初始化</p>
            ) : (
              <div className="pl-7">
                <p className="mb-2 text-xs leading-relaxed text-zinc-500">
                  按 Prisma schema 创建全部数据表（幂等，可安全重复执行）。执行前请确认 .env 中 DATABASE_URL 指向的数据库可访问。
                </p>
                <button type="button" onClick={initDb} disabled={!!busy} className={`${primaryBtn} max-w-xs`}>
                  {busy === "init" ? "初始化中…" : "初始化数据库"}
                </button>
              </div>
            )}
          </div>

          {/* 步骤2：创建管理员 */}
          <div>
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-zinc-200">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-sky-500/20 text-xs text-sky-300">2</span>
              创建超级管理员
            </div>
            {!dbReady ? (
              <p className="pl-7 text-sm text-zinc-500">完成上一步后可创建管理员账号</p>
            ) : (
              <form onSubmit={createAdmin} className="space-y-3 pl-7">
                <div>
                  <label className="mb-1 block text-xs text-zinc-400">管理员用户名</label>
                  <input value={username} onChange={(e) => setUsername(e.target.value)} className={inputCls} placeholder="2-64 个字符" autoComplete="username" />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-400">密码</label>
                  <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputCls} placeholder="至少 6 位" autoComplete="new-password" />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-400">确认密码</label>
                  <input type="password" value={password2} onChange={(e) => setPassword2(e.target.value)} className={inputCls} placeholder="再次输入密码" autoComplete="new-password" />
                </div>
                <button type="submit" disabled={!!busy || !username || !password} className={primaryBtn}>
                  {busy === "admin" ? "创建中…" : "创建管理员并完成安装"}
                </button>
              </form>
            )}
          </div>
        </div>

        <p className="mt-4 text-center text-xs text-zinc-600">
          安装完成后本页自动失效 · 管理入口见页脚 / 后台登录页
        </p>
      </div>
    </div>
  );
}
