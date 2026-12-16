"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import AuthForm from "./AuthForm";

// ─── v1.0.143 全局登录/注册弹层 ───
// 触发：任意处 window.dispatchEvent(new CustomEvent("open-auth-modal"))（如未登录点收藏）。
// 登录/注册成功后 AuthForm 走整页刷新回 nextPath（当前页），登录态由服务端布局重新取。
// 表单内的 useSearchParams 需要 Suspense 边界（与 /login 页同款包装）。

export default function AuthModal({
  siteName,
  logoIcon,
}: {
  siteName?: string;
  logoIcon?: string;
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"login" | "register">("login");
  const [nextPath, setNextPath] = useState("/");

  const openModal = useCallback(() => {
    setMode("login");
    setNextPath(window.location.pathname + window.location.search);
    setOpen(true);
  }, []);

  useEffect(() => {
    const onOpen = () => openModal();
    window.addEventListener("open-auth-modal", onOpen);
    return () => window.removeEventListener("open-auth-modal", onOpen);
  }, [openModal]);

  // Esc 关闭
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // 打开时锁滚动
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[999] flex items-start justify-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm sm:items-center"
      onMouseDown={(e) => {
        // 点遮罩空白关闭（点卡片不冒泡到此）
        if (e.target === e.currentTarget) setOpen(false);
      }}
      role="dialog"
      aria-modal="true"
      aria-label="登录或注册"
    >
      <div className="relative my-6 w-full max-w-[420px]">
        {/* 关闭按钮 */}
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="关闭"
          className="absolute -top-3 -right-3 z-10 flex h-9 w-9 items-center justify-center rounded-full border border-zinc-700 bg-zinc-900 text-zinc-400 shadow-lg transition hover:text-white sm:-top-4 sm:-right-4"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4">
            <path d="M18 6L6 18M6 6l12 12" />
          </svg>
        </button>
        <Suspense fallback={null}>
          <AuthForm mode={mode} siteName={siteName} logoIcon={logoIcon} nextPath={nextPath} onModeChange={setMode} />
        </Suspense>
      </div>
    </div>
  );
}
