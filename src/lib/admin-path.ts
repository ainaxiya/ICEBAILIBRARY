// ─── 后台入口唯一开关 ───
// 换后台地址只需要改这一个文件里的 ADMIN_BASE，其余代码（跳转/链接/导航）全部引用本文件。
// 实现机制（src/middleware.ts 的 adminPathRoute）：
//   - 访问 ADMIN_BASE/*   → rewrite 到内部路由目录 /*（浏览器地址保持 ADMIN_BASE 不变）
//   - 访问 内部目录/*      → redirect 到 ADMIN_BASE/*（内部目录名不对外暴露，直接访问也只会跳到对外地址）
// 内部路由目录 = src/app/(admin)/<ADMIN_DIR>/ 与 src/app/(admin-auth)/<ADMIN_DIR>/（文件夹名固定，永不随地址改动）。
export const ADMIN_BASE: string = "/guanli-qiukuzi";
// 内部路由目录名（一般永不改动；只有 Next 路由结构重组时才动）
export const ADMIN_DIR: string = "admin-core";
