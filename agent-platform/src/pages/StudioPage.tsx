import { useAgentStore } from '../store/agentStore'
import { useEffect, useState, useRef, type RefObject, type CSSProperties } from 'react'
import MessageBubble from '../components/Chat/MessageBubble'
import MessageInput from '../components/Chat/MessageInput'

// ─── Pixel color palette ───────────────────────────────────────────────
const C = {
  floor: '#E8DCC8',        // warm wood floor
  floorAlt: '#DDD0B8',     // alternating tile
  wall: '#8B7355',         // brown wall
  wallLight: '#A08060',
  wallDark: '#6B5840',
  wallTop: '#5A4530',
  carpet: '#7B9E87',       // meeting room carpet (sage green)
  carpetDark: '#6A8A75',
  carpetMeeting: '#6B8F9E', // meeting room blue-grey carpet
  desk: '#C8A87A',         // desk surface
  deskDark: '#A88A5A',
  chair: '#4A6FA5',        // chair blue
  chairDark: '#3A5A8A',
  chairSeat: '#5A82C0',
  plant: '#4CAF50',
  plantDark: '#388E3C',
  plantPot: '#FF7043',
  sofa: '#C97B5A',         // sofa orange-brown
  sofaDark: '#A0603A',
  sofaSeat: '#E8956A',
  table: '#C8A87A',
  monitor: '#2A2A3A',
  monitorScreen: '#4AF',
  whiteboard: '#F5F5F0',
  whiteboardFrame: '#888',
  window: '#87CEEB',
  windowFrame: '#8B7355',
  door: '#A0703A',
  doorFrame: '#7A5020',
  rug: '#9B6B9B',          // lounge rug
  rugAlt: '#8A5A8A',
  coffee: '#6B4226',
  coffeeCounter: '#B8906A',
  partition: '#CCBBAA',    // office partitions
}

const PX = 3  // pixel unit size (3px per unit, slightly smaller)

// ─── Pixel primitives ─────────────────────────────────────────────────
function Pixel({ x, y, w = 1, h = 1, color, style }: {
  x: number; y: number; w?: number; h?: number; color: string; style?: CSSProperties
}) {
  return (
    <div style={{
      position: 'absolute',
      left: x * PX, top: y * PX,
      width: w * PX, height: h * PX,
      backgroundColor: color,
      ...style,
    }} />
  )
}

function PixelRect({ x, y, w, h, fill, border }: {
  x: number; y: number; w: number; h: number; fill: string; border?: string
}) {
  return (
    <>
      <Pixel x={x} y={y} w={w} h={h} color={fill} />
      {border && <>
        <Pixel x={x} y={y} w={w} h={1} color={border} />
        <Pixel x={x} y={y + h - 1} w={w} h={1} color={border} />
        <Pixel x={x} y={y} w={1} h={h} color={border} />
        <Pixel x={x + w - 1} y={y} w={1} h={h} color={border} />
      </>}
    </>
  )
}

// ─── Furniture components ─────────────────────────────────────────────

// Conference table (long oval-ish)
function ConferenceTable({ x, y }: { x: number; y: number }) {
  return (
    <>
      <PixelRect x={x} y={y} w={22} h={10} fill={C.table} border={C.deskDark} />
      <Pixel x={x + 1} y={y + 1} w={20} h={8} color={C.desk} />
      <Pixel x={x + 2} y={y + 2} w={18} h={6} color="#D4B48A" />
      {/* chairs around table */}
      {[2, 6, 10, 14, 18].map(cx => (
        <PixelRect key={`ct${cx}`} x={x + cx} y={y - 3} w={3} h={3} fill={C.chairSeat} border={C.chairDark} />
      ))}
      {[2, 6, 10, 14, 18].map(cx => (
        <PixelRect key={`cb${cx}`} x={x + cx} y={y + 10} w={3} h={3} fill={C.chairSeat} border={C.chairDark} />
      ))}
    </>
  )
}

