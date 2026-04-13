#!/bin/bash
# ==============================================================================
# Agent Platform 本地开发环境启动脚本
# ==============================================================================
# 使用: ./dev.sh [命令]
#   ./dev.sh           # 交互式菜单
#   ./dev.sh start     # 启动所有服务
#   ./dev.sh stop      # 停止所有服务
#   ./dev.sh status    # 查看状态
#   ./dev.sh logs      # 分屏日志 (需要 tmux)
# ==============================================================================

set -e

# ── 颜色 ──────────────────────────────────────────────────────────────────────
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
NC='\033[0m'

# ── 路径 ──────────────────────────────────────────────────────────────────────
PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PLATFORM_DIR="${PROJECT_ROOT}/agent-platform"
BRIDGE_DIR="${PROJECT_ROOT}/agent-bridge"

# ── 端口 ──────────────────────────────────────────────────────────────────────
PLATFORM_PORT=5174
BRIDGE_PORT=3001
OPENCLAW_PORTS=(18789 18790 18791)

# ── PID 文件 ──────────────────────────────────────────────────────────────────
PLATFORM_PID_FILE="/tmp/agent_platform.pid"
BRIDGE_PID_FILE="/tmp/agent_bridge.pid"
OPENCLAW_PID_FILE="/tmp/agent_openclaw.pid"

# ── 日志文件 ──────────────────────────────────────────────────────────────────
LOG_DIR="${PROJECT_ROOT}/logs"
PLATFORM_LOG="${LOG_DIR}/platform.log"
BRIDGE_LOG="${LOG_DIR}/bridge.log"
OPENCLAW_LOG="${LOG_DIR}/openclaw.log"

mkdir -p "$LOG_DIR"

# ==============================================================================
# 工具函数
# ==============================================================================

info()    { echo -e "${BLUE}[INFO]${NC} $1"; }
success() { echo -e "${GREEN}[OK]${NC}   $1"; }
warn()    { echo -e "${YELLOW}[WARN]${NC} $1"; }
error()   { echo -e "${RED}[ERR]${NC}  $1"; }

command_exists() { command -v "$1" &>/dev/null; }

check_port() { lsof -i:"$1" &>/dev/null; }

get_port_pids() { lsof -ti:"$1" 2>/dev/null || true; }

kill_port() {
  local port=$1
  local pids
  pids=$(get_port_pids "$port")
  if [ -n "$pids" ]; then
    echo "$pids" | xargs kill -9 2>/dev/null || true
    sleep 0.5
  fi
}

banner() {
  echo -e "${CYAN}"
  echo "╔══════════════════════════════════════════╗"
  echo "║       Agent Platform  开发环境           ║"
  echo "╚══════════════════════════════════════════╝"
  echo -e "${NC}"
}

# ==============================================================================
# 依赖检查
# ==============================================================================

check_deps() {
  info "检查依赖..."
  local ok=1

  if command_exists node; then
    success "Node.js $(node -v)"
  else
    error "Node.js 未安装"
    ok=0
  fi

  if command_exists npm; then
    success "npm $(npm -v)"
  else
    error "npm 未安装"
    ok=0
  fi

  if command_exists tsx; then
    success "tsx 已安装"
  elif [ -f "${BRIDGE_DIR}/node_modules/.bin/tsx" ]; then
    success "tsx (本地) 已安装"
  else
    warn "tsx 未安装，将尝试用 npx tsx 运行 bridge"
  fi

  if command_exists openclaw; then
    success "openclaw 已安装"
  else
    warn "openclaw 未安装，OpenClaw 服务将跳过"
  fi

  [ $ok -eq 1 ] || { error "缺少必要依赖，请先安装"; exit 1; }
  echo ""
}

# ==============================================================================
# 端口处理
# ==============================================================================

