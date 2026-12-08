"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, translate as t, type DictKey } from "@/lib/i18n-client";
import MessageCenter from "./MessageCenter";
import PasswordChange from "./PasswordChange";
import FavoritesPanel from "./FavoritesPanel";
import ModelsPanel from "./ModelsPanel";
import MemberOverview, { type OverviewData } from "./MemberOverview";
import KeyIntegrationDialog from "./KeyIntegrationDialog";
import ProfileSettings from "./ProfileSettings";
import LogoutButton from "@/components/LogoutButton";
import RechargeClient from "@/components/RechargeClient";
import RechargeHero from "@/components/RechargeHero";
import { assetTypeIcon } from "@/lib/asset-types";

// ─── P4 用户中心：会员中心分区（余额 / 充值记录 / 用量明细 / 我的资产 / 消息·工单 / 我的发布） ───

type Grant = {
  id: number;
  grantType: string;
  total: number;
  remaining: number;
  expiresAt: string | null;
};

type Post = {
  id: number;
  title: string;
  status: string;
  viewCount: number;
  commentCount: number;
  createdAt: string;
  category: string;
  rejectReason: string | null;
  categoryName: string;
};
export type { Post };

export type RechargePack = { packCode: string; priceCents: number; credits: number; bonusCredits: number };

type PayOrderRow = {
  orderNo: string;
  packCode: string;
  credits: number;
  amountCents: number;
  channel: string;
  status: string;
  paidAt: string | null;
  createdAt: string;
};

type UsageRow = {
  id: number;
  createdAt: string;
  feature: string;
  keyName: string | null;
  model: string;
  promptTokens: number;
  outputTokens: number;
  tokens: number;
  credits: number;
  status: string;
};

type AssetRow = {
  id: string;
  assetType: string;
  typeLabel: string;
  fileName: string;
  sizeBytes: number;
  createdAt: string;
  expireAt: string | null;
  daysLeft: number | null;
  expiringSoon: boolean;
  expired: boolean;
  directUrl: string | null;
};

type ApiKeyRow = {
  id: number;
  keyPrefix: string;
  name: string | null;
  status: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  // b2：Key 维度用量（已用积分 / 累计请求）
  usedCredits: number;
  calls: number;
  // b2 硬额度：额度上限（null = 不限额）
  quotaCredits: number | null;
  // b1：模型白名单（空 = 不限制）
  allowedModels: string[];
};

type LedgerRow = {
  id: number;
  changeAmount: number;
  balanceAfter: number;
  reason: string;
  refType: string | null;
  refId: string | number | null;
  source: string;
  createdAt: string;
};

const GRANT_TYPE: Record<string, string> = {
  subscription: "订阅",
  topup: "充值",
  gift: "赠送",
  trial: "试用",
};
const PAY_CHANNEL: Record<string, string> = {
  wechat: "微信支付",
  alipay: "支付宝",
  custom: "自定义",
  stripe: "Stripe",
  crypto: "加密货币",
};
const PAY_STATUS: Record<string, string> = {
  pending: "待支付",
  paid: "已支付",
  failed: "失败",
  closed: "已关闭",
};
const PAY_BADGE: Record<string, string> = {
  pending: "bg-amber-500/15 text-amber-300",
  paid: "bg-emerald-500/15 text-emerald-300",
  failed: "bg-rose-500/15 text-rose-300",
  closed: "bg-zinc-700 text-zinc-400",
};
const LEDGER_REASON: Record<string, string> = {
  grant: "入账",
  consume: "消费",
  refund: "预扣退回",
  admin_adjust: "调账",
};
const USAGE_STATUS: Record<string, string> = {
  success: "成功",
  failed: "失败",
  blocked: "拦截",
};
const USAGE_BADGE: Record<string, string> = {
  success: "bg-emerald-500/15 text-emerald-300",
  failed: "bg-rose-500/15 text-rose-300",
  blocked: "bg-amber-500/15 text-amber-300",
};
const POST_STATUS_BADGE: Record<string, string> = {
  published: "bg-emerald-500/15 text-emerald-300",
  pending: "bg-amber-500/15 text-amber-300",
  rejected: "bg-rose-500/15 text-rose-300",
  draft: "bg-zinc-700 text-zinc-300",
};
const POST_STATUS_TEXT: Record<string, string> = {
  published: "已发布",
  pending: "审核中",
  rejected: "已驳回",
  draft: "草稿",
};