// Office desk with monitor
function OfficeDeskLeft({ x, y }: { x: number; y: number }) {
  return (
    <>
      <PixelRect x={x} y={y} w={14} h={8} fill={C.desk} border={C.deskDark} />
      <Pixel x={x + 1} y={y + 1} w={12} h={6} color={C.table} />
      {/* monitor */}
      <PixelRect x={x + 2} y={y - 5} w={6} h={4} fill={C.monitor} border="#1A1A2A" />
      <Pixel x={x + 3} y={y - 4} w={4} h={2} color={C.monitorScreen} />
      <Pixel x={x + 4} y={y - 1} w={2} h={1} color={C.monitor} />
      {/* keyboard */}
      <PixelRect x={x + 2} y={y + 2} w={5} h={2} fill="#AAA" border="#888" />
      {/* chair */}
      <PixelRect x={x + 4} y={y + 9} w={4} h={4} fill={C.chairSeat} border={C.chairDark} />
    </>
  )
}

// Sofa (L-shape or straight)
function Sofa({ x, y, dir = 'h' }: { x: number; y: number; dir?: 'h' | 'v' }) {
  if (dir === 'h') return (
    <>
      <PixelRect x={x} y={y} w={16} h={6} fill={C.sofa} border={C.sofaDark} />
      <Pixel x={x + 1} y={y + 1} w={14} h={4} color={C.sofaSeat} />
      <PixelRect x={x} y={y - 3} w={16} h={3} fill={C.sofaDark} border={C.sofaDark} />
      <Pixel x={x + 1} y={y - 2} w={14} h={2} color={C.sofa} />
    </>
  )
  return (
    <>
      <PixelRect x={x} y={y} w={6} h={16} fill={C.sofa} border={C.sofaDark} />
      <Pixel x={x + 1} y={y + 1} w={4} h={14} color={C.sofaSeat} />
      <PixelRect x={x - 3} y={y} w={3} h={16} fill={C.sofaDark} border={C.sofaDark} />
      <Pixel x={x - 2} y={y + 1} w={2} h={14} color={C.sofa} />
    </>
  )
}

// Coffee table
function CoffeeTable({ x, y }: { x: number; y: number }) {
  return (
    <>
      <PixelRect x={x} y={y} w={8} h={5} fill="#D4A06A" border="#A07840" />
      <Pixel x={x + 1} y={y + 1} w={6} h={3} color="#E0B880" />
      {/* coffee cups */}
      <Pixel x={x + 2} y={y + 1} w={2} h={2} color={C.coffee} />
      <Pixel x={x + 5} y={y + 1} w={2} h={2} color={C.coffee} />
    </>
  )
}

// Plant
function Plant({ x, y, size = 1 }: { x: number; y: number; size?: number }) {
  const s = size
  return (
    <>
      <PixelRect x={x} y={y + 2 * s} w={3 * s} h={2 * s} fill={C.plantPot} border="#E64A19" />
      <Pixel x={x + s} y={y + s} w={s} h={s} color={C.plantDark} />
      <Pixel x={x} y={y} w={s} h={s} color={C.plant} />
      <Pixel x={x + s} y={y} w={s} h={s} color="#66BB6A" />
      <Pixel x={x + 2 * s} y={y} w={s} h={s} color={C.plant} />
      <Pixel x={x} y={y + s} w={s} h={s} color={C.plantDark} />
      <Pixel x={x + 2 * s} y={y + s} w={s} h={s} color={C.plantDark} />
    </>
  )
}

// Whiteboard
function Whiteboard({ x, y, w = 12, h = 7 }: { x: number; y: number; w?: number; h?: number }) {
  return (
    <>
      <PixelRect x={x} y={y} w={w} h={h} fill={C.whiteboard} border={C.whiteboardFrame} />
      <Pixel x={x + 1} y={y + 2} w={w - 4} h={1} color="#DDD" />
      <Pixel x={x + 2} y={y + 4} w={w - 6} h={1} color="#DDD" />
      <Pixel x={x + 1} y={y + 1} w={3} h={1} color="#E57373" />
      <Pixel x={x + 5} y={y + 1} w={4} h={1} color="#64B5F6" />
    </>
  )
}

