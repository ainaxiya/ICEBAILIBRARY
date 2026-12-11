// PM2 进程配置（宝塔 Node/PM2 项目使用）——本地与线上必须保持一致
// 用法：pm2 start ecosystem.config.cjs && pm2 save
// 全家桶一键启动/停止：pm2 restart|stop /www/wwwroot/CompletePrompt/ecosystem.config.cjs
// 四进程：主应用 + 队列 Worker + MeiliSync 同步 + 家族 Guard（主进程起停联动两个子进程）
const PORT = process.env.PORT || "3000";
const MAX_MEMORY = process.env.PM2_MAX_MEMORY || "4G";
const WORKER_MAX_MEMORY = process.env.PM2_WORKER_MAX_MEMORY || "512M";

module.exports = {
  apps: [
    {
      name: "CompletePrompt",
      // Next.js 生产模式启动（构建在本地完成，产物 .next 上传，服务器不跑 next build）
      script: "node_modules/next/dist/bin/next",
      args: `start -p ${PORT}`,
      cwd: __dirname,
      instances: 1,
      exec_mode: "fork",
      env: {
        NODE_ENV: "production",
        PORT,
      },
      max_memory_restart: MAX_MEMORY,
      autorestart: true,
      max_restarts: 10,
    },
    {
      // P6 #22 独立消费进程：视频 / 图片 / 产物下载三条队列
      // 产物由 npm run build 生成（worker/main.cjs），服务器不参与构建
      name: "CompletePrompt-Worker",
      script: "worker/main.cjs",
      cwd: __dirname,
      instances: 1,
      exec_mode: "fork",
      env: {
        NODE_ENV: "production",
      },
      max_memory_restart: WORKER_MAX_MEMORY,
      autorestart: true,
      max_restarts: 30,
      // 收到 SIGTERM 后给在跑任务一点收尾时间；管理页的优雅重启会自行等待任务完成
      kill_timeout: 30_000,
    },
    {
      // MeiliSync 同步守护：增量同步 prompts/skills/software 到 Meilisearch
      name: "CompletePrompt-MeiliSync",
      script: "/www/wwwroot/CompletePrompt/scripts/meili-sync-daemon.mjs",
      interpreter: "/www/server/nodejs/v24.22.1/bin/node",
      cwd: __dirname,
      instances: 1,
      exec_mode: "fork",
      env: {
        NODE_ENV: "production",
      },
      max_memory_restart: "500M",
      autorestart: true,
      max_restarts: 30,
    },
    {
      // 家族 Guard：主进程在线则确保 MeiliSync/Worker 在线；主进程停止 20 秒后跟随停止
      // （单向联动：子进程起停不反向影响主进程）
      name: "CompletePrompt-Guard",
      script: "/www/wwwroot/CompletePrompt/pm2-family-guard.sh",
      cwd: __dirname,
      instances: 1,
      exec_mode: "fork",
      max_memory_restart: "100M",
      autorestart: true,
      max_restarts: 30,
    },
  ],
};
