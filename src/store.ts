import { DatabaseSync } from 'node:sqlite'
import { lstatSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export function regular(file: string) {
  const stat = lstatSync(file, { throwIfNoEntry: false })
  if (stat && (!stat.isFile() || stat.nlink !== 1)) throw new Error('Unsafe file: ' + path.basename(file))
  return Boolean(stat)
}

export function dataDir(root: string, create = false) {
  const dir = path.join(root, '.testsight')
  if (create) mkdirSync(dir, { recursive: true, mode: 0o700 })
  const stat = lstatSync(dir, { throwIfNoEntry: false })
  if (stat && !stat.isDirectory()) throw new Error('Unsafe .testsight directory')
  if (create) {
    try { writeFileSync(path.join(dir,'.gitignore'),'*\n',{flag:'wx',mode:0o600}) }
    catch (err) { if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err }
  }
  return dir
}

export function database(root: string, write: true): DatabaseSync
export function database(root: string, write?: false): DatabaseSync | null
export function database(root: string, write = false) {
  const file = path.join(dataDir(root, write), 'results.sqlite')
  for (const suffix of ['-wal', '-shm', '-journal']) regular(file + suffix)
  if (!regular(file) && !write) return null
  const db = new DatabaseSync(file, { readOnly: !write })
  try {
    db.exec('PRAGMA busy_timeout=1000; PRAGMA foreign_keys=ON')
    if (write) {
      const pageSize = Number(db.prepare('PRAGMA page_size').get()?.page_size)
      const pages = Math.floor(64 * 1024 * 1024 / pageSize)
      db.exec(`PRAGMA journal_mode=WAL; PRAGMA max_page_count=${pages}; PRAGMA journal_size_limit=4194304`)
      db.exec("CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, started INTEGER NOT NULL, status TEXT NOT NULL, note TEXT); CREATE TABLE IF NOT EXISTS cases (run TEXT REFERENCES runs(id) ON DELETE CASCADE, id TEXT, name TEXT, file TEXT, status TEXT, ms REAL, message TEXT, frames TEXT, symptom TEXT, PRIMARY KEY(run,id)); CREATE INDEX IF NOT EXISTS grouped ON cases(run,status,symptom); DELETE FROM runs WHERE started < (unixepoch()-2592000)*1000")
      db.exec('CREATE TABLE IF NOT EXISTS comparisons (run TEXT, id TEXT, expected TEXT NOT NULL, actual TEXT NOT NULL, PRIMARY KEY(run,id), FOREIGN KEY(run,id) REFERENCES cases(run,id) ON DELETE CASCADE)')
    }
    return db
  } catch (error) { db.close(); throw error }
}

// A reader can pin the WAL. Stop new result batches if SQLite cannot reclaim it.
export function checkJournalBudget(root: string, db: DatabaseSync, maxBytes = 8 * 1024 * 1024) {
  const wal = path.join(dataDir(root), 'results.sqlite-wal')
  if ((lstatSync(wal, {throwIfNoEntry:false})?.size ?? 0) < maxBytes) return
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  if ((lstatSync(wal, {throwIfNoEntry:false})?.size ?? 0) >= maxBytes) throw new Error('Test history write-ahead log limit reached')
}

export function summary(db: DatabaseSync | null, run?: string) {
  const row = db && (run ? db.prepare('SELECT * FROM runs WHERE id=?').get(run)
    : db.prepare('SELECT * FROM runs ORDER BY started DESC,rowid DESC LIMIT 1').get())
  if (!row) return { run: null }
  const counts = { passed: 0, failed: 0, skipped: 0 }
  for (const item of db.prepare('SELECT status,count(*) AS n FROM cases WHERE run=? GROUP BY status').all(row.id)) { if (item.status === 'passed' || item.status === 'failed' || item.status === 'skipped') counts[item.status] = Number(item.n) }
  return { run: String(row.id), started: row.started, status: row.status, note: row.note, counts }
}

export function groups(db: DatabaseSync | null, run: string, offset = 0) {
  return db ? db.prepare("SELECT symptom AS id, min(message) AS message, count(*) AS count FROM cases WHERE run=? AND status='failed' GROUP BY symptom ORDER BY count DESC,symptom LIMIT 20 OFFSET ?").all(run, offset) : []
}
export function failures(db: DatabaseSync | null, run: string | null, group: string | null, offset = 0) {
  return db ? db.prepare("SELECT id,name,file FROM cases WHERE run=? AND symptom=? ORDER BY file,name,id LIMIT 30 OFFSET ?").all(run,group,offset) : []
}
export function testResults(db: DatabaseSync | null, run: string | null, status: string | null, group: string | null, offset: number) {
  if (!db) return { rows: [], more: false }
  const rows = db.prepare(`
    SELECT id, name, file, status, ms FROM cases
    WHERE run = ? AND (? IS NULL OR status = ?) AND (? IS NULL OR symptom = ?)
    ORDER BY CASE status WHEN 'failed' THEN 0 WHEN 'passed' THEN 1 ELSE 2 END, file, name, id
    LIMIT 31 OFFSET ?
  `).all(run, status, status, group, group, offset)
  return { rows: rows.slice(0, 30), more: rows.length > 30 }
}
export function detail(db: DatabaseSync | null,run: string | null,id: string | null) {
  const failure = db?.prepare("SELECT name,file,ms,message,frames FROM cases WHERE run=? AND id=? AND status='failed'").get(run,id)
  if (!db || !failure) return null
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='comparisons'").get()) return failure
  return { ...failure, ...db.prepare('SELECT expected,actual FROM comparisons WHERE run=? AND id=?').get(run,id) }
}

