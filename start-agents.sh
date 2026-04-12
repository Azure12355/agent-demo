#!/usr/bin/env zsh
# 同时启动两个 OpenClaw 实例
# 灵光 (main): ws://127.0.0.1:18789
# 小灵 (xiling): ws://127.0.0.1:18790

echo "🦞 启动灵光 (port 18789)..."
openclaw gateway &
LINGG_PID=$!

echo "✨ 启动小灵 (port 18790, --profile xiling)..."
openclaw --profile xiling gateway &
XILING_PID=$!

echo ""
echo "两个实例已启动："
echo "  灵光  → ws://127.0.0.1:18789  PID=$LINGG_PID"
echo "  小灵  → ws://127.0.0.1:18790  PID=$XILING_PID"
echo ""
echo "按 Ctrl+C 停止所有实例"

trap "echo '正在停止...'; kill $LINGG_PID $XILING_PID 2>/dev/null; exit 0" INT TERM
wait
