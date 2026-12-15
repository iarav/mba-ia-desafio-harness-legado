#!/usr/bin/env node
/**
 * Gates do Balcão.
 *
 * Um único comando roda todas as verificações (G1..G10 + regras próprias),
 * sem parar na primeira falha, e termina imprimindo uma linha por violação
 * no formato "<ID> <arquivo>" (dependência sem uso traz também o nome).
 *
 * Sai com código != 0 se qualquer regra falhar.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, normalize, relative, resolve, sep } from 'node:path'

const ROOT = process.cwd()
const rel = (p) => relative(ROOT, p).replace(/\\/g, '/')

// ---------------------------------------------------------------------------
// Coleta de arquivos
// ---------------------------------------------------------------------------

const SCAN_DIRS = ['api/src', 'web/src', 'api/prisma', 'api/test']

function walk(dir, out = []) {
  if (!existsSync(dir)) return out
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) {
      if (['node_modules', 'dist', '.vitest'].includes(e.name)) continue
      walk(p, out)
    } else if (/\.tsx?$/.test(e.name)) {
      out.push(p)
    }
  }
  return out
}

const allFiles = new Set()
for (const d of SCAN_DIRS) {
  for (const f of walk(join(ROOT, d))) allFiles.add(rel(f))
}

// Arquivos que compõem o "escopo" checado (sujeitos a "sem uso").
const inScope = (r) => r.startsWith('api/src/') || r.startsWith('web/src/')
const isTest = (r) => /\.test\.tsx?$/.test(r)

const ENTRY_POINTS = new Set([
  'api/src/main.ts',
  'api/src/jobs/triage-worker.ts',
  'web/src/main.tsx',
])

// ---------------------------------------------------------------------------
// Parsing de imports e exports
// ---------------------------------------------------------------------------

function stripComments(c) {
  return c.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
}

/** Extrai todos os especificadores de import/export de um arquivo. */
function extractSpecifiers(content) {
  const c = stripComments(content)
  const out = new Set()
  let m
  const fromRe = /\bfrom\s*['"]([^'"]+)['"]/g
  const sideRe = /\bimport\s*['"]([^'"]+)['"]/g
  const dynRe = /\bimport\s*\(\s*['"]([^'"]+)['"]/g
  while ((m = fromRe.exec(c))) out.add(m[1])
  while ((m = sideRe.exec(c))) out.add(m[1])
  while ((m = dynRe.exec(c))) out.add(m[1])
  return [...out]
}

/** Resolve um especificador relativo para um caminho rel. ao repo, se existir. */
function resolveSpec(fromRel, spec) {
  if (!spec.startsWith('.')) return null
  const base = normalize(resolve(ROOT, dirname(fromRel), spec))
  const candidates = [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]
  for (const cand of candidates) {
    const r = rel(cand)
    if (allFiles.has(r)) return r
  }
  return null
}

/** Nomes exportados por um módulo. */
function extractExports(content) {
  const c = stripComments(content)
  const names = new Set()
  if (/\bexport\s+default\b/.test(c)) names.add('default')
  let m
  const named = /\bexport\s+(?:declare\s+)?(?:async\s+)?(?:function|const|class|type|interface|let|var|enum)\s+([A-Za-z_$][\w$]*)/g
  while ((m = named.exec(c))) names.add(m[1])
  const list = /\bexport\s*(?:type\s*)?\{([^}]*)\}/g
  while ((m = list.exec(c))) {
    for (const part of m[1].split(',')) {
      const name = part.trim().split(/\s+as\s+/)[0].trim()
      if (name) names.add(name)
    }
  }
  return names
}

/**
 * Nomes importados de cada módulo resolvido.
 * Retorna array de { spec, names: string[], isNamespace, isDefault }.
 */
