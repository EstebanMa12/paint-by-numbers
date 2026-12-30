import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const srcDir = join(root, 'src')
const tokensFile = join(srcDir, 'theme', 'tokens.css')

const literalColor = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|\b(?:rgba?|hsla?)\s*\(/gi

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    return entry.isDirectory() ? walk(path) : [path]
  })
}

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '))
}

function lineOf(text, index) {
  return text.slice(0, index).split('\n').length
}

const files = walk(srcDir)
const cssFiles = files.filter((file) => file.endsWith('.css'))
const codeFiles = files.filter((file) => /\.tsx?$/.test(file))
const errors = []
const defined = new Set()
const used = []

function report(file, text, index, message) {
  errors.push(`${relative(root, file)}:${lineOf(text, index)} ${message}`)
}

for (const file of cssFiles) {
  const css = stripComments(readFileSync(file, 'utf8'))

  if (file !== tokensFile) {
    for (const match of css.matchAll(literalColor)) {
      report(file, css, match.index, `color literal «${match[0]}»: usa un token de src/theme/tokens.css`)
    }
  }
  for (const match of css.matchAll(/(--[\w-]+)\s*:/g)) {
    defined.add(match[1])
  }
  for (const match of css.matchAll(/var\(\s*(--[\w-]+)/g)) {
    used.push({ file, text: css, index: match.index, name: match[1] })
  }
}

for (const file of codeFiles) {
  const code = readFileSync(file, 'utf8')
  for (const match of code.matchAll(/['"](--[\w-]+)['"]\s*:/g)) {
    defined.add(match[1])
  }
  for (const match of code.matchAll(/var\(\s*(--[\w-]+)/g)) {
    used.push({ file, text: code, index: match.index, name: match[1] })
  }
  for (const match of code.matchAll(/themeColor\(\s*['"]([\w-]+)['"]\s*\)/g)) {
    used.push({ file, text: code, index: match.index, name: `--color-${match[1]}` })
  }
}

for (const { file, text, index, name } of used) {
  if (!defined.has(name)) {
    report(file, text, index, `variable CSS sin definir: ${name}`)
  }
}

if (errors.length > 0) {
  console.error(errors.join('\n'))
  process.exit(1)
}