// Coffee machine / water cooler
function CoffeeMachine({ x, y }: { x: number; y: number }) {
  return (
    <>
      <PixelRect x={x} y={y} w={5} h={8} fill="#888" border="#555" />
      <Pixel x={x + 1} y={y + 1} w={3} h={3} color="#AAA" />
      <Pixel x={x + 2} y={y + 4} w={1} h={1} color="#FF5A2D" />
      <Pixel x={x + 1} y={y + 5} w={3} h={2} color="#666" />
    </>
  )
}

// Partition / divider
function Partition({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  return (
    <>
      <PixelRect x={x} y={y} w={w} h={h} fill={C.partition} border="#BBB0A0" />
      <Pixel x={x + 1} y={y + 1} w={w - 2} h={h - 2} color="#D5C8BC" />
    </>
  )
}

// Floor tile pattern
function FloorSection({ x, y, w, h, color1, color2 }: {
  x: number; y: number; w: number; h: number; color1: string; color2: string
}) {
  const tiles = []
  for (let ty = 0; ty < h; ty += 4) {
    for (let tx = 0; tx < w; tx += 4) {
      const alt = ((tx / 4) + (ty / 4)) % 2 === 0
      tiles.push(<Pixel key={`${tx}-${ty}`} x={x + tx} y={y + ty} w={4} h={4} color={alt ? color1 : color2} />)
    }
  }
  return <>{tiles}</>
}

// ─── Zone label ──────────────────────────────────────────────────────
function ZoneLabel({ x, y, text }: { x: number; y: number; text: string }) {
  return (
    <div style={{
      position: 'absolute',
      left: x * PX, top: y * PX,
      fontFamily: '"Press Start 2P", monospace',
      fontSize: '6px',
      color: 'rgba(0,0,0,0.35)',
      pointerEvents: 'none',
      whiteSpace: 'nowrap',
      letterSpacing: '0.5px',
    }}>
      {text}
    </div>
  )
}

// ─── Agent lobster sprite ─────────────────────────────────────────────
const ZONE_POSITIONS: Record<string, { x: number; y: number }[]> = {
  meeting:  [{ x: 28, y: 38 }, { x: 40, y: 38 }, { x: 52, y: 38 }, { x: 28, y: 52 }, { x: 40, y: 52 }],
  working:  [{ x: 90, y: 34 }, { x: 110, y: 34 }, { x: 90, y: 58 }, { x: 110, y: 58 }, { x: 130, y: 34 }],
  lounge:   [{ x: 172, y: 104 }, { x: 188, y: 104 }, { x: 204, y: 104 }, { x: 172, y: 118 }, { x: 188, y: 118 }],
  kitchen:  [{ x: 170, y: 38 }, { x: 183, y: 38 }, { x: 196, y: 38 }, { x: 170, y: 52 }, { x: 183, y: 52 }],
  door:     [{ x: 12, y: 68 }, { x: 12, y: 80 }, { x: 12, y: 92 }],
}

function getZoneForAgent(status: string, isDispatcher: boolean): string {
  if (isDispatcher) return 'meeting'
  if (status === 'working') return 'working'
  if (status === 'online') return 'lounge'
  if (status === 'connecting') return 'door'
  return 'kitchen'
}

function LobsterAgent({ x, y, name, status, isDispatcher, currentTask, seed }: {
  x: number; y: number; name: string; status: string; isDispatcher: boolean; currentTask?: string; seed?: string
}) {
  const STATUS_COLOR: Record<string, string> = {
    online: '#22C55E', working: '#F97316', connecting: '#EAB308', offline: '#6B7280', error: '#EF4444',
  }
  const STATUS_BG: Record<string, string> = {
    online: 'rgba(34,197,94,0.15)', working: 'rgba(249,115,22,0.18)', connecting: 'rgba(234,179,8,0.15)',
    offline: 'rgba(107,114,128,0.12)', error: 'rgba(239,68,68,0.15)',
  }
  const STATUS_ZH: Record<string, string> = {
    online: '空闲', working: '工作中', connecting: '连接中', offline: '离线', error: '错误',
  }

  const dotColor = STATUS_COLOR[status] ?? '#6B7280'
  const isWorking = status === 'working'
  const isOffline = status === 'offline'

  // 截断任务文本，适配气泡宽度
  const taskText = currentTask ? (currentTask.length > 16 ? currentTask.slice(0, 16) + '…' : currentTask) : ''

  return (
    <div style={{
      position: 'absolute',
      left: x * PX - 20,
      top: y * PX - 60,
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      gap: 0,
      zIndex: 20,
      transition: 'left 1.5s cubic-bezier(0.4,0,0.2,1), top 1.5s cubic-bezier(0.4,0,0.2,1)',
      filter: isOffline ? 'grayscale(1) opacity(0.35)' : 'none',
    }}>

      {/* ── 任务气泡（working 时显示） ── */}
      <div style={{
        position: 'relative',
        maxWidth: '90px',
        marginBottom: '3px',
        opacity: isWorking && taskText ? 1 : 0,
        transform: isWorking && taskText ? 'translateY(0) scale(1)' : 'translateY(4px) scale(0.92)',
        transition: 'opacity 0.25s ease, transform 0.25s ease',
        pointerEvents: 'none',
      }}>
        <div style={{
          backgroundColor: '#FFFFFF',
          border: '1.5px solid rgba(0,0,0,0.10)',
          borderRadius: '8px',
          padding: '4px 7px',
          boxShadow: '0 2px 8px rgba(0,0,0,0.14), 0 0 0 1px rgba(249,115,22,0.15)',
          fontFamily: '"Press Start 2P", monospace',
          fontSize: '5px',
          color: '#1A1A1A',
          lineHeight: '1.7',
          whiteSpace: 'nowrap',
          letterSpacing: '0.2px',
          animation: isWorking ? 'bubblePop 0.3s ease' : 'none',
        }}>
          {taskText || '处理中…'}
        </div>
        {/* 气泡尾巴（三角形朝下，指向角色） */}
        <div style={{
          position: 'absolute',
          bottom: '-5px',
          left: '50%',
          transform: 'translateX(-50%)',
          width: 0,
          height: 0,
          borderLeft: '4px solid transparent',
          borderRight: '4px solid transparent',
          borderTop: '5px solid #FFFFFF',
          filter: 'drop-shadow(0 1px 1px rgba(0,0,0,0.08))',
        }} />
        {/* 气泡尾巴描边 */}
        <div style={{
          position: 'absolute',
          bottom: '-7px',
          left: '50%',
          transform: 'translateX(-50%)',
          width: 0,
          height: 0,
          borderLeft: '5px solid transparent',
          borderRight: '5px solid transparent',
          borderTop: '6px solid rgba(0,0,0,0.10)',
          zIndex: -1,
        }} />
      </div>

      {/* ── 名字 + 状态标签 ── */}
      <div style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '2px',
        marginBottom: '3px',
      }}>
        {/* 名字行（调度员加皇冠+高亮底色） */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '2px',
          backgroundColor: isDispatcher ? 'rgba(234,179,8,0.22)' : 'rgba(0,0,0,0.62)',
          border: isDispatcher ? '1px solid rgba(234,179,8,0.5)' : '1px solid rgba(255,255,255,0.08)',
          borderRadius: '3px',
          padding: '2px 5px',
        }}>
          {isDispatcher && (
            <span style={{ fontSize: '7px', lineHeight: 1 }}>👑</span>
          )}
          <span style={{
            fontFamily: '"Press Start 2P", monospace',
            fontSize: '5.5px',
            color: isDispatcher ? '#FDE68A' : '#FFFFFF',
            letterSpacing: '0.3px',
            whiteSpace: 'nowrap',
            maxWidth: '56px',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}>
            {name.slice(0, 8)}
          </span>
        </div>

        {/* 状态徽章 */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '2px',
          backgroundColor: STATUS_BG[status] ?? 'rgba(107,114,128,0.12)',
          border: `1px solid ${dotColor}40`,
          borderRadius: '20px',
          padding: '1px 5px',
        }}>
          {/* 状态圆点 */}
          <div style={{
            width: 4, height: 4,
            borderRadius: '50%',
            backgroundColor: dotColor,
            flexShrink: 0,
            boxShadow: isWorking ? `0 0 5px ${dotColor}` : `0 0 3px ${dotColor}80`,
            animation: isWorking ? 'dotPulse 1s ease-in-out infinite' : 'none',
          }} />
          <span style={{
            fontFamily: '"Press Start 2P", monospace',
            fontSize: '4.5px',
            color: dotColor,
            letterSpacing: '0.2px',
            whiteSpace: 'nowrap',
          }}>
            {STATUS_ZH[status] ?? status}
          </span>
        </div>
      </div>

      {/* ── 像素头像 ── */}
      <div style={{
        position: 'relative',
        width: 32, height: 32,
      }}>
        {/* working 时的光晕环 */}
        {isWorking && (
          <div style={{
            position: 'absolute',
            inset: '-3px',
            borderRadius: '50%',
            border: `2px solid ${dotColor}`,
            animation: 'ringPulse 1.2s ease-in-out infinite',
            pointerEvents: 'none',
          }} />
        )}
        <img
          src={`https://api.dicebear.com/7.x/pixel-art/svg?seed=${seed ?? name}&backgroundColor=transparent`}
          style={{
            width: 32, height: 32,
            imageRendering: 'pixelated',
            borderRadius: '4px',
            animation: isWorking ? 'agentBob 0.55s steps(2) infinite' : 'none',
          }}
          alt={name}
        />
      </div>
    </div>
  )
}

