#!/usr/bin/env node
/**
 * Sequoia Pro Zero-Hardcoding & Anti-AI-Slop 정적 검증 스크립트
 * 사용법:
 *   node scripts/verify-design-tokens.mjs            # 엄격 모드 (위반 시 exit 1)
 *   node scripts/verify-design-tokens.mjs --summary  # 파일별 요약만 출력
 */
import fs from 'node:fs'
import path from 'node:path'

const ROOT = process.cwd()
const TARGET_DIRS = ['src/components', 'src/app']
const WHITELIST_PALETTE_FILES = new Set([
  'src/config/palette.ts',
  'src/components/archive/boards/documentPaperPresets.ts',
])

const RULES = [
  {
    id: 'ai-slop',
    desc: '금지된 AI Slop 클래스 (gradient / clip-text / ping / blur-2xl·3xl / dot-pattern)',
    regex: /\b(?:bg-gradient-to-[trbl]{1,2}|bg-clip-text|animate-ping|blur-xl|blur-2xl|blur-3xl|bg-dot-pattern|bg-muted0|border-transparent\/[0-9]+)\b/g,
  },
  {
    id: 'hardcoded-palette',
    desc: '하드코딩된 Tailwind 팔레트 색상 (white/black/slate/gray/zinc/indigo/violet/purple/pink/blue/emerald/teal/orange/amber/rose/red)',
    regex: /\b(?:bg|text|border|ring|from|via|to|fill|stroke)-(?:white|black|slate|gray|zinc|neutral|stone|indigo|violet|purple|pink|blue|emerald|teal|cyan|sky|green|lime|yellow|orange|amber|rose|red)-(?:50|100|200|300|400|500|600|700|800|900|950)(?:\/[0-9]+)?\b|\b(?:bg|text|border)-(?:white|black)(?:\/[0-9]+)?\b/g,
    skipWhitelist: true,
  },
  {
    id: 'native-dialog',
    desc: '브라우저 네이티브 alert/confirm/prompt 호출 금지',
    regex: /\bwindow\.(?:alert|confirm|prompt)\s*\(/g,
  },
  {
    id: 'emoji-chrome',
    desc: 'UI 내 장식 이모지 아이콘 대용 금지',
    regex: /[🎉✨📋🔒]/g,
    skipEditorContent: true,
  },
  {
    id: 'dynamic-class-replace',
    desc: '동적 Tailwind 클래스 문자열 .replace() 조립 금지',
    regex: /className[^;\n]*\.replace\(/g,
  },
  {
    id: 'sub-11px-chrome',
    desc: '데스크톱 UI 내 11px 미만 초소형 텍스트 금지 (KBD 키캡 및 모바일 7열 달력 제외)',
    regex: /(?<![a-z0-9-]:)text-\[(?:[5-9]|10(?:\.\d+)?|10)px\]/g,
    skipSub11pxExceptions: true,
  },
]

const SUB11PX_EXCEPTIONS = new Set([
  'src/components/ui/command.tsx',
  'src/components/ui/tooltip.tsx',
  'src/components/calendar/CalendarHeader.tsx',
  'src/components/calendar/CalendarClient.tsx',
])

function walk(dir, results = []) {
  if (!fs.existsSync(dir)) return results
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      walk(full, results)
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      results.push(full)
    }
  }
  return results
}

const files = TARGET_DIRS.flatMap((d) => walk(path.join(ROOT, d)))
const violations = []

for (const abs of files) {
  const rel = path.relative(ROOT, abs).replace(/\\/g, '/')
  const content = fs.readFileSync(abs, 'utf8')
  const lines = content.split('\n')

  for (const rule of RULES) {
    if (rule.skipWhitelist && WHITELIST_PALETTE_FILES.has(rel)) continue
    if (rule.skipEditorContent && (rel.includes('boards/') || rel.includes('AnniversaryConfetti'))) continue
    if (rule.skipSub11pxExceptions && SUB11PX_EXCEPTIONS.has(rel)) continue

    lines.forEach((line, idx) => {
      if (/^\s*\/\//.test(line)) return
      if (
        rule.skipSub11pxExceptions &&
        (line.includes('<kbd') || line.includes('md:text-'))
      ) {
        return
      }
      const matches = [...line.matchAll(rule.regex)]
      if (matches.length > 0) {
        violations.push({
          file: rel,
          line: idx + 1,
          rule: rule.id,
          samples: matches.slice(0, 3).map((m) => m[0]),
        })
      }
    })
  }
}

const byRule = violations.reduce((acc, v) => {
  acc[v.rule] = (acc[v.rule] || 0) + 1
  return acc
}, {})

const byFile = violations.reduce((acc, v) => {
  acc[v.file] = (acc[v.file] || 0) + 1
  return acc
}, {})

const topFiles = Object.entries(byFile)
  .sort((a, b) => b[1] - a[1])
  .slice(0, 20)

console.log(
  JSON.stringify(
    {
      totalFilesScanned: files.length,
      totalViolations: violations.length,
      filesWithViolations: Object.keys(byFile).length,
      byRule,
      topFiles,
    },
    null,
    2,
  ),
)

if (!process.argv.includes('--summary') && violations.length > 0) {
  console.error('\n[verify-design-tokens] First 25 violations:')
  for (const v of violations.slice(0, 25)) {
    console.error(`  ${v.file}:${v.line} [${v.rule}] ${v.samples.join(', ')}`)
  }
}

if (process.argv.includes('--warn-only')) {
  process.exit(0)
}
process.exit(violations.length > 0 ? 1 : 0)
