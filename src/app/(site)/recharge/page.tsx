import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { ensureCreditPacks, getBalance } from "@/lib/credits";
import { getEnabledChannels } from "@/lib/payments/config";
import RechargeClient from "@/components/RechargeClient";
import RechargeHero from "@/components/RechargeHero";

export const dynamic = "force-dynamic";

export const metadata = { title: "积分充值", robots: { index: false, follow: true } };

export default async function RechargePage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/recharge");
  const sp = (await searchParams) ?? {};
  const rawNext = Array.isArray(sp.next) ? sp.next[0] : sp.next;
  // 只接受站内路径，防开放重定向
  const next = rawNext && rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : null;

  await ensureCreditPacks();
  const [packs, balance, channels] = await Promise.all([
    db.creditPack.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: "asc" },
    }),
    getBalance(user.id),
    getEnabledChannels(),
  ]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Hero：与会员中心「充值中心」Tab 共用（RechargeHero） */}
      <RechargeHero balance={Number(balance)} next={next} />

      {/* 支付主体：积分包 / 通道 / 购买 */}
      <RechargeClient
        packs={packs.map((p) => ({
          packCode: p.packCode,
          priceCents: Number(p.priceCents),
          credits: Number(p.credits),
          bonusCredits: Number(p.bonusCredits),
        }))}
        channels={channels}
      />
    </div>
  );
}
