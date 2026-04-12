// 每个 Agent 的主题色调色板，涵盖蓝、紫、绿、青、粉等，避免都用橙色
export const AGENT_THEME_COLORS = [
  '#3B82F6', // 蓝
  '#8B5CF6', // 紫
  '#10B981', // 翠绿
  '#06B6D4', // 青
  '#EC4899', // 粉
  '#F59E0B', // 琥珀
  '#EF4444', // 红
  '#6366F1', // 靛蓝
  '#14B8A6', // 蒂尔
  '#F97316', // 橙
]

// 根据当前 agents 数量循环分配主题色
export function pickThemeColor(existingCount: number): string {
  return AGENT_THEME_COLORS[existingCount % AGENT_THEME_COLORS.length]
}

// 把主题色转为带透明度的背景色（用于气泡背景等）
export function withAlpha(hex: string, alpha: number): string {
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)
  return `rgba(${r},${g},${b},${alpha})`
}
