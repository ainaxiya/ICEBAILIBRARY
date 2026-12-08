"use client";

import { useEffect, useRef, useState } from "react";
import { MediaPlayer, MediaProvider } from "@vidstack/react";
import { DefaultVideoLayout, defaultLayoutIcons } from "@vidstack/react/player/layouts/default";
import "@vidstack/react/player/styles/default/theme.css";
import "@vidstack/react/player/styles/default/layouts/video.css";
import "./site-video-player.css";

type Props = {
  src: string;
  poster?: string | null;
  title?: string;
  /** 播放器宽高比，默认 16:9；竖屏素材可传 "9 / 16" */
  aspectRatio?: string;
  className?: string;
};

/** 读取 iOS 底部安全区高度（一次性探测） */
function safeAreaBottom() {
  if (typeof document === "undefined") return 0;
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;bottom:0;padding-bottom:env(safe-area-inset-bottom);visibility:hidden";
  document.body.appendChild(probe);
  const h = probe.offsetHeight;
  probe.remove();
  return h;
}

/**
 * 全站统一视频播放器（Vidstack，本地打包，不走 CDN）。
 * - 站内小窗：点「小窗」把播放器固定到右下角，右上角显示单色 LOGO + icebai.com；
 *   浏览器原生画中画只渲染视频帧、DOM 叠层进不去，所以品牌角标用站内小窗实现。
 * - 原生画中画按钮隐藏，避免出两个口径。
 * - 小窗按钮与进度条同生共死：官方 controls-change 事件（同一 hideDelay 计时器）+ CSS 属性存在性跟随双保险。
 * - 小窗支持拖动（指针事件），位置夹取：顶部让开吸顶栏、手机端底部让开底部导航条。
 */
export default function SiteVideoPlayer({ src, poster, title, aspectRatio = "16 / 9", className = "" }: Props) {
  const [floating, setFloating] = useState(false);
  // 控件条（进度条）显隐：vidstack 官方 controls-change 事件驱动，与进度条同一条 hideDelay 计时器
  const [controlsVisible, setControlsVisible] = useState(false);
  // 小窗拖动后的视口坐标（null = 用 CSS 默认位：右下角）
  const [floatPos, setFloatPos] = useState<{ left: number; top: number } | null>(null);
  const floatRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; sx: number; sy: number; ox: number; oy: number; moved: boolean; minBottom: number } | null>(null);
  // 拖动结束时间戳：300ms 内的 click 视为拖动副作用，吞掉（避免误触发播放器点按暂停）
  const lastDragEnd = useRef(0);

  useEffect(() => {
    if (!floating) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFloating(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [floating]);

  // 每次进入小窗回到 CSS 默认位（手机端默认位已避开底部导航）
  useEffect(() => {
    if (floating) setFloatPos(null);
  }, [floating]);

  // 挂载时同步一次初始显隐：控件的首次 show 可能发生在 React 挂上事件监听之前
  useEffect(() => {
    const controls = floatRef.current?.querySelector(".vds-controls");
    if (controls) setControlsVisible(controls.hasAttribute("data-visible"));
  }, []);

  const onFloatPointerDown = (e: React.PointerEvent) => {
    if (!floating) return;
    const t = e.target as HTMLElement;
    // 控件条（进度条/按钮）与小窗按钮上的按下不启动拖动
    if (t.closest(".vds-controls") || t.closest(".svp-toggle")) return;
    const el = floatRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const mobile = window.innerWidth < 768;
    drag.current = {
      id: e.pointerId,
      sx: e.clientX,
      sy: e.clientY,
      ox: r.left,
      oy: r.top,
      moved: false,
      // 手机端：底部至少留出 底部导航(56) + 安全区 + 8px 余量
      minBottom: mobile ? 64 + safeAreaBottom() : 16,
    };
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // 指针捕获失败时退化为普通事件流
    }
  };

  const onFloatPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (!d.moved && Math.hypot(dx, dy) < 8) return; // 8px 内算点击，不进拖动
    d.moved = true;
    const el = floatRef.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const left = Math.min(Math.max(d.ox + dx, 8), Math.max(8, vw - w - 8));
    const top = Math.min(Math.max(d.oy + dy, 64), Math.max(64, vh - h - d.minBottom));
    setFloatPos({ left, top });
  };

  const endDrag = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    if (d.moved) lastDragEnd.current = Date.now();
    drag.current = null;
    try {
      floatRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // 已释放则忽略
    }
  };

  const onFloatClickCapture = (e: React.MouseEvent) => {
    if (Date.now() - lastDragEnd.current < 300) {
      e.stopPropagation();
      e.preventDefault();
    }
  };

  return (
    <div
      className={`svp-holder ${floating ? "is-floating" : ""} ${className}`}
      style={{ ["--svp-ratio" as string]: aspectRatio }}
    >
      <div
        ref={floatRef}
        className={floating ? "svp-float" : "svp-inner"}
        style={floating && floatPos ? { left: floatPos.left, top: floatPos.top, right: "auto", bottom: "auto" } : undefined}
        onPointerDown={onFloatPointerDown}
        onPointerMove={onFloatPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClickCapture={onFloatClickCapture}
      >
        <MediaPlayer
          src={src}
          poster={poster || undefined}
          title={title || "视频"}
          playsInline
          className="svp-player"
          style={{ aspectRatio }}
          onControlsChange={setControlsVisible}
        >
          <MediaProvider />
          <DefaultVideoLayout icons={defaultLayoutIcons} noAudioGain />
        </MediaPlayer>

        {floating && (
          <div className="svp-watermark" aria-hidden="true">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/site-assets/video-watermark-logo.png" alt="" />
            <span>icebai.com</span>
          </div>
        )}

        <button
          type="button"
          className={controlsVisible ? "svp-toggle" : "svp-toggle svp-toggle-hidden"}
          aria-pressed={floating}
          onClick={() => setFloating((v) => !v)}
          title={floating ? "还原到页面（Esc）" : "小窗播放"}
        >
          {floating ? "还原" : "小窗"}
        </button>
      </div>
    </div>
  );
}