// ─── Main Scene ───────────────────────────────────────────────────────
const SCENE_W = 280
const SCENE_H = 180

export function PixelOffice({ containerRef }: { containerRef: RefObject<HTMLDivElement | null> }) {
  const agents = useAgentStore((s) => s.agents)
  const [agentPositions, setAgentPositions] = useState<Record<string, { x: number; y: number }>>({})
  const [scale, setScale] = useState(1)

  // Auto-scale scene to fit container
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const measure = () => {
      const scaleX = el.clientWidth / (SCENE_W * PX)
      const scaleY = el.clientHeight / (SCENE_H * PX)
      setScale(Math.min(scaleX, scaleY, 1.6))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [containerRef])

  // Assign positions based on status
  useEffect(() => {
    const zoneCounters: Record<string, number> = {}
    const positions: Record<string, { x: number; y: number }> = {}
    agents.forEach((agent) => {
      const zone = getZoneForAgent(agent.status, agent.isDispatcher)
      const idx = zoneCounters[zone] ?? 0
      zoneCounters[zone] = idx + 1
      const slots = ZONE_POSITIONS[zone]
      const slot = slots[idx % slots.length]
      positions[agent.id] = {
        x: slot.x + (idx >= slots.length ? (idx % 3) * 8 : 0),
        y: slot.y + (idx >= slots.length ? Math.floor(idx / 3) * 10 : 0),
      }
    })
    setAgentPositions(positions)
  }, [agents.map(a => a.status + a.id).join()])

  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Press+Start+2P&display=swap');
        @keyframes agentBob {
          0%  { transform: translateY(0px); }
          50% { transform: translateY(-2px); }
        }
        @keyframes dotPulse {
          0%, 100% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.7; transform: scale(1.4); }
        }
        @keyframes ringPulse {
          0%, 100% { opacity: 0.8; transform: scale(1); }
          50% { opacity: 0.3; transform: scale(1.15); }
        }
        @keyframes bubblePop {
          0%   { transform: scale(0.8); opacity: 0; }
          60%  { transform: scale(1.06); }
          100% { transform: scale(1); opacity: 1; }
        }
        @keyframes screenBlink {
          0%, 90%, 100% { opacity: 1; }
          95% { opacity: 0.7; }
        }
      `}</style>
      <div style={{
        position: 'relative',
        width: SCENE_W * PX,
        height: SCENE_H * PX,
        imageRendering: 'pixelated',
        flexShrink: 0,
        transform: `scale(${scale})`,
        transformOrigin: 'center center',
      }}>

        {/* ── FLOOR BASE ── */}
        <FloorSection x={0} y={0} w={SCENE_W} h={SCENE_H} color1={C.floor} color2={C.floorAlt} />

        {/* ── OUTER WALLS ── */}
        <Pixel x={0} y={0} w={SCENE_W} h={2} color={C.wallTop} />
        <Pixel x={0} y={0} w={2} h={SCENE_H} color={C.wallDark} />
        <Pixel x={SCENE_W - 2} y={0} w={2} h={SCENE_H} color={C.wallDark} />
        <Pixel x={0} y={SCENE_H - 2} w={SCENE_W} h={2} color={C.wallTop} />

        {/* ── ROOM DIVIDERS ── */}
        {/* Vertical: meeting | office */}
        <Partition x={72} y={2} w={2} h={80} />
        {/* Vertical: office | lounge+kitchen */}
        <Partition x={158} y={2} w={2} h={SCENE_H - 4} />
        {/* Horizontal: lounge | kitchen */}
        <Partition x={158} y={80} w={SCENE_W - 160} h={2} />
        {/* Door gaps */}
        <Pixel x={72} y={35} w={2} h={12} color={C.floor} />
        <Pixel x={158} y={55} w={2} h={12} color={C.floor} />
        <Pixel x={158} y={95} w={2} h={12} color={C.floor} />

        {/* ══ ZONE 1: MEETING ROOM (left) ══════════════════════════════ */}
        {/* Carpet */}
        <FloorSection x={4} y={4} w={66} h={SCENE_H - 8} color1={C.carpetMeeting} color2="#5E8090" />
        {/* Windows on left wall */}
        <PixelRect x={2} y={8} w={3} h={14} fill={C.window} border={C.windowFrame} />
        <Pixel x={3} y={9} w={1} h={12} color="#ADE8FF" />
        <PixelRect x={2} y={30} w={3} h={14} fill={C.window} border={C.windowFrame} />
        <PixelRect x={2} y={80} w={3} h={14} fill={C.window} border={C.windowFrame} />
        {/* Whiteboard */}
        <Whiteboard x={6} y={4} w={18} h={9} />
        {/* Conference table */}
        <ConferenceTable x={14} y={26} />
        {/* Plants in corners */}
        <Plant x={5} y={5} size={2} />
        <Plant x={58} y={5} size={2} />
        <Plant x={5} y={SCENE_H - 14} size={2} />
        {/* Projector screen */}
        <PixelRect x={8} y={14} w={20} h={1} fill="#EEE" border="#BBB" />
        <ZoneLabel x={6} y={2} text="// MEETING ROOM" />

        {/* ══ ZONE 2: OFFICE / WORKSTATIONS ════════════════════════════ */}
        {/* Carpet */}
        <FloorSection x={74} y={4} w={82} h={SCENE_H - 8} color1="#D8C8A8" color2="#C8B898" />
        {/* Windows top */}
        <PixelRect x={90} y={2} w={14} h={3} fill={C.window} border={C.windowFrame} />
        <PixelRect x={118} y={2} w={14} h={3} fill={C.window} border={C.windowFrame} />
        <PixelRect x={146} y={2} w={10} h={3} fill={C.window} border={C.windowFrame} />

        {/* Desk cluster 1 (top-left of office) */}
        <Partition x={74} y={22} w={40} h={2} />
        <OfficeDeskLeft x={78} y={8} />
        <OfficeDeskLeft x={98} y={8} />
        <OfficeDeskLeft x={118} y={8} />
        <OfficeDeskLeft x={138} y={8} />

        {/* Desk cluster 2 (middle) */}
        <Partition x={74} y={50} w={40} h={2} />
        <OfficeDeskLeft x={78} y={36} />
        <OfficeDeskLeft x={98} y={36} />
        <OfficeDeskLeft x={118} y={36} />
        <OfficeDeskLeft x={138} y={36} />

        {/* Desk cluster 3 (bottom) */}
        <Partition x={74} y={76} w={40} h={2} />
        <OfficeDeskLeft x={78} y={62} />
        <OfficeDeskLeft x={98} y={62} />
        <OfficeDeskLeft x={118} y={62} />
        <OfficeDeskLeft x={138} y={62} />

        {/* Bottom row facing wall */}
        <OfficeDeskLeft x={78} y={108} />
        <OfficeDeskLeft x={98} y={108} />
        <OfficeDeskLeft x={118} y={108} />
        <OfficeDeskLeft x={138} y={108} />

        {/* Plants between clusters */}
        <Plant x={152} y={20} size={1} />
        <Plant x={152} y={50} size={1} />
        <Plant x={152} y={80} size={1} />
        <ZoneLabel x={76} y={2} text="// OFFICE" />

        {/* ══ ZONE 3: KITCHEN / TEA AREA (top-right) ═══════════════════ */}
        <FloorSection x={160} y={4} w={SCENE_W - 162} h={74} color1="#D4C4B0" color2="#C4B4A0" />
        {/* Counter along right wall */}
        <PixelRect x={200} y={6} w={SCENE_W - 202} h={30} fill={C.coffeeCounter} border={C.deskDark} />
        <Pixel x={201} y={7} w={SCENE_W - 204} h={28} color="#CCA870" />
        {/* Sink */}
        <PixelRect x={204} y={10} w={8} h={6} fill="#A0C0D0" border="#80A0B0" />
        <Pixel x={207} y={11} w={2} h={4} color="#B0D0E0" />
        {/* Coffee machine */}
        <CoffeeMachine x={215} y={8} />
        {/* Microwave */}
        <PixelRect x={224} y={8} w={10} h={6} fill="#666" border="#444" />
        <Pixel x={225} y={9} w={7} h={4} color="#888" />
        <Pixel x={232} y={10} w={2} h={2} color="#FF5A2D" />
        {/* Table and chairs */}
        <PixelRect x={163} y={28} w={16} h={10} fill={C.table} border={C.deskDark} />
        <Pixel x={164} y={29} w={14} h={8} color={C.desk} />
        {[163, 169, 175].map(cx => (
          <PixelRect key={cx} x={cx} y={24} w={3} h={3} fill={C.chairSeat} border={C.chairDark} />
        ))}
        {[163, 169, 175].map(cx => (
          <PixelRect key={cx + 40} x={cx} y={38} w={3} h={3} fill={C.chairSeat} border={C.chairDark} />
        ))}
        <CoffeeTable x={164} y={50} />
        <Plant x={228} y={52} size={2} />
        <Plant x={163} y={56} size={1} />
        <ZoneLabel x={162} y={2} text="// KITCHEN" />

        {/* ══ ZONE 4: LOUNGE / BREAK AREA (bottom-right) ══════════════ */}
        <FloorSection x={160} y={84} w={SCENE_W - 162} h={SCENE_H - 86} color1={C.carpet} color2={C.carpetDark} />
        {/* Rug */}
        <FloorSection x={165} y={95} w={50} h={30} color1={C.rug} color2={C.rugAlt} />
        {/* Sofa set */}
        <Sofa x={166} y={87} dir="h" />
        <Sofa x={207} y={95} dir="v" />
        <CoffeeTable x={178} y={98} />
        {/* TV on wall */}
        <PixelRect x={160} y={86} w={16} h={9} fill={C.monitor} border="#1A1A2A" />
        <Pixel x={161} y={87} w={14} h={7} color="#3A3A5A" />
        <Pixel x={162} y={88} w={12} h={5} color="#2244AA" style={{ animation: 'screenBlink 4s infinite' }} />
        <Pixel x={163} y={90} w={8} h={2} color="#4466CC" />
        {/* Plants */}
        <Plant x={219} y={SCENE_H - 14} size={2} />
        <Plant x={230} y={86} size={2} />
        <ZoneLabel x={162} y={82} text="// LOUNGE" />

        {/* ── DOOR ── */}
        <PixelRect x={0} y={68} w={2} h={10} fill={C.door} border={C.doorFrame} />
        <Pixel x={1} y={71} w={1} h={1} color="#F0D080" />

        {/* ── AGENTS ── */}
        {agents.map((agent) => {
          const pos = agentPositions[agent.id]
          if (!pos) return null
          return (
            <LobsterAgent
              key={agent.id}
              x={pos.x}
              y={pos.y}
              name={agent.name}
              status={agent.status}
              isDispatcher={agent.isDispatcher}
              currentTask={agent.currentTask}
              seed={agent.avatarSeed ?? agent.name}
            />
          )
        })}

        {/* Empty state */}
        {agents.length === 0 && (
          <div style={{
            position: 'absolute',
            left: 4 * PX, top: (SCENE_H / 2 - 20) * PX,
            width: 68 * PX,
            textAlign: 'center',
            zIndex: 30,
            pointerEvents: 'none',
          }}>
            <div style={{ fontSize: '36px', marginBottom: '8px' }}>🦞</div>
            <div style={{ fontFamily: '"Press Start 2P", monospace', fontSize: '6px', color: 'rgba(255,255,255,0.6)', lineHeight: '2.2', textShadow: '0 1px 3px rgba(0,0,0,0.8)' }}>
              NO AGENTS<br />ONLINE
            </div>
          </div>
        )}
      </div>
    </>
  )
}

// ─── Studio Page: left chat + right pixel canvas ──────────────────────

export default function StudioPage() {
  const messages = useAgentStore((s) => s.groupMessages)
  const canvasRef = useRef<HTMLDivElement>(null)
  const bottomRef = useRef<HTMLDivElement>(null)

  const [chatWidth, setChatWidth] = useState(360)
  const isDragging = useRef(false)
  const startX = useRef(0)
  const startWidth = useRef(360)

  const onDragStart = (e: React.MouseEvent) => {
    isDragging.current = true
    startX.current = e.clientX
    startWidth.current = chatWidth
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'

    const onMove = (ev: MouseEvent) => {
      if (!isDragging.current) return
      const delta = ev.clientX - startX.current
      const newWidth = Math.max(260, Math.min(600, startWidth.current + delta))
      setChatWidth(newWidth)
    }
    const onUp = () => {
      isDragging.current = false
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
  }

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  return (
    <div style={{ display: 'flex', height: '100%', overflow: 'hidden' }}>
      {/* Left: Chat Panel */}
      <div style={{
        width: `${chatWidth}px`,
        flexShrink: 0,
        display: 'flex',
        flexDirection: 'column',
        borderRight: '1px solid #EBEBEB',
        backgroundColor: '#FFFFFF',
      }}>
        {/* Header */}
        <div style={{
          height: '48px',
          display: 'flex',
          alignItems: 'center',
          padding: '0 20px',
          borderBottom: '1px solid #F0F0F0',
          flexShrink: 0,
          gap: '8px',
        }}>
          <span style={{ fontSize: '16px' }}>🦞</span>
          <span style={{ fontSize: '14px', fontWeight: 600, color: '#1A1A1A' }}>工作室频道</span>
          <span style={{ fontSize: '11px', color: '#CCCCCC', marginLeft: '4px' }}>· 消息驱动龙虾行动</span>
        </div>

        {/* Messages */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '16px 20px' }}>
          {messages.length === 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginTop: '60px' }}>
              <div style={{ fontSize: '40px', marginBottom: '12px' }}>🦞</div>
              <p style={{ fontSize: '13px', color: '#AAAAAA', marginBottom: '4px' }}>发送消息驱动 Agent</p>
              <p style={{ fontSize: '11px', color: '#CCCCCC' }}>使用 @ 指定某个龙虾执行任务</p>
            </div>
          )}
          {messages.map((msg) => <MessageBubble key={msg.id} msg={msg} />)}
          <div ref={bottomRef} />
        </div>

        <MessageInput mode="group" forceCompact />
      </div>

      {/* Resize Handle */}
      <div
        onMouseDown={onDragStart}
        style={{
          width: '4px',
          flexShrink: 0,
          cursor: 'col-resize',
          backgroundColor: 'transparent',
          transition: 'background-color 0.15s',
          position: 'relative',
          zIndex: 10,
        }}
        onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.backgroundColor = 'rgba(99,102,241,0.3)' }}
        onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.backgroundColor = 'transparent' }}
      />

      {/* Right: Pixel Canvas */}
      <div
        ref={canvasRef}
        style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#12121F',
        background: 'radial-gradient(ellipse at 60% 40%, #1E1E3A 0%, #0D0D1A 100%)',
          overflow: 'hidden',
          position: 'relative',
        }}
      >
        <PixelOffice containerRef={canvasRef} />
      </div>
    </div>
  )
}
