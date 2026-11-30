import type { Vitest, TestCase, TestModule } from 'vitest/node'
import type { DatabaseSync, StatementSync, SQLInputValue } from 'node:sqlite'
import { createHash, randomUUID } from 'node:crypto'
import path from 'node:path'
import { checkJournalBudget, database } from './store.js'

function clean(value: unknown, limit: number) {
  return String(value ?? '').slice(0, 65536)
    .replace(/\x1b\[[0-9;]*[a-z]/gi, '')
    .replace(/\b(?:bearer|basic)\s+\S+/gi, '[redacted]')
    .replace(/([a-z][\w+.-]*:\/\/)[^\s/]+@/gi, '$1[redacted]@')
    .replace(/((?:password|passwd|token|api[_-]?key|secret|authorization)["']?\s*[:=]\s*)(["'])(?:\\.|(?!\2).)*?(?:\2|$)/gi, '$1[redacted]')
    .replace(/((?:password|passwd|token|api[_-]?key|secret|authorization)["']?\s*[:=]\s*)["']?[^\s,;]+/gi, '$1[redacted]')
    .replace(/\b(?:gh[pousr]_|github_pat_|npm_|sk-|AKIA|AIza)[\w-]+/g, '[redacted]')
    .replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, limit)
}
function relative(root: string, file: string) {
  const name = path.relative(root, file)
  return !name || name.startsWith('..' + path.sep) || name === '..' || path.isAbsolute(name) ? '' : clean(name.split(path.sep).join('/'), 512)
}
function digest(value: string) { return createHash('sha256').update(value).digest('hex') }

export default class Reporter {
  private root = process.cwd()
  private db: DatabaseSync | null = null
  private insert!: StatementSync
  private insertComparison!: StatementSync
  private pending: { values: SQLInputValue[]; comparison?: [string,string] }[] = []
  private run = ''
  private timer?: NodeJS.Timeout
  private warned = false
  onInit(ctx: Vitest) { this.root = ctx.config.root }
  guard(fn: () => void) {
    try { fn() } catch (error) {
      const quota = error instanceof Error && ('errcode' in error && Number(error.errcode) % 256 === 13 || error.message === 'Test history write-ahead log limit reached')
      if (!this.warned) console.error(quota
        ? '[testsight] Storage limit reached. Recording stopped; test execution continues.'
        : '[testsight] Recording unavailable. Test execution continues.')
      this.warned = true
      clearTimeout(this.timer)
      this.timer = undefined
      this.pending = []
      try {
        if (this.run) this.db?.prepare("UPDATE runs SET status='partial' WHERE id=?").run(this.run)
      } catch {}
      try { this.db?.close() } catch {}
      this.db = null
    }
  }
  onTestRunStart() {
    if (process.env.CI && process.env.TESTSIGHT_ENABLE !== '1') return
    this.run = ''
    this.warned = false
    this.guard(() => {
      this.db = database(this.root, true)
      this.pending = []
      checkJournalBudget(this.root, this.db)
      this.run = randomUUID()
      this.db!.prepare("INSERT INTO runs VALUES (?,?,'running',NULL)").run(this.run, Date.now())
      this.insert = this.db!.prepare('INSERT OR REPLACE INTO cases VALUES (?,?,?,?,?,?,?,?,?)')
      this.insertComparison = this.db!.prepare('INSERT INTO comparisons VALUES (?,?,?,?)')
    })
  }
  onTestCaseResult(test: TestCase) {
    if (!this.db) return
    this.guard(() => {
      const result = test.result()
      const status = result?.state
      if (status !== 'passed' && status !== 'failed' && status !== 'skipped') { this.db!.prepare('UPDATE runs SET note=? WHERE id=?').run('Unrecognized test state', this.run); return }
      const err = result.errors?.[0]
      const file = relative(this.root,test.module.moduleId)
      const frames = (err?.stacks ?? []).slice(0, 100).map(f => {
        const local = relative(this.root, f.file)
        return local && !local.includes('node_modules/') ? local + ':' + Number(f.line) + ':' + Number(f.column) : ''
      }).filter(Boolean).slice(0, 8)
      const message = err ? clean(String(err.message ?? '').split(/\r?\n/)[0], 600) : ''
      const signature = [clean(err?.name,100),message.replace(/\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi,'<id>'),frames[0] || file]
      this.pending.push({
        values: [this.run, digest(test.id), clean(test.fullName,350), file,status, test.diagnostic()?.duration ?? 0,message,frames.join('\n'),status === 'failed' ? digest(JSON.stringify(signature)) : null],
        comparison: status === 'failed' && typeof err?.expected === 'string' && typeof err.actual === 'string'
          ? [clean(err.expected, 1200), clean(err.actual, 1200)] : undefined,
      })
      if (this.pending.length >= 128) this.flush()
      else if (!this.timer) this.timer = setTimeout(() => this.guard(() => this.flush()), 25)
    })
  }
  flush() {
    clearTimeout(this.timer)
    this.timer = undefined
    if (!this.pending.length) return
    const db = this.db!
    checkJournalBudget(this.root, db)
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const {values, comparison} of this.pending) {
        this.insert.run(...values)
        if (comparison) this.insertComparison.run(values[0], values[1], ...comparison)
      }
      this.db!.exec('COMMIT')
      this.pending = []
    } catch (error) {
      try { db.exec('ROLLBACK') } catch {}
      throw error
    }
  }
  onTestRunEnd(modules: ReadonlyArray<TestModule>, errors: ReadonlyArray<{message?: string}>, reason: string) {
    if (!this.db) return
    this.guard(() => {
      this.flush()
      const err = errors[0] ?? modules.flatMap(m => [...m.errors()])[0]
      const note = err ? clean(String(err.message).split(/\r?\n/)[0],600) : null
      this.db!.prepare('UPDATE runs SET status=?,note=coalesce(?,note) WHERE id=?').run(reason,note,this.run)
      this.db!.close()
      this.db = null
    })
  }
}