ensure_port() {
  local name=$1 port=$2
  if ! check_port "$port"; then
    return 0
  fi

  echo ""
  warn "端口 $port ($name) 已被占用！"
  echo ""
  echo "  占用进程："
  lsof -i:"$port" 2>/dev/null | head -6
  echo ""

  while true; do
    echo "  请选择操作："
    echo "    1) 杀死占用进程，继续启动"
    echo "    2) 取消启动此服务"
    echo ""
    read -rp "  请输入选项 [1/2]: " choice
    case $choice in
      1)
        info "正在杀死占用端口 $port 的进程..."
        kill_port "$port"
        if check_port "$port"; then
          error "无法释放端口 $port，请手动处理"
          return 1
        fi
        success "端口 $port 已释放"
        echo ""
        return 0
        ;;
      2)
        warn "已取消启动 $name"
        return 1
        ;;
      *)
        warn "无效输入，请输入 1 或 2"
        ;;
    esac
  done
}

# ==============================================================================
# agent-bridge (Bridge 服务)
# ==============================================================================

start_bridge() {
  info "启动 agent-bridge (端口 $BRIDGE_PORT)..."

  ensure_port "bridge" "$BRIDGE_PORT" || return 1

  if [ -f "$BRIDGE_PID_FILE" ] && kill -0 "$(cat "$BRIDGE_PID_FILE")" 2>/dev/null; then
    warn "bridge 已在运行 (PID: $(cat "$BRIDGE_PID_FILE"))"
    return
  fi

  # 安装依赖（首次或缺失时）
  if [ ! -d "${BRIDGE_DIR}/node_modules" ]; then
    info "安装 bridge 依赖..."
    (cd "$BRIDGE_DIR" && npm install --silent)
  fi

  > "$BRIDGE_LOG"
  (
    cd "$BRIDGE_DIR"
    if command_exists tsx; then
      PORT=$BRIDGE_PORT tsx src/index.ts >> "$BRIDGE_LOG" 2>&1 &
    else
      PORT=$BRIDGE_PORT npx tsx src/index.ts >> "$BRIDGE_LOG" 2>&1 &
    fi
    echo $! > "$BRIDGE_PID_FILE"
  )

  sleep 2
  if kill -0 "$(cat "$BRIDGE_PID_FILE" 2>/dev/null)" 2>/dev/null; then
    success "agent-bridge 已启动 (PID: $(cat "$BRIDGE_PID_FILE"), 端口: $BRIDGE_PORT)"
    info "  → http://localhost:${BRIDGE_PORT}/v1/models"
  else
    error "agent-bridge 启动失败，查看日志: $BRIDGE_LOG"
    tail -20 "$BRIDGE_LOG"
  fi
}

stop_bridge() {
  info "停止 agent-bridge..."
  if [ -f "$BRIDGE_PID_FILE" ]; then
    local pid
    pid=$(cat "$BRIDGE_PID_FILE")
    kill "$pid" 2>/dev/null || true
    rm -f "$BRIDGE_PID_FILE"
  fi
  kill_port "$BRIDGE_PORT"
  success "agent-bridge 已停止"
}

# ==============================================================================
# agent-platform (前端)
# ==============================================================================

start_platform() {
  info "启动 agent-platform (端口 $PLATFORM_PORT)..."

  ensure_port "platform" "$PLATFORM_PORT" || return 1

  if [ -f "$PLATFORM_PID_FILE" ] && kill -0 "$(cat "$PLATFORM_PID_FILE")" 2>/dev/null; then
    warn "platform 已在运行 (PID: $(cat "$PLATFORM_PID_FILE"))"
    return
  fi

  if [ ! -d "${PLATFORM_DIR}/node_modules" ]; then
    info "安装 platform 依赖..."
    (cd "$PLATFORM_DIR" && npm install --silent)
  fi

  > "$PLATFORM_LOG"
  (cd "$PLATFORM_DIR" && npm run dev >> "$PLATFORM_LOG" 2>&1) &
  echo $! > "$PLATFORM_PID_FILE"

  # 等待 Vite ready
  local tries=0
  while [ $tries -lt 15 ]; do
    if grep -q "Local:" "$PLATFORM_LOG" 2>/dev/null || check_port "$PLATFORM_PORT"; then
      break
    fi
    sleep 1
    tries=$((tries + 1))
  done

  if kill -0 "$(cat "$PLATFORM_PID_FILE" 2>/dev/null)" 2>/dev/null; then
    success "agent-platform 已启动 (PID: $(cat "$PLATFORM_PID_FILE"), 端口: $PLATFORM_PORT)"
    info "  → http://localhost:${PLATFORM_PORT}"
  else
    error "agent-platform 启动失败，查看日志: $PLATFORM_LOG"
    tail -20 "$PLATFORM_LOG"
  fi
}

