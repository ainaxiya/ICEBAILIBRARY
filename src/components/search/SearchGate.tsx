"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import {
  SEARCH_BAR_BUTTON_CLASS,
  SEARCH_BAR_BUTTON_ICON_CLASS,
  SEARCH_BAR_FORM_CLASS,
  SEARCH_BAR_ICON_CLASS,
  SEARCH_BAR_INPUT_CLASS,
} from "@/lib/search-bar-style";

type Challenge = {
  token: string;
  master: string;
  tile: string;
  width: number;
  height: number;
  tileW: number;
  tileH: number;
  startX: number;
  startY: number;
  bg: string;
};

// ─── 搜索安全验证（滑块拼图）───
// 提交搜索时先向服务端预检（POST /api/search/gate，纯读取不消耗次数）：
//   免验额度还在 → 直接跳转出结果；被拦 → 不跳转，留在本页弹验证码。
// 关闭弹层后再次点击提交会重新预检、重新弹出（不依赖 autoOpen，不会「点了不弹」）。
// 直接访问被拦 URL 时 autoOpen=true 也直接弹层。
// 验证通过后服务端下发「当前 query 免验证 3 次」的签名 cookie，再跳转 / 刷新出结果。
// 答案（缺口位置）只在服务端令牌里，前端只负责把拼图块拖到用户认为对齐的位置。

const THUMB = 48; // 滑块直径（px），用于手柄位置换算

