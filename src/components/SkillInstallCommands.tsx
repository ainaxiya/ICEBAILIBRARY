"use client";

import { useState } from "react";

// ─── v1.0.143 技能安装命令块：npx 安装 / 发送给AI安装，各带一键复制 ───
export default function SkillInstallCommands({
  downloadUrl,
  locale = "zh",
}: {
  downloadUrl: string;
  locale?: string;
}) {
  const [copied, setCopied] = useState<string | null>(null);

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(key);
    setTimeout(() => setCopied(null), 1500);
  };

  const items = [
    {
      key: "npx",
      label: locale === "zh" ? "使用 npx 命令安装技能" : "Install the skill with npx",
      cmd: `npx skills add ${downloadUrl}`,
    },
    {
      key: "ai",
      label: locale === "zh" ? "发送给AI让它帮我安装" : "Send to your AI to install it",
      cmd: `install skills ${downloadUrl}`,
    },
  ];

  return (
    <div className="space-y-4">
      {items.map((it) => (
        <div key={it.key}>
          <p className="mb-2 text-sm font-medium text-zinc-200">{it.label}</p>
          <div className="flex items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-950/80 px-3 py-2.5">
            <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-xs leading-relaxed text-cyan-200">
              {it.cmd}
            </code>
            <button
              type="button"
              onClick={() => copy(it.key, it.cmd)}
              className="shrink-0 rounded-md bg-cyan-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-cyan-500 active:scale-95"
            >
              {copied === it.key ? (locale === "zh" ? "已复制" : "Copied") : locale === "zh" ? "复制" : "Copy"}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