stop_platform() {
  info "停止 agent-platform..."
  if [ -f "$PLATFORM_PID_FILE" ]; then
    local pid
    pid=$(cat "$PLATFORM_PID_FILE")
    kill "$pid" 2>/dev/null || true
    rm -f "$PLATFORM_PID_FILE"
  fi
  kill_port "$PLATFORM_PORT"
  success "agent-platform 已停止"
}

# ==============================================================================
# OpenClaw 服务
# ==============================================================================

start_openclaw() {
  if ! command_exists openclaw; then
    warn "openclaw 未安装，跳过 OpenClaw 服务"
    return
  fi

  info "启动 OpenClaw 实例..."

  local profiles=("" "--profile xiling" "--profile xiaolan")
  local names=("灵光" "小灵" "小蓝")
  local pids=()

  for i in "${!profiles[@]}"; do
    local port=${OPENCLAW_PORTS[$i]}
    ensure_port "${names[$i]}" "$port" || continue

    # shellcheck disable=SC2086
    openclaw ${profiles[$i]} gateway >> "$OPENCLAW_LOG" 2>&1 &
    pids+=($!)
    success "  ${names[$i]} → ws://127.0.0.1:${port} (PID: ${pids[$i]})"
  done

  # 保存所有 PID
  printf '%s\n' "${pids[@]}" > "$OPENCLAW_PID_FILE"
  echo ""
}

stop_openclaw() {
  info "停止 OpenClaw 实例..."
  if [ -f "$OPENCLAW_PID_FILE" ]; then
    while IFS= read -r pid; do
      kill "$pid" 2>/dev/null || true
    done < "$OPENCLAW_PID_FILE"
    rm -f "$OPENCLAW_PID_FILE"
  fi
  for port in "${OPENCLAW_PORTS[@]}"; do
    kill_port "$port"
  done
  success "OpenClaw 已停止"
}

# ==============================================================================
# 启动 / 停止所有
# ==============================================================================

start_all() {
  banner
  check_deps
  start_bridge
  sleep 1
  start_openclaw
  start_platform
  echo ""
  show_status
  echo ""
  success "所有服务启动完成！"
  echo ""
  info "访问地址: http://localhost:${PLATFORM_PORT}"
  info "Bridge:   http://localhost:${BRIDGE_PORT}/v1/models"
}

stop_all() {
  info "停止所有服务..."
  stop_platform
  stop_bridge
  stop_openclaw
  echo ""
  success "所有服务已停止"
}

# ==============================================================================
# 状态
# ==============================================================================

_service_status() {
  local name=$1 pid_file=$2 port=$3
  printf "  %-18s" "$name"
  if [ -f "$pid_file" ] && kill -0 "$(cat "$pid_file")" 2>/dev/null; then
    echo -e "${GREEN}运行中${NC} (PID: $(cat "$pid_file"), 端口: $port)"
  elif check_port "$port"; then
    echo -e "${YELLOW}运行中${NC} (端口: $port 有进程，但 PID 文件缺失)"
  else
    echo -e "${RED}未运行${NC}"
  fi
}

show_status() {
  echo ""
  echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
  echo "  服务状态"
  echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
  _service_status "agent-platform" "$PLATFORM_PID_FILE" "$PLATFORM_PORT"
  _service_status "agent-bridge"   "$BRIDGE_PID_FILE"   "$BRIDGE_PORT"

  # OpenClaw
  printf "  %-18s" "openclaw"
  if [ -f "$OPENCLAW_PID_FILE" ] && [ -s "$OPENCLAW_PID_FILE" ]; then
    local alive=0
    while IFS= read -r pid; do
      kill -0 "$pid" 2>/dev/null && alive=$((alive + 1))
    done < "$OPENCLAW_PID_FILE"
    if [ $alive -gt 0 ]; then
      echo -e "${GREEN}运行中${NC} ($alive 个实例)"
    else
      echo -e "${RED}未运行${NC}"
    fi
  else
    echo -e "${RED}未运行${NC}"
  fi

  echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
  echo ""
}