function fmt(d: string | Date | null) {
  if (!d) return "—";
  const x = new Date(d);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())} ${p(x.getHours())}:${p(x.getMinutes())}`;
}

function fmtSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

type TabKey =
  | "overview" | "profile" | "password" | "recharge"
  | "pay" | "ledger"
  | "usage" | "apikeys"
  | "posts" | "assets" | "favorites" | "messages"
  | "models";

// v0.94 单列图标菜单（照设计图）：会员中心/收藏/发布/资产/API/用量/订单/积分/设置/消息/模型
const MENU: { key: TabKey; icon: string; labelKey: DictKey }[] = [
  { key: "overview", icon: "🏠", labelKey: "member.tabOverview" },
  { key: "favorites", icon: "❤️", labelKey: "member.tabFavorites" },
  // 「我的发布」暂时下线（功能保留）：取消注释即恢复；下线期间 ?tab=posts 直连会自动回落到概览
  // { key: "posts", icon: "📝", labelKey: "member.tabPosts" },
  { key: "assets", icon: "🗂️", labelKey: "member.tabAssets" },
  { key: "apikeys", icon: "🔑", labelKey: "member.tabApiKeys" },
  { key: "usage", icon: "📊", labelKey: "member.tabUsage" },
  { key: "recharge", icon: "⚡", labelKey: "member.tabRecharge" },
  { key: "pay", icon: "🧾", labelKey: "member.tabPay" },
  { key: "ledger", icon: "💰", labelKey: "member.tabLedger" },
  { key: "profile", icon: "👤", labelKey: "member.tabProfile" },
  { key: "password", icon: "🔒", labelKey: "member.tabPassword" },
  { key: "messages", icon: "✉️", labelKey: "member.tabMessages" },
  { key: "models", icon: "🤖", labelKey: "member.tabModels" },
];
const ALL_TABS = MENU;

export default function MemberCenter({
  overview,
  posts,
  rechargePacks,
  payChannels,
  initialTab = "overview",
}: {
  overview: OverviewData;
  posts: Post[];
  rechargePacks: RechargePack[];
  payChannels: string[];
  initialTab?: string;
}) {
  const locale = useLocale();
  const initTab: TabKey = ALL_TABS.some((x) => x.key === initialTab)
    ? (initialTab as TabKey)
    : "overview";
  const [tab, setTab] = useState<TabKey>(initTab);
  const router = useRouter();
  const [newTicketSignal, setNewTicketSignal] = useState(0);
  // 消息面板初始分区：概览「网站通知」跳转落到通知 tab，菜单直接进入默认工单 tab
  const [msgSection, setMsgSection] = useState<"tickets" | "notices">("tickets");
  // v0.96 手机端：切换面板后内容区滚动到可视区（菜单/按钮触发）
  const contentRef = useRef<HTMLDivElement>(null);
  const scrollContentIntoView = useCallback(() => {
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      contentRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, []);

  // ── 手机端抽屉导航（仿 ChatGPT）：☰ 翻开 → 主内容右推 3/4 露出左侧菜单；
  //    手指右拖翻开 / 左拖还原（主内容与抽屉内任意位置均可左滑关闭）；
  //    打开时锁背景滚动，拉宽到 PC 自动还原 ──
  const [drawerOpen, setDrawerOpen] = useState(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  // 头像裁剪等弹层打开期间（body[data-crop-open]）屏蔽抽屉手势，防止拖图误触菜单
  const gestureBlocked = () =>
    typeof document !== "undefined" && document.body.dataset.cropOpen === "1";

  // 打开时锁定背景滚动
  useEffect(() => {
    if (drawerOpen) {
      document.body.style.overflow = "hidden";
      return () => {
        document.body.style.overflow = "";
      };
    }
  }, [drawerOpen]);

  // 拉宽到 PC（lg）时自动还原（抽屉只在手机端存在）
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const onChange = () => {
      if (mq.matches) setDrawerOpen(false);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // 顶部导航 / 底部漂浮「会员中心」点击：始终回到会员中心首页（overview）
  useEffect(() => {
    const goHome = () => {
      setTab("overview");
      setDrawerOpen(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
    };
    window.addEventListener("mc:go-home", goHome);
    return () => window.removeEventListener("mc:go-home", goHome);
  }, []);

  // 左右手势：右拖（dx≥60 且横向明显）翻开，左拖还原；垂直拖动不影响（菜单可正常上下滚动）
  const onNavTouchStart = (e: React.TouchEvent) => {
    if (gestureBlocked()) return;
    touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };
  const onNavTouchEnd = (e: React.TouchEvent) => {
    if (gestureBlocked()) {
      touchStartRef.current = null;
      return;
    }
    const s = touchStartRef.current;
    touchStartRef.current = null;
    if (!s) return;
    const dx = e.changedTouches[0].clientX - s.x;
    const dy = e.changedTouches[0].clientY - s.y;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
    if (dx > 0 && !drawerOpen) setDrawerOpen(true);
    else if (dx < 0 && drawerOpen) setDrawerOpen(false);
  };

  const activeLabel = t(locale, MENU.find((x) => x.key === tab)?.labelKey ?? "member.tabOverview");

  // 充值记录
  const [orders, setOrders] = useState<PayOrderRow[] | null>(null);
  const [payPage, setPayPage] = useState(1);
  const [payTotal, setPayTotal] = useState(0);
  const [payLoading, setPayLoading] = useState(false);
  const payPageSize = 10;

  // 积分明细
  type LedgerReason = "all" | "grant" | "consume" | "refund" | "admin_adjust";
  const [ledgerReason, setLedgerReason] = useState<LedgerReason>("all");
  const [ledgerRows, setLedgerRows] = useState<LedgerRow[] | null>(null);
  const [ledgerPage, setLedgerPage] = useState(1);
  const [ledgerTotal, setLedgerTotal] = useState(0);
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const ledgerPageSize = 20;

  // 用量明细
  type UsageView = "list" | "bykey" | "byday" | "bymodel";
  const [usageChannel, setUsageChannel] = useState<"onsite" | "apikey">("onsite");
  const [usageView, setUsageView] = useState<UsageView>("list");
  const [usageRows, setUsageRows] = useState<UsageRow[] | null>(null);
  const [aggRows, setAggRows] = useState<{ keyName?: string; day?: string; modelName?: string; calls: number; tokens: number; credits: number }[] | null>(null);
  const [usagePage, setUsagePage] = useState(1);
  const [usageTotal, setUsageTotal] = useState(0);
  const usagePageSize = 20;

  // 我的资产
  const [assets, setAssets] = useState<AssetRow[] | null>(null);
  const [assetError, setAssetError] = useState("");
  const loadedRef = useRef({ pay: false, ledger: false, usage: false, assets: false, apikeys: false });

  // API Key
  const [apiKeys, setApiKeys] = useState<ApiKeyRow[] | null>(null);
  // b3：Key 行「接入」弹层
  const [integrationKey, setIntegrationKey] = useState<ApiKeyRow | null>(null);
  const [apiKeyError, setApiKeyError] = useState("");
  const [showCreateKey, setShowCreateKey] = useState(false);
  const [keyName, setKeyName] = useState("");
  const [keyExpireDays, setKeyExpireDays] = useState<"0" | "30" | "90" | "365">("0");
  // b2 硬额度：创建时的额度上限（空字符串 = 不限额）
  const [keyQuota, setKeyQuota] = useState("");
  // b1：创建时的模型白名单（逗号/换行分隔，空 = 不限制）
  const [keyModels, setKeyModels] = useState("");
  const [creatingKey, setCreatingKey] = useState(false);
  const [createdKey, setCreatedKey] = useState<string | null>(null);
  const [keyCopied, setKeyCopied] = useState(false);

  const loadPay = useCallback(async (page: number) => {
    setPayLoading(true);
    try {
      const r = await fetch(`/api/member/pay/orders?page=${page}&pageSize=${payPageSize}`);
      const d = await r.json();
      if (r.ok) {
        setOrders(d.orders || []);
        setPayTotal(d.total || 0);
        setPayPage(page);
      }
    } catch {
      // 静默
    } finally {
      setPayLoading(false);
    }
  }, []);

  const loadLedger = useCallback(async (reason: LedgerReason, page: number) => {
    setLedgerLoading(true);
    try {
      const r = await fetch(
        `/api/member/credits/ledger?reason=${reason}&page=${page}&pageSize=${ledgerPageSize}`
      );
      const d = await r.json();
      if (r.ok) {
        setLedgerRows(d.items || []);
        setLedgerTotal(d.total || 0);
        setLedgerPage(page);
      }
    } catch {
      // 静默
    } finally {
      setLedgerLoading(false);
    }
  }, []);

  const loadUsage = useCallback(async (channel: "onsite" | "apikey", view: UsageView, page: number) => {
    try {
      const r = await fetch(
        `/api/member/usage?channel=${channel}&view=${view}&page=${page}`
      );
      const d = await r.json();
      if (r.ok) {
        if (d.view === "list") {
          setUsageRows(d.rows || []);
          setUsageTotal(d.total || 0);
          setAggRows(null);
        } else {
          setAggRows(d.rows || []);
          setUsageRows(null);
        }
        setUsagePage(page);
      }
    } catch {
      // 静默
    }
  }, []);

  const loadAssets = useCallback(async () => {
    try {
      const r = await fetch("/api/member/assets");
      const d = await r.json();
      if (r.ok) setAssets(d.assets || []);
      else setAssetError(d.error || "加载失败");
    } catch {
      setAssetError("加载失败，请稍后重试");
    }
  }, []);

  const loadApiKeys = useCallback(async () => {
    try {
      const r = await fetch("/api/member/keys");
      const d = await r.json();
      if (r.ok) setApiKeys(d.keys || []);
      else setApiKeyError(d.error || t(locale, "apiKeys.loadFailed"));
    } catch {
      setApiKeyError(t(locale, "apiKeys.loadFailed"));
    }
  }, [locale]);

  const createApiKey = useCallback(async () => {
    setCreatingKey(true);
    setApiKeyError("");
    try {
      const days = parseInt(keyExpireDays, 10);
      const body: {
        name?: string;
        expiresAt?: string;
        quotaCredits?: number;
        allowedModels?: string[];
      } = {};
      const name = keyName.trim().slice(0, 50);
      if (name) body.name = name;
      if (days > 0) body.expiresAt = new Date(Date.now() + days * 86400000).toISOString();
      const quotaTrimmed = keyQuota.trim();
      if (quotaTrimmed !== "") {
        const q = Number(quotaTrimmed);
        if (!Number.isInteger(q) || q < 0) {
          setApiKeyError(t(locale, "apiKeys.quotaInvalid"));
          setCreatingKey(false);
          return;
        }
        body.quotaCredits = q;
      }
      const models = keyModels
        .split(/[\n,，]+/)
        .map((m) => m.trim())
        .filter(Boolean);
      if (models.length) body.allowedModels = models;
      const r = await fetch("/api/member/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const d = await r.json();
      if (r.ok) {
        setCreatedKey(d.key);
        setKeyCopied(false);
        setApiKeys(null); // 下次进入重新拉取
        loadedRef.current.apikeys = false;
      } else {
        setApiKeyError(d.error || t(locale, "apiKeys.createFailed"));
      }
    } catch {
      setApiKeyError(t(locale, "apiKeys.createFailed"));
    } finally {
      setCreatingKey(false);
    }
  }, [keyName, keyExpireDays, keyQuota, keyModels, locale]);

  const revokeKey = useCallback(
    async (k: ApiKeyRow) => {
      if (!confirm(t(locale, "apiKeys.revokeConfirm"))) return;
      try {
        const r = await fetch(`/api/member/keys/${k.id}/revoke`, { method: "POST" });
        if (r.ok) loadApiKeys();
        else {
          const d = await r.json();
          setApiKeyError(d.error || t(locale, "apiKeys.loadFailed"));
        }
      } catch {
        setApiKeyError(t(locale, "apiKeys.loadFailed"));
      }
    },
    [loadApiKeys, locale]
  );

  // b2：行内停用 / 启用（不销毁 Key，可随时恢复）
  const toggleKey = useCallback(
    async (k: ApiKeyRow) => {
      const disabling = k.status === "active";
      if (disabling && !confirm(t(locale, "apiKeys.disableConfirm"))) return;
      try {
        const r = await fetch(`/api/member/keys/${k.id}/toggle`, { method: "POST" });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) {
          setApiKeyError(d.error || t(locale, "apiKeys.loadFailed"));
          return;
        }
        setApiKeys((prev) =>
          prev ? prev.map((x) => (x.id === k.id ? { ...x, status: d.status } : x)) : prev
        );
      } catch {
        setApiKeyError(t(locale, "apiKeys.loadFailed"));
      }
    },
    [locale]
  );

  // b2 硬额度：修改单把 Key 的额度上限（留空 = 不限额）
  const editKeyQuota = useCallback(
    async (k: ApiKeyRow) => {
      const input = window.prompt(
        t(locale, "apiKeys.quotaPrompt"),
        k.quotaCredits == null ? "" : String(k.quotaCredits)
      );
      if (input === null) return;
      const trimmed = input.trim();
      let quotaCredits: number | null = null;
      if (trimmed !== "") {
        const n = Number(trimmed);
        if (!Number.isInteger(n) || n < 0) {
          setApiKeyError(t(locale, "apiKeys.quotaInvalid"));
          return;
        }
        quotaCredits = n;
      }
      try {
        const r = await fetch(`/api/member/keys/${k.id}/quota`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ quotaCredits }),
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) {
          setApiKeyError(d.error || t(locale, "apiKeys.quotaFailed"));
          return;
        }
        setApiKeyError("");
        setApiKeys((prev) =>
          prev ? prev.map((x) => (x.id === k.id ? { ...x, quotaCredits: d.quotaCredits } : x)) : prev
        );
      } catch {
        setApiKeyError(t(locale, "apiKeys.quotaFailed"));
      }
    },
    [locale]
  );

  // 切到对应 Tab 时懒加载
  useEffect(() => {
    if (tab === "pay" && !loadedRef.current.pay) {
      loadedRef.current.pay = true;
      loadPay(1);
    }
    if (tab === "ledger" && !loadedRef.current.ledger) {
      loadedRef.current.ledger = true;
      loadLedger("all", 1);
    }
    if (tab === "usage" && !loadedRef.current.usage) {
      loadedRef.current.usage = true;
      loadUsage("onsite", "list", 1);
    }
    if (tab === "apikeys" && !loadedRef.current.apikeys) {
      loadedRef.current.apikeys = true;
      loadApiKeys();
    }
    if (tab === "assets" && !loadedRef.current.assets) {
      loadedRef.current.assets = true;
      loadAssets();
    }
  }, [tab, loadPay, loadLedger, loadUsage, loadAssets, loadApiKeys]);

  const downloadAsset = async (a: AssetRow) => {
    try {
      let url = a.directUrl;
      if (!url) {
        const r = await fetch(`/api/member/assets/${a.id}/download`);
        const d = await r.json();
        if (!r.ok) {
          setAssetError(d.error || "下载失败");
          return;
        }
        url = d.url;
      }
      if (url) window.open(url, "_blank", "noopener");
    } catch {
      setAssetError("下载失败，请稍后重试");
    }
  };

  const deleteAsset = async (a: AssetRow) => {
    if (!confirm(`确定删除「${a.fileName}」？删除后不可恢复，请确认已下载保存。`)) return;
    try {
      const r = await fetch(`/api/member/assets/${a.id}`, { method: "DELETE" });
      if (r.ok) loadAssets();
      else {
        const d = await r.json();
        setAssetError(d.error || "删除失败");
      }
    } catch {
      setAssetError("删除失败，请稍后重试");
    }
  };

  const th = "px-3 py-2.5 text-left text-xs font-medium text-zinc-500";
  const td = "px-3 py-2.5 text-sm text-zinc-300";

  // 用量报表的视图切换项：本站消费报表支持 明细/按日/按模型，KEY 消费报表支持 明细/按Key/按日
  const usageViewOptions: { v: UsageView; label: string }[] =
    usageChannel === "onsite"
      ? [
          { v: "list", label: "明细" },
          { v: "byday", label: "按日" },
          { v: "bymodel", label: "按模型" },
        ]
      : [
          { v: "list", label: "明细" },
          { v: "bykey", label: "按 Key" },
          { v: "byday", label: "按日" },
        ];

  return (
    <div className="mb-8 overflow-x-clip">
      {/* 手机端顶部条：☰ 翻开抽屉菜单（PC 隐藏） */}
      <div className="mc-card mb-4 flex items-center gap-3 px-3 py-2.5 lg:hidden">
        <button
          type="button"
          aria-label="打开会员中心菜单"
          onClick={() => setDrawerOpen(true)}
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-700 text-zinc-300 active:bg-zinc-800"
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
        <span className="text-sm font-medium text-zinc-200">{activeLabel}</span>
      </div>

      <div className="relative">
        {/* 手机端抽屉菜单：主内容右推 3/4 时从左侧露出（fixed 不随主内容位移）
            深蓝不透明底 + 蓝框；上下各预留一个按钮高度 + 刘海/小白条安全区，菜单不被裁切；
            任意位置左滑 / 点按非菜单区域均可关闭 */}
        <nav
          className={`fixed inset-y-0 left-0 z-10 w-[75vw] max-w-xs overflow-y-auto border-r bg-[#1a2a6a] shadow-2xl transition-transform duration-300 lg:hidden ${
            drawerOpen ? "translate-x-0" : "-translate-x-full"
          }`}
          style={{
            borderColor: "#3333c3",
            paddingTop: "calc(env(safe-area-inset-top, 0px) + 60px)",
            paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 60px)",
          }}
          onTouchStart={onNavTouchStart}
          onTouchEnd={onNavTouchEnd}
          onClick={(e) => {
            // 点按非菜单区域（空白处）关闭菜单；菜单按钮自身不触发
            if (!(e.target as HTMLElement).closest("button, a, input")) setDrawerOpen(false);
          }}
        >
          <div className="flex flex-col px-3">
            <div className="px-2 pb-2 text-xs font-medium uppercase tracking-wide text-zinc-400">
              会员中心
            </div>
            <div className="flex flex-col gap-1.5">
              {MENU.map((x) => (
                <button
                  key={x.key}
                  type="button"
                  onClick={() => {
                    // 资料改为会员中心内 Tab（保留左侧菜单，不再跳独立页）
                    if (x.key === "messages") setMsgSection("tickets");
                    setTab(x.key);
                    setDrawerOpen(false);
                  }}
                  className={`mc-menu-item w-full justify-start !py-3.5 !text-base ${tab === x.key ? "active" : ""}`}
                >
                  <span className="text-lg leading-none">{x.icon}</span>
                  <span>{t(locale, x.labelKey)}</span>
                </button>
              ))}
              {/* 退出登录：菜单最后一项（与其他菜单项同风格 emoji 图标） */}
              <LogoutButton className="mc-menu-item w-full justify-start !py-3.5 !text-base" icon="🚪" />
            </div>
          </div>
        </nav>

        {/* 主内容 wrapper：抽屉打开时整体右推 75vw，遮罩盖在可见内容上点击还原 */}
        <div
          className="relative z-20 flex flex-col gap-4 transition-transform duration-300 lg:flex-row lg:!translate-x-0"
          style={drawerOpen ? { transform: "translateX(75vw)" } : undefined}
          onTouchStart={onNavTouchStart}
          onTouchEnd={onNavTouchEnd}
        >
          {/* PC 左侧竖排菜单（手机端走抽屉，隐藏） */}
          <nav className="hidden w-full shrink-0 lg:block lg:w-52">
            <div className="mc-card flex flex-col flex-nowrap gap-1 p-2">
              {MENU.map((x) => (
                <button
                  key={x.key}
                  type="button"
                  onClick={() => {
                    if (x.key === "messages") setMsgSection("tickets");
                    setTab(x.key);
                    scrollContentIntoView();
                  }}
                  className={`mc-menu-item w-full justify-start ${tab === x.key ? "active" : ""}`}
                >
                  <span className="text-base leading-none">{x.icon}</span>
                  <span className="whitespace-nowrap">{t(locale, x.labelKey)}</span>
                </button>
              ))}
              {/* 退出登录：菜单最后一项（与其他菜单项同风格 emoji 图标） */}
              <LogoutButton className="mc-menu-item w-full justify-start" icon="🚪" />
            </div>
          </nav>

          {/* 手机端遮罩：抽屉打开时盖住可见内容，点击还原 */}
          <button
            type="button"
            aria-label="关闭菜单"
            onClick={() => setDrawerOpen(false)}
            className={`absolute inset-0 z-50 bg-black/60 lg:hidden ${drawerOpen ? "block" : "hidden"}`}
          />

        {/* 内容区 */}
        <div ref={contentRef} className="min-w-0 flex-1 scroll-mt-24">

      {/* ── v0.94 概览首页（照设计图） ── */}
      {tab === "overview" && (
        <MemberOverview
          data={overview}
          onOpenPanel={(k) => {
            if (k === "messages") setMsgSection("notices");
            setTab(k as TabKey);
            scrollContentIntoView();
          }}
        />
      )}

      {/* ── 充值记录 ── */}
      {tab === "pay" && (
        <div>
          <div className="overflow-hidden rounded-xl border border-zinc-800">
            {orders == null ? (
              <div className="p-6 text-center text-sm text-zinc-500">加载中…</div>
            ) : orders.length === 0 ? (
              <div className="p-6 text-center text-sm text-zinc-500">
                还没有充值记录，去
                <Link href="/recharge" className="mx-1 text-emerald-400 hover:underline">
                  充值
                </Link>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-zinc-900/60">
                    <tr>
                      <th className={th}>订单号</th>
                      <th className={th}>金额</th>
                      <th className={th}>积分</th>
                      <th className={th}>通道</th>
                      <th className={th}>时间</th>
                      <th className={th}>状态</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70">
                    {orders.map((o) => (
                      <tr key={o.orderNo}>
                        <td className={`${td} text-xs text-zinc-400`}>{o.orderNo}</td>
                        <td className={td}>¥{(o.amountCents / 100).toFixed(2)}</td>
                        <td className={td}>{o.credits}</td>
                        <td className={td}>{PAY_CHANNEL[o.channel] || o.channel}</td>
                        <td className={`${td} text-xs`}>{fmt(o.createdAt)}</td>
                        <td className={td}>
                          <span className={`rounded px-1.5 py-0.5 text-xs ${PAY_BADGE[o.status] || ""}`}>
                            {PAY_STATUS[o.status] || o.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          {orders != null && payTotal > payPageSize && (
            <div className="mt-3 flex items-center justify-center gap-3 text-sm text-zinc-400">
              <button
                type="button"
                disabled={payPage <= 1 || payLoading}
                onClick={() => loadPay(payPage - 1)}
                className="rounded-lg border border-zinc-700 px-3 py-1 hover:bg-zinc-800 disabled:opacity-40"
              >
                上一页
              </button>
              <span>
                {payPage} / {Math.ceil(payTotal / payPageSize)}（共 {payTotal} 条）
              </span>
              <button
                type="button"
                disabled={payPage >= Math.ceil(payTotal / payPageSize) || payLoading}
                onClick={() => loadPay(payPage + 1)}
                className="rounded-lg border border-zinc-700 px-3 py-1 hover:bg-zinc-800 disabled:opacity-40"
              >
                下一页
              </button>
            </div>
          )}
        </div>
      )}

      {/* ── 积分明细 ── */}
      {tab === "ledger" && (
        <div>
          <div className="mb-3 flex flex-wrap items-center gap-1.5">
            {(["all", "grant", "consume", "refund", "admin_adjust"] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => {
                  setLedgerReason(r);
                  loadLedger(r, 1);
                }}
                className={`rounded-lg px-3 py-1.5 text-sm ${
                  ledgerReason === r ? "bg-emerald-500/15 text-emerald-300" : "text-zinc-400 hover:bg-zinc-800"
                }`}
              >
                {r === "all" ? "全部" : LEDGER_REASON[r]}
              </button>
            ))}
          </div>
          <div className="overflow-hidden rounded-xl border border-zinc-800">
            {ledgerRows == null ? (
              <div className="p-6 text-center text-sm text-zinc-500">加载中…</div>
            ) : ledgerRows.length === 0 ? (
              <div className="p-6 text-center text-sm text-zinc-500">暂无积分明细</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-zinc-900/60">
                    <tr>
                      <th className={th}>时间</th>
                      <th className={th}>类型</th>
                      <th className={th}>变动</th>
                      <th className={th}>余额</th>
                      <th className={th}>来源</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70">
                    {ledgerRows.map((r) => (
                      <tr key={r.id}>
                        <td className={`${td} text-xs`}>{fmt(r.createdAt)}</td>
                        <td className={td}>{LEDGER_REASON[r.reason] || r.reason}</td>
                        <td
                          className={`${td} font-medium ${
                            r.changeAmount > 0
                              ? "text-emerald-300"
                              : r.changeAmount < 0
                                ? "text-rose-400"
                                : "text-zinc-400"
                          }`}
                        >
                          {r.changeAmount > 0 ? `+${r.changeAmount}` : r.changeAmount}
                        </td>
                        <td className={td}>{r.balanceAfter}</td>
                        <td className={`${td} text-xs`} title={r.refType ? `${r.refType}:${r.refId ?? ""}` : undefined}>
                          {r.source || "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          {ledgerRows != null && ledgerTotal > ledgerPageSize && (
            <div className="mt-3 flex items-center justify-center gap-3 text-sm text-zinc-400">
              <button
                type="button"
                disabled={ledgerPage <= 1 || ledgerLoading}
                onClick={() => loadLedger(ledgerReason, ledgerPage - 1)}
                className="rounded-lg border border-zinc-700 px-3 py-1 hover:bg-zinc-800 disabled:opacity-40"
              >
                上一页
              </button>
              <span>
                {ledgerPage} / {Math.ceil(ledgerTotal / ledgerPageSize)}（共 {ledgerTotal} 条）
              </span>
              <button
                type="button"
                disabled={ledgerPage >= Math.ceil(ledgerTotal / ledgerPageSize) || ledgerLoading}
                onClick={() => loadLedger(ledgerReason, ledgerPage + 1)}
                className="rounded-lg border border-zinc-700 px-3 py-1 hover:bg-zinc-800 disabled:opacity-40"
              >
                下一页
              </button>
            </div>
          )}
        </div>
      )}

      {/* ── 用量明细 ── */}
      {tab === "usage" && (
        <div>
          {/* 报表切换：本站消费报表 / KEY 消费报表 */}
          <div className="mb-3 flex flex-wrap items-center gap-1.5">
            {(
              [
                ["onsite", "本站消费报表"],
                ["apikey", "KEY 消费报表"],
              ] as const
            ).map(([c, label]) => (
              <button
                key={c}
                type="button"
                onClick={() => {
                  setUsageChannel(c);
                  setUsageView("list");
                  loadUsage(c, "list", 1);
                }}
                className={`rounded-lg px-3 py-1.5 text-sm ${
                  usageChannel === c ? "bg-emerald-500/15 text-emerald-300" : "text-zinc-400 hover:bg-zinc-800"
                }`}
              >
                {label}
              </button>
            ))}
            {/* 视图切换 */}
            <div className="ml-auto flex items-center gap-1.5">
              {usageViewOptions.map(({ v, label }) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => {
                    setUsageView(v);
                    loadUsage(usageChannel, v, 1);
                  }}
                  className={`rounded-lg px-2.5 py-1 text-xs ${
                    usageView === v ? "bg-zinc-800 text-emerald-300" : "text-zinc-500 hover:bg-zinc-800"
                  }`}
                >
                  {label}
                </button>
              ))}
              {/* b6：按当前报表 / 视图导出 CSV */}
              <a
                href={`/api/member/usage/export?channel=${usageChannel}&view=${usageView}`}
                className="ml-1 rounded-lg border border-zinc-700 px-2.5 py-1 text-xs text-zinc-300 hover:border-emerald-500 hover:text-emerald-300"
              >
                导出 CSV
              </a>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-zinc-800">
            {usageRows == null && aggRows == null ? (
              <div className="p-6 text-center text-sm text-zinc-500">加载中…</div>
            ) : usageRows != null && usageRows.length === 0 ? (
              <div className="p-6 text-center text-sm text-zinc-500">暂无使用记录</div>
            ) : aggRows != null && aggRows.length === 0 ? (
              <div className="p-6 text-center text-sm text-zinc-500">暂无使用记录</div>
            ) : usageRows != null ? (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-zinc-900/60">
                    <tr>
                      <th className={th}>时间</th>
                      {usageChannel === "apikey" ? <th className={th}>Key</th> : <th className={th}>功能</th>}
                      <th className={th}>模型</th>
                      <th className={th}>用量（tokens）</th>
                      <th className={th}>扣分</th>
                      {usageChannel === "onsite" && <th className={th}>状态</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70">
                    {usageRows.map((r) => (
                      <tr key={r.id}>
                        <td className={`${td} text-xs`}>{fmt(r.createdAt)}</td>
                        {usageChannel === "apikey" ? (
                          <td className={td}>{r.keyName}</td>
                        ) : (
                          <td className={td}>{r.feature}</td>
                        )}
                        <td className={`${td} text-xs text-zinc-400`}>{r.model}</td>
                        <td className={`${td} text-xs`}>
                          {r.tokens}（入 {r.promptTokens} / 出 {r.outputTokens}）
                        </td>
                        <td className={td}>{r.credits}</td>
                        {usageChannel === "onsite" && (
                          <td className={td}>
                            <span className={`rounded px-1.5 py-0.5 text-xs ${USAGE_BADGE[r.status] || ""}`}>
                              {USAGE_STATUS[r.status] || r.status}
                            </span>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-zinc-900/60">
                    <tr>
                      <th className={th}>
                        {usageView === "bykey" ? "Key" : usageView === "bymodel" ? "模型" : "日期"}
                      </th>
                      <th className={th}>调用次数</th>
                      <th className={th}>消耗 tokens</th>
                      <th className={th}>扣分</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70">
                    {(aggRows || []).map((r, i) => (
                      <tr key={i}>
                        <td className={td}>
                          {usageView === "bykey" ? r.keyName : usageView === "bymodel" ? r.modelName : r.day}
                        </td>
                        <td className={td}>{r.calls}</td>
                        <td className={td}>{r.tokens}</td>
                        <td className={td}>{r.credits}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {usageRows != null && usageTotal > usagePageSize && (
            <div className="mt-3 flex items-center justify-center gap-3 text-sm text-zinc-400">
              <button
                type="button"
                disabled={usagePage <= 1}
                onClick={() => loadUsage(usageChannel, usageView, usagePage - 1)}
                className="rounded-lg border border-zinc-700 px-3 py-1 hover:bg-zinc-800 disabled:opacity-40"
              >
                上一页
              </button>
              <span>
                {usagePage} / {Math.ceil(usageTotal / usagePageSize)}（共 {usageTotal} 条）
              </span>
              <button
                type="button"
                disabled={usagePage >= Math.ceil(usageTotal / usagePageSize)}
                onClick={() => loadUsage(usageChannel, usageView, usagePage + 1)}
                className="rounded-lg border border-zinc-700 px-3 py-1 hover:bg-zinc-800 disabled:opacity-40"
              >
                下一页
              </button>
            </div>
          )}
        </div>
      )}

      {/* ── API Key ── */}
      {tab === "apikeys" && (
        <div>
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <div>
              <h3 className="text-sm font-semibold text-zinc-300">{t(locale, "apiKeys.title")}</h3>
              <p className="mt-0.5 text-xs text-zinc-500">{t(locale, "apiKeys.sub")}</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowCreateKey(true);
                setCreatedKey(null);
                setKeyCopied(false);
                setKeyName("");
                setKeyQuota("");
                setKeyModels("");
                setApiKeyError("");
              }}
              className="ml-auto rounded-lg bg-emerald-500 px-4 py-2 text-sm font-medium text-zinc-950 hover:bg-emerald-400"
            >
              {t(locale, "apiKeys.create")}
            </button>
          </div>
          {apiKeyError && <p className="mb-2 text-xs text-rose-400">{apiKeyError}</p>}
          <div className="overflow-hidden rounded-xl border border-zinc-800">
            {apiKeys == null ? (
              <div className="p-6 text-center text-sm text-zinc-500">加载中…</div>
            ) : apiKeys.length === 0 ? (
              <div className="p-8 text-center text-sm text-zinc-500">{t(locale, "apiKeys.empty")}</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-zinc-900/60">
                    <tr>
                      <th className={th}>{t(locale, "apiKeys.colPrefix")}</th>
                      <th className={th}>{t(locale, "apiKeys.colName")}</th>
                      <th className={th}>{t(locale, "apiKeys.colUsage")}</th>
                      <th className={th}>{t(locale, "apiKeys.colStatus")}</th>
                      <th className={th}>{t(locale, "apiKeys.colCreated")}</th>
                      <th className={th}>{t(locale, "apiKeys.colLastUsed")}</th>
                      <th className={th}>{t(locale, "apiKeys.colExpires")}</th>
                      <th className={th}></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70">
                    {apiKeys.map((k) => {
                      const expired = !!k.expiresAt && new Date(k.expiresAt).getTime() <= Date.now();
                      return (
                        <tr key={k.id}>
                          <td className={`${td} font-mono`}>{k.keyPrefix}…</td>
                          <td className={td}>{k.name || "—"}</td>
                          <td className={`${td} text-xs`}>
                            <div className="text-zinc-300">
                              {k.usedCredits.toLocaleString()}
                              {k.quotaCredits != null
                                ? ` / ${k.quotaCredits.toLocaleString()}`
                                : ` / ${t(locale, "apiKeys.quotaUnlimited")}`}
                            </div>
                            <div className="text-xs text-zinc-500">{k.calls.toLocaleString()} 次调用</div>
                            <div className="text-xs text-zinc-500">
                              {k.allowedModels?.length
                                ? `模型 ${k.allowedModels.length} 个`
                                : t(locale, "apiKeys.modelsUnlimited")}
                            </div>
                          </td>
                          <td className={td}>
                            <span
                              className={`rounded px-1.5 py-0.5 text-xs ${
                                k.status === "active" && !expired
                                  ? "bg-emerald-500/15 text-emerald-300"
                                  : k.status === "disabled"
                                    ? "bg-amber-500/15 text-amber-300"
                                    : "bg-zinc-700 text-zinc-400"
                              }`}
                            >
                              {expired
                                ? t(locale, "apiKeys.expired")
                                : k.status === "active"
                                  ? t(locale, "apiKeys.statusActive")
                                  : k.status === "disabled"
                                    ? t(locale, "apiKeys.statusDisabled")
                                    : t(locale, "apiKeys.statusRevoked")}
                            </span>
                          </td>
                          <td className={`${td} text-xs`}>{fmt(k.createdAt)}</td>
                          <td className={`${td} text-xs`}>
                            {k.lastUsedAt ? fmt(k.lastUsedAt) : t(locale, "apiKeys.neverUsed")}
                          </td>
                          <td className={`${td} text-xs`}>
                            {k.expiresAt ? fmt(k.expiresAt) : t(locale, "apiKeys.neverExpires")}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <div className="flex items-center justify-end gap-2">
                              {k.status === "active" && !expired && (
                                <button
                                  type="button"
                                  onClick={() => setIntegrationKey(k)}
                                  className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:border-emerald-500 hover:text-emerald-300"
                                >
                                  接入
                                </button>
                              )}
                              {k.status !== "revoked" && (
                                <button
                                  type="button"
                                  onClick={() => editKeyQuota(k)}
                                  className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:border-emerald-500 hover:text-emerald-300"
                                >
                                  {t(locale, "apiKeys.quotaEdit")}
                                </button>
                              )}
                              {(k.status === "active" || k.status === "disabled") && (
                                <button
                                  type="button"
                                  onClick={() => toggleKey(k)}
                                  className={`rounded-lg border border-zinc-700 px-3 py-1.5 text-xs ${
                                    k.status === "active"
                                      ? "text-zinc-400 hover:border-amber-500 hover:text-amber-300"
                                      : "text-zinc-300 hover:border-emerald-500 hover:text-emerald-300"
                                  }`}
                                >
                                  {k.status === "active"
                                    ? t(locale, "apiKeys.disable")
                                    : t(locale, "apiKeys.enable")}
                                </button>
                              )}
                              {k.status !== "revoked" && (
                                <button
                                  type="button"
                                  onClick={() => revokeKey(k)}
                                  className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-400 hover:border-rose-500 hover:text-rose-300"
                                >
                                  {t(locale, "apiKeys.revoke")}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* 创建弹层（创建成功显示明文 + 复制 + 仅显示一次提示） */}
          {showCreateKey && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
            >
              <div
                className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-6"
                onClick={(e) => e.stopPropagation()}
              >
                {createdKey ? (
                  <>
                    <h3 className="text-base font-semibold text-zinc-100">{t(locale, "apiKeys.createdTitle")}</h3>
                    <p className="mt-1 text-xs text-amber-400">⚠️ {t(locale, "apiKeys.onceOnly")}</p>
                    <div className="mt-3 flex items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5">
                      <code className="min-w-0 flex-1 break-all font-mono text-xs text-emerald-300">{createdKey}</code>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(createdKey).catch(() => {});
                          setKeyCopied(true);
                        }}
                        className="shrink-0 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:border-emerald-500 hover:text-emerald-300"
                      >
                        {keyCopied ? t(locale, "btn.copied") : t(locale, "btn.copy")}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setShowCreateKey(false);
                        setCreatedKey(null);
                        loadApiKeys();
                        loadedRef.current.apikeys = true;
                      }}
                      className="mt-4 w-full rounded-lg bg-emerald-500 px-4 py-2 text-sm font-medium text-zinc-950 hover:bg-emerald-400"
                    >
                      {t(locale, "apiKeys.done")}
                    </button>
                  </>
                ) : (
                  <>
                    <h3 className="text-base font-semibold text-zinc-100">{t(locale, "apiKeys.createTitle")}</h3>
                    <label className="mt-4 block text-xs text-zinc-400">{t(locale, "apiKeys.nameLabel")}</label>
                    <input
                      type="text"
                      value={keyName}
                      maxLength={50}
                      onChange={(e) => setKeyName(e.target.value.slice(0, 50))}
                      placeholder={t(locale, "apiKeys.namePlaceholder")}
                      className="mt-1.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-200 placeholder:text-zinc-600"
                    />
                    <label className="mt-4 block text-xs text-zinc-400">{t(locale, "apiKeys.expireLabel")}</label>
                    <select
                      value={keyExpireDays}
                      onChange={(e) => setKeyExpireDays(e.target.value as typeof keyExpireDays)}
                      className="mt-1.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-200"
                    >
                      <option value="0">{t(locale, "apiKeys.expireNever")}</option>
                      <option value="30">{t(locale, "apiKeys.expire30")}</option>
                      <option value="90">{t(locale, "apiKeys.expire90")}</option>
                      <option value="365">{t(locale, "apiKeys.expire365")}</option>
                    </select>
                    <label className="mt-4 block text-xs text-zinc-400">{t(locale, "apiKeys.quotaLabel")}</label>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={keyQuota}
                      onChange={(e) => setKeyQuota(e.target.value)}
                      placeholder={t(locale, "apiKeys.quotaPlaceholder")}
                      className="mt-1.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-200 placeholder:text-zinc-600"
                    />
                    <label className="mt-4 block text-xs text-zinc-400">{t(locale, "apiKeys.modelsLabel")}</label>
                    <textarea
                      rows={2}
                      value={keyModels}
                      onChange={(e) => setKeyModels(e.target.value)}
                      placeholder={t(locale, "apiKeys.modelsPlaceholder")}
                      className="mt-1.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-200 placeholder:text-zinc-600"
                    />
                    {apiKeyError && <p className="mt-2 text-xs text-rose-400">{apiKeyError}</p>}
                    <div className="mt-5 flex gap-2">
                      <button
                        type="button"
                        onClick={() => setShowCreateKey(false)}
                        disabled={creatingKey}
                        className="flex-1 rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
                      >
                        {t(locale, "apiKeys.cancel")}
                      </button>
                      <button
                        type="button"
                        onClick={createApiKey}
                        disabled={creatingKey}
                        className="flex-1 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-medium text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
                      >
                        {creatingKey ? "…" : t(locale, "apiKeys.submit")}
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* b3：客户端接入配置弹层 */}
          {integrationKey && (
            <KeyIntegrationDialog
              apiKey={{ id: integrationKey.id, keyPrefix: integrationKey.keyPrefix, name: integrationKey.name }}
              onClose={() => setIntegrationKey(null)}
            />
          )}
        </div>
      )}

      {/* ── 我的资产 ── */}
      {tab === "assets" && (
        <div>
          {assetError && <p className="mb-2 text-xs text-rose-400">{assetError}</p>}
          <div className="overflow-hidden rounded-xl border border-zinc-800">
            {assets == null ? (
              <div className="p-6 text-center text-sm text-zinc-500">加载中…</div>
            ) : assets.length === 0 ? (
              <div className="p-8 text-center text-sm text-zinc-500">
                暂无生成资产。使用生图 / 生视频等生成功能后，产出的文件会保存在这里（默认保留 30 天）。
              </div>
            ) : (
              <ul className="divide-y divide-zinc-800/70">
                {assets.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <span className="text-2xl">{assetTypeIcon(a.assetType)}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-zinc-200">{a.fileName}</p>
                      <p className="mt-0.5 text-xs text-zinc-500">
                        {a.typeLabel} · {fmtSize(a.sizeBytes)} · {fmt(a.createdAt)}
                      </p>
                      {a.expireAt && (
                        <p
                          className={`mt-0.5 text-xs ${
                            a.expired ? "text-rose-400" : a.expiringSoon ? "text-amber-400" : "text-zinc-500"
                          }`}
                        >
                          {a.expired
                            ? "已过期"
                            : a.expiringSoon
                              ? `⚠️ 快过期（剩 ${a.daysLeft} 天），请下载保存`
                              : `剩 ${a.daysLeft} 天过期`}
                        </p>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => downloadAsset(a)}
                        disabled={a.expired}
                        className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:border-emerald-500 hover:text-emerald-300 disabled:opacity-40"
                      >
                        下载
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteAsset(a)}
                        className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-400 hover:border-rose-500 hover:text-rose-300"
                      >
                        删除
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* ── 消息·工单 ── */}
      {tab === "messages" && <MessageCenter newTicketSignal={newTicketSignal} initialSection={msgSection} />}

      {/* ── 我的发布 ── */}
      {tab === "posts" && (
        <div className="overflow-hidden rounded-xl border border-zinc-800">
          {posts.length === 0 ? (
            <div className="p-6 text-center text-sm text-zinc-500">
              还没有发布过提示词　
              <Link href="/publish" className="text-emerald-400 hover:underline">
                去发布一条
              </Link>
            </div>
          ) : (
            <table className="w-full text-sm">
              <tbody className="divide-y divide-zinc-800/70">
                {posts.map((p) => (
                  <tr key={p.id} className="hover:bg-zinc-900/40">
                    <td className="px-3 py-2.5">
                      <Link href={`/p/${p.id}`} className="text-zinc-200 hover:text-emerald-300">
                        {p.title}
                      </Link>
                      {p.status === "rejected" && p.rejectReason && (
                        <p className="mt-0.5 text-xs text-rose-400">{p.rejectReason}</p>
                      )}
                    </td>
                    <td className="hidden px-3 py-2.5 text-xs text-zinc-500 sm:table-cell">{p.categoryName}</td>
                    <td className="px-3 py-2.5 text-xs text-zinc-500">👁 {p.viewCount} · 💬 {p.commentCount}</td>
                    <td className="px-3 py-2.5 text-right">
                      <span className={`rounded px-1.5 py-0.5 text-xs ${POST_STATUS_BADGE[p.status]}`}>
                        {POST_STATUS_TEXT[p.status] || p.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* ── 充值中心（积分包 + 支付通道，与 /recharge 同源） ── */}
      {tab === "recharge" && (
        <div className="mx-auto w-full max-w-5xl">
          {/* 充值中心 Hero：与独立充值页同款（AI少女/余额/广告 banner），标题用「充值中心」 */}
          <RechargeHero balance={overview.balance} title="充值中心" />
          <div className="mt-6">
            <RechargeClient packs={rechargePacks} channels={payChannels} />
          </div>
        </div>
      )}

      {/* ── 修改密码 ── */}
      {tab === "password" && <PasswordChange />}

      {/* ── 收藏夹 ── */}
      {tab === "favorites" && <FavoritesPanel />}

      {/* ── 资料修改（会员中心内 Tab，左侧菜单保留） ── */}
      {tab === "profile" && <ProfileSettings />}

      {/* ── 模型列表 ── */}
      {tab === "models" && <ModelsPanel />}

      {/* 发票说明条（订单记录页显示） */}
      {tab === "pay" && (
        <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900/40 px-4 py-3 text-xs text-zinc-400">
          <span>🧾</span>
          <span>{t(locale, "member.invoiceTip")}</span>
          <button
            type="button"
            onClick={() => {
              setTab("messages");
              setNewTicketSignal((s) => s + 1);
            }}
            className="ml-auto rounded-lg border border-emerald-600/60 px-3 py-1.5 text-emerald-400 hover:bg-emerald-900/30"
          >
            提工单
          </button>
        </div>
      )}
        {/* /内容区 */}
        </div>
        {/* /主内容 wrapper */}
        </div>
      {/* /relative 容器 */}
      </div>
    </div>
  );
}