function extractImportedNames(content) {
  const c = stripComments(content)
  const out = []
  let m
  const named = /\bimport\s*(?:type\s*)?\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g
  while ((m = named.exec(c))) {
    const names = m[1].split(',').map((s) => s.trim().split(/\s+as\s+/)[0].trim()).filter(Boolean)
    out.push({ spec: m[2], names, isNamespace: false, isDefault: false })
  }
  const def = /\bimport\s*(?:type\s*)?([A-Za-z_$][\w$]*)\s*from\s*['"]([^'"]+)['"]/g
  while ((m = def.exec(c))) {
    out.push({ spec: m[2], names: [], isNamespace: false, isDefault: true })
  }
  const ns = /\bimport\s*\*\s*as\s*([A-Za-z_$][\w$]*)\s*from\s*['"]([^'"]+)['"]/g
  while ((m = ns.exec(c))) {
    out.push({ spec: m[2], names: [], isNamespace: true, isDefault: false })
  }
  const reexport = /\bexport\s*(?:type\s*)?\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g
  while ((m = reexport.exec(c))) {
    const names = m[1].split(',').map((s) => s.trim().split(/\s+as\s+/)[0].trim()).filter(Boolean)
    out.push({ spec: m[2], names, isNamespace: false, isDefault: false })
  }
  const star = /\bexport\s*\*\s*from\s*['"]([^'"]+)['"]/g
  while ((m = star.exec(c))) {
    out.push({ spec: m[1], names: [], isNamespace: true, isDefault: false })
  }
  return out
}

// Pré-computa o conteúdo de cada arquivo (uma leitura só).
const contents = new Map()
const specsByFile = new Map()
const exportsByFile = new Map()
const importsByFile = new Map()
for (const f of allFiles) {
  const content = readFileSync(join(ROOT, f), 'utf8')
  contents.set(f, content)
  specsByFile.set(f, extractSpecifiers(content))
  exportsByFile.set(f, extractExports(content))
  importsByFile.set(f, extractImportedNames(content))
}

// ---------------------------------------------------------------------------
// Acumulador de violações
// ---------------------------------------------------------------------------

const findings = new Set() // "ID <arquivo> [extra]"

function add(id, file, extra = '') {
  findings.add(`${id} ${file}${extra ? ' ' + extra : ''}`)
}

// ---------------------------------------------------------------------------
// Subprocessos (tsc / eslint / vitest) via binários locais
// ---------------------------------------------------------------------------

function sh(pkg, bin, args) {
  return spawnSync(process.execPath, [join(ROOT, pkg, 'node_modules', bin), ...args], {
    cwd: join(ROOT, pkg),
    encoding: 'utf8',
  })
}

// G1 — zero erro de tipo
function checkG1() {
  for (const pkg of ['api', 'web']) {
    const res = sh(pkg, 'typescript/bin/tsc', ['--noEmit', '-p', 'tsconfig.json'])
    const re = /^(.+?)\(\d+,\d+\): error TS\d+:/gm
    let m
    const files = new Set()
    while ((m = re.exec(res.stdout))) {
      const f = normalize(resolve(join(ROOT, pkg), m[1]))
      files.add(rel(f))
    }
    for (const f of files) add('G1', f)
  }
}

// G2 — lint sem erro e sem warning
function checkG2() {
  for (const pkg of ['api', 'web']) {
    const res = sh(pkg, 'eslint/bin/eslint.js', ['src', '--format', 'json'])
    let parsed = []
    try {
      parsed = JSON.parse(res.stdout)
    } catch {
      parsed = []
    }
    for (const file of parsed) {
      if (file.messages && file.messages.length > 0) {
        add('G2', rel(file.filePath))
      }
    }
  }
}

// G3 — testes unitários passam
function checkG3() {
  const res = sh('api', 'vitest/vitest.mjs', ['run', '--reporter=json'])
  const reportPath = join(ROOT, 'api', '.vitest', 'json', 'output.json')
  let parsed = null
  try {
    parsed = JSON.parse(readFileSync(reportPath, 'utf8'))
  } catch {
    parsed = null
  }
  if (parsed && Array.isArray(parsed.testResults)) {
    for (const t of parsed.testResults) {
      if (t.status === 'failed') add('G3', rel(t.name))
    }
  } else if (res.status !== 0) {
    add('G3', 'api/src')
  }
}

