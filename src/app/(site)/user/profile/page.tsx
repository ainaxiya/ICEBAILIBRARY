import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

// 资料修改已并入会员中心「资料」Tab（左侧菜单保留）：
// 旧链接 / 独立页入口一律重定向过去，不再渲染无左侧菜单的独立页面。
export default async function ProfilePage() {
  const me = await getCurrentUser();
  if (!me) redirect("/login?next=/member%3Ftab%3Dprofile");
  redirect("/member?tab=profile");
}