# ==============================================================================
# 日志 (tmux 分屏)
# ==============================================================================

view_logs() {
  if ! command_exists tmux; then
    error "tmux 未安装，无法分屏"
    info "macOS: brew install tmux"
    info "回退到实时日志 (platform):"
    tail -f "$PLATFORM_LOG"
    return
  fi

  local session="agent_dev_logs"
  tmux has-session -t "$session" 2>/dev/null && tmux kill-session -t "$session"

  echo ""
  info "启动 tmux 分屏日志..."
  echo "  Ctrl+b d  → 退出分屏（服务继续运行）"
  echo "  Ctrl+b [  → 滚动查看历史  q 退出"
  echo ""

  tmux new-session  -d -s "$session" -x "$(tput cols)" -y "$(tput lines)"

  # 左上：platform
  tmux send-keys -t "$session" "echo '=== agent-platform ===' && tail -f ${PLATFORM_LOG}" Enter
  # 右上：bridge
  tmux split-window -h -t "$session"
  tmux send-keys -t "$session" "echo '=== agent-bridge ===' && tail -f ${BRIDGE_LOG}" Enter
  # 左下：openclaw
  tmux split-window -v -t "$session:0.0"
  tmux send-keys -t "$session" "echo '=== openclaw ===' && tail -f ${OPENCLAW_LOG}" Enter

  tmux select-pane -t "$session:0.0"
  tmux attach-session -t "$session"
}

# ==============================================================================
# 主菜单 & 入口
# ==============================================================================

show_menu() {
  echo ""
  echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
  echo "  Agent Platform 开发环境"
  echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
  echo "  1) 启动所有服务"
  echo "  2) 停止所有服务"
  echo "  3) 重启所有服务"
  echo "  4) 查看状态"
  echo "  5) 分屏日志 (tmux)"
  echo "  ─────────────────────────────────────────"
  echo "  6) 仅启动 agent-bridge"
  echo "  7) 仅启动 agent-platform"
  echo "  8) 仅启动 OpenClaw"
  echo "  ─────────────────────────────────────────"
  echo "  0) 退出"
  echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
  echo ""
}

main() {
  local cmd=${1:-menu}

  case $cmd in
    start|all)
      start_all
      ;;
    stop)
      stop_all
      ;;
    restart)
      stop_all
      sleep 1
      start_all
      ;;
    status)
      show_status
      ;;
    logs)
      view_logs
      ;;
    bridge)
      check_deps
      start_bridge
      ;;
    platform)
      check_deps
      start_platform
      ;;
    openclaw)
      start_openclaw
      ;;
    help|-h|--help)
      echo "用法: $0 [命令]"
      echo ""
      echo "  start      启动所有服务"
      echo "  stop       停止所有服务"
      echo "  restart    重启所有服务"
      echo "  status     查看状态"
      echo "  logs       tmux 分屏日志"
      echo "  bridge     仅启动 agent-bridge"
      echo "  platform   仅启动 agent-platform"
      echo "  openclaw   仅启动 OpenClaw"
      ;;
    menu)
      banner
      check_deps

      while true; do
        show_status
        show_menu
        read -rp "请输入选项 [0-8]: " choice
        echo ""
        case $choice in
          1) start_all ;;
          2) stop_all ;;
          3) stop_all; sleep 1; start_all ;;
          4) show_status ;;
          5) view_logs ;;
          6) check_deps; start_bridge ;;
          7) check_deps; start_platform ;;
          8) start_openclaw ;;
          0) info "退出"; exit 0 ;;
          *) warn "无效选项" ;;
        esac
        echo ""
        read -rp "按 Enter 继续..."
      done
      ;;
    *)
      error "未知命令: $cmd"
      echo "使用 $0 help 查看帮助"
      exit 1
      ;;
  esac
}

main "$@"