// ---------------------------------------------------------------------------
// G4..G8 — limites de importação e de env
// ---------------------------------------------------------------------------

const RESOLVE = (base) => normalize(resolve(ROOT, base))

function checkG4G6G7G8() {
  for (const file of allFiles) {
    if (!inScope(file)) continue
    for (const spec of specsByFile.get(file)) {
      const abs = spec.startsWith('.') ? normalize(resolve(ROOT, dirname(file), spec)) : null

      // G4 — http/ não importa @prisma/client nem repositories/
      if (file.startsWith('api/src/http/')) {
        if (spec === '@prisma/client' || (abs && abs.startsWith(RESOLVE('api/src/repositories') + sep))) {
          add('G4', file)
        }
      }

      // G6 — services/ não importa express, multer nem http/
      if (file.startsWith('api/src/services/')) {
        if (spec === 'express' || spec === 'multer' || (abs && abs.startsWith(RESOLVE('api/src/http') + sep))) {
          add('G6', file)
        }
      }

      // G7 — pacote openai só em integrations/
      if (spec === 'openai' && !file.startsWith('api/src/integrations/')) {
        add('G7', file)
      }

      // G8 — nada em web/ importa de api/
      if (file.startsWith('web/') && abs && abs.startsWith(RESOLVE('api') + sep)) {
        add('G8', file)
      }
    }
  }
}

function checkG5() {
  for (const file of allFiles) {
    const content = stripComments(contents.get(file))
    if (file.startsWith('api/src/') && !file.startsWith('api/src/config/')) {
      if (content.includes('process.env')) add('G5', file)
    }
    if (file.startsWith('web/src/') && !file.startsWith('web/src/config/')) {
      if (content.includes('import.meta.env')) add('G5', file)
    }
  }
}

// ---------------------------------------------------------------------------
// G9 — imports circulares (Tarjan SCC)
// ---------------------------------------------------------------------------

function checkG9() {
  for (const scope of ['api/src', 'web/src']) {
    const nodes = [...allFiles].filter((f) => f.startsWith(scope + '/'))
    const index = new Map(nodes.map((f, i) => [f, i]))
    const adj = new Map(nodes.map((f) => [f, []]))
    for (const f of nodes) {
      for (const spec of specsByFile.get(f)) {
        const r = resolveSpec(f, spec)
        if (r && index.has(r)) adj.get(f).push(r)
      }
    }

    // Tarjan
    let idx = 0
    const stack = []
    const onStack = new Set()
    const idxOf = new Map()
    const low = new Map()
    const sccs = []

    function strong(v) {
      idxOf.set(v, idx)
      low.set(v, idx)
      idx++
      stack.push(v)
      onStack.add(v)
      for (const w of adj.get(v)) {
        if (!idxOf.has(w)) {
          strong(w)
          low.set(v, Math.min(low.get(v), low.get(w)))
        } else if (onStack.has(w)) {
          low.set(v, Math.min(low.get(v), idxOf.get(w)))
        }
      }
      if (low.get(v) === idxOf.get(v)) {
        const scc = []
        let w
        do {
          w = stack.pop()
          onStack.delete(w)
          scc.push(w)
        } while (w !== v)
        if (scc.length > 1 || (scc.length === 1 && adj.get(scc[0]).includes(scc[0]))) {
          sccs.push(scc)
        }
      }
    }

    for (const v of nodes) if (!idxOf.has(v)) strong(v)

    for (const scc of sccs) {
      for (const f of scc) add('G9', f)
    }
  }
}

// ---------------------------------------------------------------------------
// G10 — arquivo sem uso, export sem uso, dependência sem uso
// ---------------------------------------------------------------------------

