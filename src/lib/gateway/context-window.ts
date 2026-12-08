// 模型上下文窗口与 token 估算（实验场超长预检）
//
// 数据来源优先级：
//   1) 模型 capabilities.contextWindow —— 存在 DB 的 capabilities JSON 里，可单模型覆盖，不需要改代码/发版；
//   2) 下面的家族映射 —— 按模型名前缀给出保守窗口值，新模型走同名家族即可；
//   3) DEFAULT_CONTEXT_WINDOW —— 完全未知的模型兜底。
//
// 原则：宁可偏严（估高 token、取低窗口），也不要把超长请求放给上游再被 400 拒掉。

export const DEFAULT_CONTEXT_WINDOW = 32768;

// 家族窗口：取各家族常见下限，不用最大值，避免把超长请求放过去
const FAMILY_WINDOWS: { test: RegExp; window: number }[] = [
  { test: /^claude-/i, window: 128000 },
  { test: /^gpt-/i, window: 128000 },
  { test: /^gemini-/i, window: 128000 },
  { test: /^grok-/i, window: 131072 },
  { test: /^kimi-/i, window: 131072 },
  { test: /^deepseek-/i, window: 65536 },
  { test: /^glm-/i, window: 65536 },
  { test: /^qwen/i, window: 65536 },
  { test: /^doubao-seed-/i, window: 65536 },
  { test: /^minimax-m/i, window: 65536 },
  { test: /^mimo-/i, window: 65536 },
];

export function resolveContextWindow(modelName: string, capabilities?: unknown): number {
  // 1) DB 覆盖：capabilities.contextWindow 为有效正整数时优先
  if (capabilities && typeof capabilities === "object") {
    const raw = (capabilities as Record<string, unknown>).contextWindow;
    const n = typeof raw === "string" ? Number(raw) : raw;
    if (typeof n === "number" && Number.isFinite(n) && n >= 1024) return Math.floor(n);
  }
  // 2) 家族映射
  const name = String(modelName || "");
  for (const rule of FAMILY_WINDOWS) {
    if (rule.test.test(name)) return rule.window;
  }
  // 3) 兜底
  return DEFAULT_CONTEXT_WINDOW;
}

// 保守估算：CJK 字符按 1 token/字（主流分词器实际约 0.6–0.7），其余字符按 3 字符/token
// 中文场景下会略高于真实值，符合「宁可偏严」的要求。
export function estimateTokens(text: string): number {
  let cjk = 0;
  let other = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    const isCjk =
      (code >= 0x2e80 && code <= 0x9fff) || // CJK 部首 / 汉字
      (code >= 0xf900 && code <= 0xfaff) || // CJK 兼容
      (code >= 0x3040 && code <= 0x30ff) || // 日文假名
      (code >= 0xac00 && code <= 0xd7af) || // 韩文
      (code >= 0xff00 && code <= 0xffef); // 全角符号
    if (isCjk) cjk += 1;
    else other += 1;
  }
  return cjk + Math.ceil(other / 3);
}

// 消息数组估算：每条消息加 4 tokens 结构开销，整体再加 3
export function estimateMessagesTokens(messages: { content: string }[]): number {
  let total = 3;
  for (const m of messages) total += estimateTokens(m.content) + 4;
  return total;
}
