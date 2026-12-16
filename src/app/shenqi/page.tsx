import type { Metadata } from "next";
import PromptOptimizer from "@/components/PromptOptimizer";
import { db } from "@/lib/db";
import { getPublicSite } from "@/lib/settings";
import { safeJsonScript } from "@/lib/rich";
import { siteUrl } from "@/lib/seo";

export const dynamic = "force-dynamic";

// 神器·全能提示词优化器 —— 独立单工具页（/shenqi）
// 仅渲染优化器工具区，无导航/搜索/页头/页脚（位于 (site) 路由组之外，
// 只继承根布局的最小文档壳），用于把神器打包成独立 APP / 单页应用。
export const metadata: Metadata = {
  title: "神器·全能提示词优化器",
  description: "把你的任意大白话，瞬间重构为全行业万能专业级提示词。",
};

export default async function ShenqiToolPage() {
  const [site, promptCount, skillCount] = await Promise.all([
    getPublicSite(),
    db.prompt.count({ where: { status: "published" } }),
    db.skill.count(),
  ]);

  // 结构化数据：AI 写作工具页（SoftwareApplication，Google/Bing/AI 引擎可识别）
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "神器·全能提示词优化器",
    alternateName: "PromptOptimizer",
    description: "把你的任意大白话，瞬间重构为全行业万能专业级提示词。内置 8 领域专家知识库，支持视频、设计、编程、写作、音乐、办公、营销、金融等行业。",
    url: siteUrl("/shenqi"),
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    offers: { "@type": "Offer", price: "0", priceCurrency: "CNY" },
    publisher: { "@type": "Organization", name: site.siteName, url: siteUrl() },
  };

  return (
    <div className="site-theme min-h-screen">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonScript(jsonLd) }}
      />
      <main className="mx-auto w-full max-w-6xl px-4 py-6">
        <PromptOptimizer
          source="shenqi"
          promptCount={promptCount}
          skillCount={skillCount}
          rotatingLines={site.rotatingLines}
        />
      </main>
    </div>
  );
}
