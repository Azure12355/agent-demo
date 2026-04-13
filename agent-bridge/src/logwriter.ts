/**
 * logwriter.ts — 日志文件增量写入
 * 所有日志追加到 logs/ 目录，不覆盖旧日志
 */

import fs from 'fs'
import path from 'path'

const LOG_DIR = path.resolve(process.cwd(), '../logs')

// 确保目录存在
fs.mkdirSync(LOG_DIR, { recursive: true })

// 各 channel 对应文件
const CHANNELS: Record<string, string> = {
  agents:   path.join(LOG_DIR, 'agents.log'),
  dispatch: path.join(LOG_DIR, 'dispatch.log'),
  bridge:   path.join(LOG_DIR, 'bridge.log'),
}

function getLogFile(channel: string): string {
  return CHANNELS[channel] ?? path.join(LOG_DIR, `${channel}.log`)
}

export function writeLog(channel: string, line: string) {
  const file = getLogFile(channel)
  const ts = new Date().toISOString().replace('T', ' ').slice(0, 23)
  const entry = `[${ts}] ${line}\n`
  fs.appendFileSync(file, entry, 'utf8')
}

/** bridge 自身的 console.log 重定向到 bridge.log */
export function redirectConsoleToBridgeLog() {
  const origLog = console.log.bind(console)
  const origErr = console.error.bind(console)
  const origWarn = console.warn.bind(console)

  const fmt = (level: string, args: unknown[]) =>
    `[${level}] ` + args.map(a => typeof a === 'string' ? a : JSON.stringify(a)).join(' ')

  console.log = (...args) => {
    origLog(...args)
    writeLog('bridge', fmt('INFO', args))
  }
  console.error = (...args) => {
    origErr(...args)
    writeLog('bridge', fmt('ERROR', args))
  }
  console.warn = (...args) => {
    origWarn(...args)
    writeLog('bridge', fmt('WARN', args))
  }
}
