/**
 * tools.ts — 工具定义 + 执行器
 *
 * 工具在 bridge 本机执行，赋予 Claude 操作文件/运行命令的能力。
 * 这就是 Claude Code CLI 的核心能力所在。
 */

import { execSync } from 'child_process'
import { readFileSync, writeFileSync, existsSync } from 'fs'
import { resolve } from 'path'
import type Anthropic from '@anthropic-ai/sdk'

// ─── 工具定义（发给 Claude 的 schema） ────────────────────────────────────────

export const TOOL_DEFINITIONS: Anthropic.Tool[] = [
  {
    name: 'read_file',
    description: '读取文件内容',
    input_schema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '文件路径（相对或绝对）' },
      },
      required: ['path'],
    },
  },
  {
    name: 'write_file',
    description: '写入或覆盖文件内容',
    input_schema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '文件路径' },
        content: { type: 'string', description: '写入的内容' },
      },
      required: ['path', 'content'],
    },
  },
  {
    name: 'bash',
    description: '在 shell 中执行命令，返回 stdout+stderr（本机执行，谨慎使用）',
    input_schema: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Shell 命令' },
        cwd: { type: 'string', description: '工作目录（可选，默认当前目录）' },
      },
      required: ['command'],
    },
  },
  {
    name: 'list_files',
    description: '列出目录中的文件和子目录',
    input_schema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: '目录路径，默认为当前目录' },
      },
    },
  },
  {
    name: 'search_files',
    description: '在目录中搜索匹配关键词的文件行',
    input_schema: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: '搜索关键词或正则' },
        path: { type: 'string', description: '搜索目录，默认当前目录' },
        glob: { type: 'string', description: '文件过滤，如 "*.ts"，默认所有文件' },
      },
      required: ['pattern'],
    },
  },
]

// ─── 工具执行器 ────────────────────────────────────────────────────────────────

type ToolInput = Record<string, string>

export function executeTool(name: string, input: ToolInput): string {
  try {
    switch (name) {
      case 'read_file': {
        const p = resolve(input.path)
        if (!existsSync(p)) return `文件不存在: ${p}`
        const content = readFileSync(p, 'utf-8')
        return content.length > 12000
          ? content.slice(0, 12000) + '\n... (内容过长已截断)'
          : content
      }

      case 'write_file': {
        writeFileSync(resolve(input.path), input.content, 'utf-8')
        return `✅ 已写入: ${input.path}`
      }

      case 'bash': {
        const result = execSync(input.command, {
          encoding: 'utf-8',
          timeout: 30000,
          cwd: input.cwd ? resolve(input.cwd) : process.cwd(),
          stdio: ['pipe', 'pipe', 'pipe'],
        })
        return result.slice(0, 8000) || '(命令无输出)'
      }

      case 'list_files': {
        const dir = input.path ?? '.'
        const out = execSync(`ls -la ${resolve(dir)}`, { encoding: 'utf-8', timeout: 5000 })
        return out
      }

      case 'search_files': {
        const dir = input.path ?? '.'
        const glob = input.glob ? `--include="${input.glob}"` : ''
        const pattern = input.pattern.replace(/"/g, '\\"')
        const cmd = `grep -r "${pattern}" "${resolve(dir)}" ${glob} -n --max-count=5 2>/dev/null || echo "未找到匹配"`
        return execSync(cmd, { encoding: 'utf-8', timeout: 10000 }).slice(0, 5000)
      }

      default:
        return `未知工具: ${name}`
    }
  } catch (err: unknown) {
    const e = err as { stdout?: string; stderr?: string; message?: string }
    return (e.stdout ?? '') + (e.stderr ?? '') || `错误: ${e.message}`
  }
}
