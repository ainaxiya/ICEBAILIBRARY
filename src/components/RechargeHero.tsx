"use client";

import Link from "next/link";
import { useLocale, translate as t } from "@/lib/i18n-client";

// 与「积分不足」页同款设计素材（冰山背景 / AI 少女人物插画 / 金币）
const ASSET = "/site-assets/points-page";

// ─── 充值中心 Hero：独立充值页(/recharge) 与会员中心「充值中心」Tab 共用 ───
// title 缺省 = i18n「积分充值」；会员中心传「充值中心」。
// next = 返回原页面链接（独立页有 ?next 时显示；会员中心 Tab 不传，隐藏）。
export default function RechargeHero({
  balance,
  title,
  next = null,
}: {
  balance: number;
  title?: string;
  next?: string | null;
}) {
  const locale = useLocale();
  const heading = title || t(locale, "recharge.title");

  return (
    <section className="glow-line-sky relative isolate overflow-hidden rounded-[28px] border border-[rgba(56,189,248,0.22)] bg-[#071031]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={`${ASSET}/beijingtu.webp`}
        alt=""
        aria-hidden
        className="pointer-events-none absolute inset-0 h-full w-full scale-[1.3] object-cover object-center opacity-75"
      />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#050b24]/55 via-[#061033]/45 to-[#061033]/80" />

      <div className="relative flex flex-col md:flex-row md:items-stretch">
        {/* AI 少女人物插画：左缘出血裁切 */}
        <div className="md:w-[42%] md:shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`${ASSET}/lihuahua.webp`}
            alt=""
            aria-hidden
            className="block w-[120%] max-w-none -ml-[10%] md:-ml-[6%] md:w-[104%]"
          />
        </div>

        {/* 主体信息：标题 / 余额 / 小型广告 banner */}
        <div className="relative z-10 flex-1 px-5 pb-6 pt-3 sm:px-8 md:flex md:flex-col md:justify-center md:py-8 md:pl-3 md:pr-10">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center justify-center gap-3 md:justify-start">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`${ASSET}/jinbi.webp`} alt="" aria-hidden className="h-11 w-11 md:h-12 md:w-12" />
              <h1 className="title-gradient text-[30px] font-bold leading-none tracking-wide sm:text-[34px] md:text-[40px]">
                {heading}
              </h1>
            </div>
            {next ? (
              <Link
                href={next}
                className="glow-line-sky inline-flex items-center justify-center rounded-lg border border-[rgba(56,189,248,0.32)] bg-[rgba(56,189,248,0.10)] px-4 py-1.5 text-xs text-royal-200 transition hover:bg-[rgba(56,189,248,0.18)] hover:text-white"
              >
                返回原页面
              </Link>
            ) : null}
          </div>
          <p className="mt-2.5 text-center text-sm leading-6 text-zinc-200 [text-shadow:0_1px_10px_rgba(6,13,42,0.9)] md:text-left md:text-base">
            {t(locale, "recharge.subtitle")}
          </p>

          {/* 当前积分 */}
          <div className="glow-line-sky mt-4 flex items-center gap-3 overflow-hidden rounded-2xl border border-[rgba(56,189,248,0.28)] bg-white/[0.06] px-4 py-3 backdrop-blur-sm">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`${ASSET}/jinbi.webp`} alt="" aria-hidden className="h-7 w-7 shrink-0" />
            <span className="text-xs text-zinc-400">{t(locale, "recharge.balance")}</span>
            <b className="text-2xl font-bold text-white">{Number(balance).toLocaleString()}</b>
          </div>

          {/* 小型广告 banner：充值卖点 + 积分规则入口 */}
          <div className="glow-line-sky mt-3 flex flex-wrap items-center justify-between gap-2 overflow-hidden rounded-xl border border-[rgba(56,189,248,0.28)] bg-gradient-to-r from-[#2b6df6]/25 to-[#38d9f0]/15 px-4 py-2.5">
            <span className="text-xs font-medium leading-5 text-zinc-100 sm:text-[13px]">
              🔥 批量充值更划算：大额充值赠送更多 · 积分长期有效 · 支付秒到账
            </span>
            <Link
              href="/credit-rules"
              className="shrink-0 text-xs font-semibold text-sky-300 underline-offset-4 transition hover:text-white hover:underline"
            >
              积分规则 ›
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