function checkG10() {
  // Arquivos candidatos a "sem uso" (escopo, não-teste, não-entry)
  const candidates = [...allFiles].filter(
    (f) => inScope(f) && !isTest(f) && !ENTRY_POINTS.has(f),
  )

  // Roots (origens de importação): entradas + testes + fora do escopo (prisma/test)
  const roots = [...allFiles].filter(
    (f) => ENTRY_POINTS.has(f) || (inScope(f) && isTest(f)) || (!inScope(f)),
  )

  // (1) Arquivo sem uso — alcance a partir das roots
  const reachable = new Set()
  const stack = [...roots]
  while (stack.length) {
    const cur = stack.pop()
    if (reachable.has(cur)) continue
    reachable.add(cur)
    for (const spec of specsByFile.get(cur)) {
      const r = resolveSpec(cur, spec)
      if (r && !reachable.has(r)) stack.push(r)
    }
  }
  for (const f of candidates) {
    if (!reachable.has(f)) add('G10', f)
  }

  // (2) Export sem uso (inclui tipo)
  const usedExports = new Set() // "rel#nome"
  const namespaceUsed = new Set() // "rel" (import * as / export * from)
  for (const f of allFiles) {
    for (const imp of importsByFile.get(f)) {
      const r = resolveSpec(f, imp.spec)
      if (!r) continue
      if (imp.isNamespace) {
        namespaceUsed.add(r)
      } else if (imp.isDefault) {
        usedExports.add(`${r}#default`)
      } else {
        for (const n of imp.names) usedExports.add(`${r}#${n}`)
      }
    }
  }
  for (const f of candidates) {
    for (const name of exportsByFile.get(f)) {
      if (!usedExports.has(`${f}#${name}`) && !namespaceUsed.has(f)) {
        add('G10', f, name)
      }
    }
  }

  // (3) Dependência declarada sem uso
  for (const pkg of ['api', 'web']) {
    const pkgJson = JSON.parse(readFileSync(join(ROOT, pkg, 'package.json'), 'utf8'))
    const deps = pkgJson.dependencies || {}
    const allSpecs = new Set()
    for (const f of allFiles) {
      for (const s of specsByFile.get(f)) allSpecs.add(s)
    }
    for (const dep of Object.keys(deps)) {
      const used = [...allSpecs].some((s) => s === dep || s.startsWith(dep + '/'))
      if (!used) add('G10', `${pkg}/package.json`, dep)
    }
  }
}

// ---------------------------------------------------------------------------
// Regras próprias
//
// R1 — repositories não podem importar de services/http/integrations/jobs/utils.
// R2 — domain não pode importar nada fora de domain (camada mais interna).
// ---------------------------------------------------------------------------

function checkOwnRules() {
  for (const file of allFiles) {
    if (!inScope(file)) continue
    for (const spec of specsByFile.get(file)) {
      const abs = spec.startsWith('.') ? normalize(resolve(ROOT, dirname(file), spec)) : null
      if (!abs) continue

      if (file.startsWith('api/src/repositories/')) {
        const forbidden = ['api/src/services', 'api/src/http', 'api/src/integrations', 'api/src/jobs', 'api/src/utils']
        if (forbidden.some((d) => abs.startsWith(RESOLVE(d) + sep))) add('R1', file)
      }

      if (file.startsWith('api/src/domain/')) {
        if (abs.startsWith(RESOLVE('api/src') + sep) && !abs.startsWith(RESOLVE('api/src/domain') + sep)) {
          add('R2', file)
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Execução
// ---------------------------------------------------------------------------

checkG1()
checkG2()
checkG3()
checkG4G6G7G8()
checkG5()
checkG9()
checkG10()
checkOwnRules()

const ordered = [...findings].sort()
for (const line of ordered) console.log(line)

if (ordered.length > 0) process.exit(1)
console.log('gates: todas as regras passaram')
process.exit(0)
