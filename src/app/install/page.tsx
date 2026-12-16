import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import InstallWizard from "@/components/InstallWizard";

export const dynamic = "force-dynamic";

// 安装向导（v1.0.147）：仅全新环境可见；已有超级管理员时服务端直接跳首页。
// robots noindex：安装页不进索引。
export const metadata = {
  title: "安装向导",
  robots: { index: false, follow: false },
};

export default async function InstallPage() {
  // 注意：redirect() 通过抛异常生效，绝不能包进 try/catch（会被 catch 吞掉导致已安装仍渲染向导）
  let installed = false;
  try {
    installed = (await db.adminAccount.count()) > 0;
  } catch {
    // 表不存在（未初始化）→ installed 保持 false，显示安装向导
  }
  if (installed) redirect("/");
  return <InstallWizard />;
}