export default function SearchGate({
  initialQ,
  type,
  category,
  placeholder,
  buttonLabel,
  autoOpen = false,
  locale,
  onPass,
  inputRef,
}: {
  initialQ: string;
  type: string;
  category: string;
  placeholder: string;
  buttonLabel: string;
  autoOpen?: boolean;
  locale: "zh" | "en";
  /** 验证通过后的跳转接管（header 场景：由外部决定如何去 /search）；不传则组件自己跳/刷新 */
  onPass?: (kw: string) => void;
  /** 外部需要拿到底部搜索框 input（如 header 移动端聚焦） */
  inputRef?: React.RefObject<HTMLInputElement | null>;
}) {
  const router = useRouter();
  const [q, setQ] = useState(initialQ);
  const [open, setOpen] = useState(autoOpen);
  // 当前弹层绑定的 query：预检被拦时记下用户刚输入的词，验证通过后按它跳转/签发 cookie
  const [gateQ, setGateQ] = useState(initialQ);
  const [mounted, setMounted] = useState(false);
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [ratio, setRatio] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState("");
  // fail = 显示失败文案并定住 1 秒后自动换图；pass = 短暂显示成功再关闭
  const [feedback, setFeedback] = useState<"" | "fail" | "pass">("");
  const feedbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  // 跟手关键：拖动中所有位移都直接写 DOM 样式（不 setState），松手才同步一次状态
  const thumbRef = useRef<HTMLDivElement | null>(null);
  const fillRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const tileRef = useRef<HTMLImageElement | null>(null);
  const draggingRef = useRef(false);
  const ratioRef = useRef(0);

  useEffect(() => setMounted(true), []);
  useEffect(
    () => () => {
      if (feedbackTimer.current) clearTimeout(feedbackTimer.current);
    },
    []
  );

  // 浏览器前进/后退或站内跳转换关键词时，让输入框跟当前结果保持一致
  useEffect(() => setQ(initialQ), [initialQ]);

  // 线上 EdgeOne 只对带 token/crazy_token/locale 的请求不缓存；验证 cookie 不在白名单里，
  // 会命中匿名缓存里的「未验证外壳」。缺 locale 时补写当前语言（值等于当前显示语言，不改界面），
  // 让带验证 cookie 的后续请求绕开 CDN 缓存，拿到服务端实时结果。
  useEffect(() => {
    if (/(?:^|;\s*)locale=/.test(document.cookie)) return;
    document.cookie = `locale=${locale}; path=/; max-age=31536000; samesite=lax`;
  }, [locale]);

  const loadChallenge = useCallback(async (excludeBg?: string) => {
    setChallenge(null);
    setRatio(0);
    ratioRef.current = 0;
    setError("");
    setFeedback("");
    try {
      const url = excludeBg ? `/api/search/captcha?bg=${encodeURIComponent(excludeBg)}` : "/api/search/captcha";
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw new Error("bad status");
      const data = (await res.json()) as Challenge;
      if (!data?.token) throw new Error("bad payload");
      setChallenge(data);
    } catch {
      setError("验证码加载失败，请点击重试");
    }
  }, []);

  // 服务端判定需要验证时，进入页面直接弹层（query 变了也要重新绑定并换题）
  useEffect(() => {
    if (!autoOpen) return;
    setGateQ(initialQ);
    setOpen(true);
    void loadChallenge();
  }, [autoOpen, initialQ, loadChallenge]);

  const searchUrl = (kw: string) => {
    const params = new URLSearchParams();
    params.set("q", kw);
    if (type) params.set("type", type);
    if (category) params.set("category", category);
    return `/search?${params.toString()}`;
  };

  const navigate = (kw: string) => {
    router.push(searchUrl(kw));
  };

  // 验证通过：服务端已给该 query 签发免验 cookie。
  // onPass（header）交给外部跳转；站内则同 query 刷新当前页出结果、换 query 跳新地址。
  const finish = (kw: string) => {
    if (onPass) {
      onPass(kw);
      return;
    }
    const curQ =
      window.location.pathname === "/search"
        ? new URLSearchParams(window.location.search).get("q")
        : null;
    if (curQ === kw) router.refresh();
    else router.push(searchUrl(kw));
  };

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (open) return;
    const kw = q.trim();
    if (!kw) {
      router.push("/search");
      return;
    }
    // 先预检再决定：被拦不跳转、就地弹验证码；额度还在才直接出结果。
    // 每次提交都重新预检，所以关掉弹层后再点必然重新弹出。
    void (async () => {
      try {
        const res = await fetch("/api/search/gate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ q: kw }),
          cache: "no-store",
        });
        const data = (await res.json().catch(() => null)) as { allowed?: boolean } | null;
        if (res.ok && data?.allowed === false) {
          setGateQ(kw);
          setOpen(true);
          void loadChallenge();
          return;
        }
      } catch {
        // 预检失败按放行处理：照常跳转，由服务端中间件做最终判定（被拦则落地页 autoOpen 弹层兜底）
      }
      navigate(kw);
    })();
  };

  // 关闭只收起验证层，不改变服务端状态：未验证的请求仍然拿不到结果，无法借此绕过
  const close = () => {
    if (verifying || feedback) return;
    setOpen(false);
    setError("");
  };

  // 弹层打开时锁滚动 + Esc 关闭（关闭只是收起弹层，不影响服务端验证状态）
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, verifying, autoOpen]);

  // 滑块行程 = 轨道内容宽度 − 手柄宽度；用指针相对轨道（扣除边框）左边缘的位移换算，
  // 手柄中心始终与指针重合，避免内边距/边框导致的「指哪不哪」
  const ratioFromX = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return 0;
    const usable = el.clientWidth - THUMB;
    if (usable <= 0) return 0;
    const rect = el.getBoundingClientRect();
    const value = (clientX - rect.left - el.clientLeft - THUMB / 2) / usable;
    return Math.min(1, Math.max(0, value));
  };

  // 拼图块可移动行程（母图坐标）：从起始位置到右边缘
  const travel = challenge ? Math.max(1, challenge.width - challenge.tileW - challenge.startX) : 1;
  const tileXAt = (value: number) => (challenge ? challenge.startX + Math.min(1, Math.max(0, value)) * travel : 0);

  // 只写 DOM 样式，不触发 React 渲染：拖动过程逐帧跟手，位移属性上没有 transition
  const paint = useCallback(
    (value: number) => {
      const clamped = Math.min(1, Math.max(0, value));
      ratioRef.current = clamped;
      const track = trackRef.current;
      const x = clamped * (track ? track.clientWidth - THUMB : 0);
      if (thumbRef.current) thumbRef.current.style.transform = `translate3d(${x}px, -50%, 0)`;
      if (fillRef.current) fillRef.current.style.width = `${x + THUMB / 2}px`;
      const stage = stageRef.current;
      if (tileRef.current && stage && challenge) {
        const left = (tileXAt(clamped) / challenge.width) * stage.clientWidth;
        tileRef.current.style.transform = `translate3d(${left}px, 0, 0)`;
      }
    },
    // tileXAt 依赖 challenge，用 challenge 作为依赖重建
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [challenge]
  );

  // 换图、初次渲染、键盘操作等非拖动来源由状态驱动重绘；拖动中不干预，避免和直接写入打架
  useEffect(() => {
    if (draggingRef.current) return;
    paint(ratio);
  }, [ratio, open, challenge, paint]);

  // 屏幕尺寸变化（手机横竖屏/键盘弹出）时按当前比例重绘，避免拼图块与缺口错位
  useEffect(() => {
    if (!open || !challenge) return;
    const stage = stageRef.current;
    if (!stage) return;
    const ro = new ResizeObserver(() => paint(ratioRef.current));
    ro.observe(stage);
    return () => ro.disconnect();
  }, [open, challenge, paint]);

  const verify = async (value: number) => {
    if (!challenge || verifying || feedback) return;
    setVerifying(true);
    setError("");
    try {
      const res = await fetch("/api/search/captcha", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: challenge.token,
          x: Math.round(tileXAt(value)),
          y: challenge.startY,
          q: gateQ,
        }),
        cache: "no-store",
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (res.ok && data.ok) {
        // 成功也留一个短暂的成功态，避免一闪而过；期间锁定操作
        setFeedback("pass");
        feedbackTimer.current = setTimeout(() => {
          setOpen(false);
          finish(gateQ);
        }, 800);
        return;
      }
      // 失败：定住 1 秒，边框变红，随后自动换一张新图并复位
      setFeedback("fail");
      feedbackTimer.current = setTimeout(() => {
        void loadChallenge(challenge.bg);
      }, 1000);
    } catch {
      setError("网络异常，请重试");
    } finally {
      setVerifying(false);
    }
  };

  const refresh = () => {
    if (verifying || feedback) return;
    void loadChallenge(challenge?.bg);
  };

  return (
    <>
      <form action="/search" method="GET" onSubmit={onSubmit} className={SEARCH_BAR_FORM_CLASS}>
        {type && <input type="hidden" name="type" value={type} />}
        {category && <input type="hidden" name="category" value={category} />}
        <svg
          viewBox="0 0 24 24"
          className={SEARCH_BAR_ICON_CLASS}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <circle cx="11" cy="11" r="7" />
          <path d="m21 21-4.3-4.3" />
        </svg>
        <input
          ref={inputRef}
          name="q"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={placeholder}
          aria-label={buttonLabel}
          className={SEARCH_BAR_INPUT_CLASS}
        />
        <button type="submit" className={SEARCH_BAR_BUTTON_CLASS}>
          {buttonLabel}
          <svg
            viewBox="0 0 24 24"
            className={SEARCH_BAR_BUTTON_ICON_CLASS}
            fill="none"
            stroke="currentColor"
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
        </button>
      </form>

      {open && mounted
        ? createPortal(
            <div
              className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
              role="dialog"
              aria-modal="true"
              aria-label="冰山安全验证"
            >
              <div className="max-h-[calc(100vh-2rem)] w-full max-w-[360px] overflow-y-auto rounded-2xl border border-zinc-700 bg-zinc-900 p-5 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.9)]">
                <div className="relative">
                  <h3 className="text-center text-sm font-medium text-zinc-400">冰山安全验证</h3>
                  <button
                    type="button"
                    onClick={close}
                    disabled={verifying}
                    aria-label="关闭验证"
                    className="absolute -top-2 right-0 flex h-10 w-10 items-center justify-center rounded-full border border-zinc-600 bg-zinc-900/60 text-zinc-300 transition hover:border-emerald-400 hover:bg-zinc-800 hover:text-emerald-200 active:scale-[0.97] disabled:opacity-40"
                  >
                    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round">
                      <path d="M6 6l12 12M18 6 6 18" />
                    </svg>
                  </button>
                </div>
                <p className="mt-2 text-center text-lg font-semibold text-zinc-100">拖动滑块，把拼图移到缺口处</p>

                <div className="relative mt-4 flex justify-center">
                  <div
                    ref={stageRef}
                    className={`relative w-full max-w-[300px] touch-none select-none overflow-hidden rounded-xl border-2 bg-zinc-950 ${
                      feedback === "fail"
                        ? "border-rose-500"
                        : feedback === "pass"
                          ? "border-green-500"
                          : "border-zinc-700"
                    }`}
                  >
                    {challenge ? (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={challenge.master}
                          alt=""
                          draggable={false}
                          className="block w-full select-none"
                        />
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          ref={tileRef}
                          src={challenge.tile}
                          alt=""
                          draggable={false}
                          className="pointer-events-none absolute left-0 top-0 select-none drop-shadow-[0_2px_6px_rgba(0,0,0,0.55)] will-change-transform"
                          style={{
                            width: `${(challenge.tileW / challenge.width) * 100}%`,
                            top: `${(challenge.startY / challenge.height) * 100}%`,
                          }}
                        />
                      </>
                    ) : (
                      <div className="flex aspect-[300/220] w-full items-center justify-center text-xs text-zinc-500">
                        {error ? "加载失败" : "加载中…"}
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-5">
                  <div
                    ref={trackRef}
                    role="slider"
                    tabIndex={0}
                    aria-label="拼图位置"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(ratio * 100)}
                    onPointerDown={(e) => {
                      if (!challenge || verifying || feedback) return;
                      if (e.pointerType === "mouse" && e.button !== 0) return;
                      e.currentTarget.setPointerCapture(e.pointerId);
                      draggingRef.current = true;
                      setDragging(true);
                      const r = ratioFromX(e.clientX);
                      paint(r);
                      setRatio(r);
                    }}
                    onPointerMove={(e) => {
                      // 移动过程零重渲染：只更新 ref 与样式，松手才同步 state
                      if (!draggingRef.current || feedback) return;
                      paint(ratioFromX(e.clientX));
                    }}
                    onPointerUp={(e) => {
                      if (!draggingRef.current || feedback) return;
                      draggingRef.current = false;
                      setDragging(false);
                      const r = ratioFromX(e.clientX);
                      paint(r);
                      setRatio(r);
                      void verify(r);
                    }}
                    onPointerCancel={() => {
                      draggingRef.current = false;
                      setDragging(false);
                      paint(ratio);
                    }}
                    onKeyDown={(e) => {
                      if (feedback) return;
                      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                        e.preventDefault();
                        const step = e.shiftKey ? 0.05 : 0.01;
                        setRatio((v) =>
                          Math.min(1, Math.max(0, v + (e.key === "ArrowRight" ? step : -step)))
                        );
                      } else if (e.key === "Enter") {
                        e.preventDefault();
                        void verify(ratio);
                      }
                    }}
                    className={`group relative h-14 w-full touch-none select-none rounded-full border-2 bg-zinc-800 outline-none ring-emerald-400/40 focus-visible:ring-2 ${
                      feedback === "fail"
                        ? "border-rose-500"
                        : feedback === "pass"
                          ? "border-green-500"
                          : "border-transparent"
                    }`}
                  >
                    <div
                      ref={fillRef}
                      className="pointer-events-none absolute inset-y-0 left-0 rounded-full bg-emerald-500/25"
                      style={{ width: `${THUMB / 2}px` }}
                    />
                    <span
                      className={`pointer-events-none absolute inset-0 flex items-center justify-center pl-10 text-sm transition-opacity ${
                        dragging ? "opacity-0" : "opacity-100"
                      } ${feedback === "fail" ? "text-rose-300/80" : feedback === "pass" ? "text-green-400/90" : "text-zinc-400"}`}
                    >
                      {feedback === "fail" ? "验证失败" : feedback === "pass" ? "验证成功" : "向右拖动滑块完成拼图"}
                    </span>
                    {/* 手柄：外层只负责位移（无 transition，瞬时跟手），内层负责缩放/光环过渡 */}
                    <div
                      ref={thumbRef}
                      className="pointer-events-none absolute left-0 top-1/2 will-change-transform"
                      style={{ transform: "translate3d(0px, -50%, 0)" }}
                    >
                      <div
                        className={`flex h-12 w-12 items-center justify-center rounded-[12px] border bg-zinc-800 text-zinc-200 ${
                          dragging
                            ? "scale-[1.06] border-white/70 shadow-[0_10px_22px_-6px_rgba(0,0,0,0.75),0_0_0_4px_rgba(92,201,249,0.20)] transition-none"
                            : "border-white/35 shadow-[0_6px_16px_-6px_rgba(0,0,0,0.8)] transition-transform duration-150 group-hover:scale-105 group-hover:border-white/60"
                        }`}
                      >
                        <svg
                          viewBox="0 0 24 24"
                          className="h-5 w-5"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth={2.2}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden
                        >
                          <path d="M9 6l6 6-6 6" />
                        </svg>
                      </div>
                    </div>
                  </div>
                </div>

                <div
                  className={`mt-3 flex min-h-[20px] items-center gap-2 ${
                    feedback ? "justify-center text-sm" : "justify-between text-xs"
                  }`}
                >
                  {feedback === "fail" ? (
                    <span className="text-rose-300" aria-live="polite">
                      验证失败 验证码将自动刷新
                    </span>
                  ) : feedback === "pass" ? (
                    <span className="text-green-400" aria-live="polite">
                      验证成功
                    </span>
                  ) : (
                    <span className={error ? "text-rose-300" : "text-zinc-500"} aria-live="polite">
                      {error || (verifying ? "验证中…" : " ")}
                    </span>
                  )}
                  {!feedback && (
                    <button
                      type="button"
                      onClick={refresh}
                      disabled={verifying}
                      aria-label="换一张验证图"
                      className="flex items-center gap-1.5 rounded-full border border-zinc-600 bg-zinc-900/60 px-3.5 py-1.5 text-sm text-zinc-200 transition hover:border-emerald-400 hover:bg-zinc-800 hover:text-emerald-200 active:scale-[0.98] disabled:opacity-40"
                    >
                      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                        <path d="M20 11a8 8 0 1 0-2.34 5.66M20 4v7h-7" />
                      </svg>
                      换图
                    </button>
                  )}
                </div>
              </div>
            </div>,
            document.body
          )
        : null}
    </>
  );
}
