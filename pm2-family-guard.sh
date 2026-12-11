#!/bin/bash
# CompletePrompt 家族守护：
# 主进程在线 -> 确保 MeiliSync / Worker 在线（同启动）
# 主进程停止 -> 跟随停止两个子进程（同关闭，带20秒防抖，避免重启瞬间误停）
MAIN=CompletePrompt
KIDS="CompletePrompt-MeiliSync CompletePrompt-Worker"
TICKS=0
while true; do
  main_pid=$(pm2 pid "$MAIN" 2>/dev/null)
  if [ -n "$main_pid" ] && [ "$main_pid" != "0" ]; then
    TICKS=0
    for k in $KIDS; do
      k_pid=$(pm2 pid "$k" 2>/dev/null)
      if [ -z "$k_pid" ] || [ "$k_pid" = "0" ]; then
        echo "$(date '+%F %T') [guard] main online -> start $k"
        pm2 start "$k" >/dev/null 2>&1
      fi
    done
  else
    TICKS=$((TICKS+1))
    if [ "$TICKS" -ge 2 ]; then
      for k in $KIDS; do
        k_pid=$(pm2 pid "$k" 2>/dev/null)
        if [ -n "$k_pid" ] && [ "$k_pid" != "0" ]; then
          echo "$(date '+%F %T') [guard] main offline -> stop $k"
          pm2 stop "$k" >/dev/null 2>&1
        fi
      done
      TICKS=0
    fi
  fi
  sleep 10
done
