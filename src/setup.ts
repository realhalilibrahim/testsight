type RecordEntry = {file:string, added:string, kind:string, created:boolean, installedHash?:string, createdParent?:boolean, createdDir?:boolean}
type Edit = RecordEntry & {original:string|null, after:string|null}
import fs from 'node:fs'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { isDeepStrictEqual } from 'node:util'
import { createInterface } from 'node:readline/promises'
import { dataDir, regular } from './store.js'
import { codexDir, codexEdit, codexFile, undoCodex } from './codex-config.js'

const reporter = "'testsight/reporter'"
const entry = { command:'node',args:['./node_modules/testsight/src/cli.js','mcp'] }
const gitLine = '/.testsight/'
const configs = ['vitest','vite'].flatMap(x=>['ts','mts','cts','js','mjs','cjs'].map(ext=>x+'.config.'+ext))
const allowed = new Set([...configs,'.gitignore','.mcp.json',codexFile])
function validRecord(value: unknown): value is RecordEntry {
  if (!value || typeof value !== 'object') return false
  const item = value as Partial<RecordEntry>
  if (!item.file || !allowed.has(item.file) || typeof item.created !== 'boolean' ||
      typeof item.added !== 'string' || item.added.length > 512) return false
  if (item.file === '.gitignore') return item.kind === 'ignore' && ['/.testsight/\n','\n/.testsight/\n'].includes(item.added)
  if (item.file === codexFile) return item.kind === 'codex' && item.added.trimStart().startsWith('[mcp_servers.testsight]')
  if (item.file === '.mcp.json') return item.kind === 'mcp' && item.added.includes(JSON.stringify(entry))
  const reporters = "reporters: ['default', "+reporter+"]"
  return item.kind === 'config' && [reporters,'test: { '+reporters+' }','export default { test: { '+reporters+' } }\n'].includes(item.added)
}
function hash(text: string) { return createHash('sha256').update(text).digest('hex') }
function read(file: string) { return regular(file) ? fs.readFileSync(file,'utf8') : null }
function put(file: string,text: string | null) {
  if (text === null) { if (regular(file)) fs.unlinkSync(file); return }
  const tmp = file+'.'+randomUUID()+'.tmp'
  const mode = regular(file) ? fs.statSync(file).mode : 0o600
  fs.writeFileSync(tmp,text,{flag:'wx',mode})
  try { fs.renameSync(tmp,file) } finally { if (fs.existsSync(tmp)) fs.unlinkSync(tmp) }
}
function parseMcp(text: string | null) {
  const obj = JSON.parse(text ?? '{}')
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || ('mcpServers' in obj && (!obj.mcpServers || typeof obj.mcpServers !== 'object' || Array.isArray(obj.mcpServers)))) throw Error('Unexpected .mcp.json shape')
  return obj
}
function plan(root: string,agent: string) {
  const req = createRequire(path.join(root,'package.json'))
  req.resolve('vitest/package.json')
  req.resolve('testsight/reporter')
  if (!fs.existsSync(path.join(root,'node_modules/testsight/src/cli.js'))) throw Error('Install testsight in this project first.')
  const edits: Edit[] = []
  function insert(file:string,original:string | null,pos:number,added:string,kind:string) {
    const body = original ?? ''
    edits.push({file,original,after:body.slice(0,pos)+added+body.slice(pos),added,kind,created:original===null})
  }
  const config = configs.find(x => regular(path.join(root,x)))
  if (!config) insert('vitest.config.mjs',null,0,"export default { test: { reporters: ['default', "+reporter+"] } }\n",'config')
  else {
    const s = read(path.join(root,config))!
    if (!s.includes('testsight/reporter')) {
      const simple = s.match(/^\s*(?:import\s*\{\s*defineConfig\s*\}\s*from\s*['"]vitest\/config['"];?\s*)?export\s+default\s+(?:defineConfig\(\s*)?\{\s*(test\s*:\s*\{\s*)?(?=\})/)
      if (simple && /^\}\s*(?:\}\s*)?\)?\s*;?\s*$/.test(s.slice(simple[0].length))) {
        insert(config,s,simple[0].length,simple[1] ? "reporters: ['default', "+reporter+"]" : "test: { reporters: ['default', "+reporter+"] }",'config')
      } else console.log('Manual Vitest step in '+config+': add "testsight/reporter" to test.reporters, retaining existing reporters (default: ["default"]).')
    }
  }
  const ignore = read(path.join(root,'.gitignore'))
  if (!(ignore ?? '').split(/\r?\n/).some(s=>['.testsight/','/.testsight/'].includes(s))) insert('.gitignore',ignore,(ignore ?? '').length,(ignore && !ignore.endsWith('\n') ? '\n':'')+gitLine+'\n','ignore')
  if (agent !== 'claude') {
    codexDir(root)
    const edit = codexEdit(read(path.join(root,codexFile)))
    if (edit) edits.push({...edit,createdDir:!fs.existsSync(codexDir(root))})
  }
  if (agent === 'codex') return edits
  const old = read(path.join(root,'.mcp.json'))
  const obj = parseMcp(old)
  if (obj.mcpServers && Object.hasOwn(obj.mcpServers,'testsight')) {
    if (!isDeepStrictEqual(obj.mcpServers.testsight,entry)) throw Error('An unrelated testsight MCP entry already exists.')
  } else {
    const body = old ?? '{}'
    const parent = obj.mcpServers
    const match = parent ? /"mcpServers"\s*:\s*\{/.exec(body) : /\{/.exec(body)
    if (!match) throw Error('Cannot safely edit .mcp.json')
    const pos = match.index+match[0].length
    const added = parent ? '"testsight":'+JSON.stringify(entry)+(Object.keys(parent).length?',':'') :
      '"mcpServers":{"testsight":'+JSON.stringify(entry)+'}'+(Object.keys(obj).length?',':'')
    const after = body.slice(0,pos)+added+body.slice(pos)
    if (!isDeepStrictEqual(parseMcp(after),{...obj,mcpServers:{...parent,testsight:entry}})) throw Error('Cannot safely edit .mcp.json')
    edits.push({file:'.mcp.json',original:old,after,added,kind:'mcp',created:old===null,createdParent:!parent})
  }
  return edits
}
function undo(root:string,item:RecordEntry) {
  if (!allowed.has(item.file)) throw Error('Unexpected setup record')
  const current = read(path.join(root,item.file))
  if (current === null) return null
  if (item.file === codexFile) return undoCodex(current,item)
  if (item.kind === 'mcp') {
    const obj = parseMcp(current)
    if (!isDeepStrictEqual(obj.mcpServers?.testsight,entry)) return current
    delete obj.mcpServers.testsight
    if (item.createdParent && !Object.keys(obj.mcpServers).length) delete obj.mcpServers
    if (item.created && !Object.keys(obj).length) return null
    const restored = current.replace(item.added,'')
    try { if (isDeepStrictEqual(parseMcp(restored),obj)) return restored } catch {}
    return JSON.stringify(obj,null,2)+'\n'
  }
  if (item.created && current === item.added) return null
  if (item.kind === 'config' && (item.created || hash(current) !== item.installedHash)) {
    return current.replace(/(reporters\s*:\s*\[[^\]]*?),\s*(['"])testsight\/reporter\2/, '$1')
  }
  if (item.kind === 'ignore' && item.added.startsWith('\n') && !current.endsWith(item.added)) {
    return current.replace(item.added,'\n')
  }
  return current.replace(item.added,'')
}
export async function setup(root:string,remove:boolean,yes:boolean,agent='both') {
  if (!['claude','codex','both'].includes(agent)) throw Error('Choose --agent claude, codex or both.')
  const manifest = path.join(dataDir(root),'setup.json')
  const saved: unknown = JSON.parse(read(manifest) ?? '[]')
  if (!Array.isArray(saved) || !saved.every(validRecord)) throw Error('Unexpected setup record')
  if (remove && saved.some(item=>item.file===codexFile)) codexDir(root)
  const edits = remove ? saved.map(item=>({...item,original:read(path.join(root,item.file)),after:undo(root,item)})) : plan(root,agent)
  if (!edits.length) { console.log('No automatic configuration changes.'); return }
  for (const e of edits) console.log((remove?'Remove from ':'Update ')+e.file+'\n  '+e.added.trim())
  if (!yes) {
    if (!process.stdin.isTTY) throw Error('Review the changes above, then repeat with --yes.')
    const rl = createInterface({input:process.stdin,output:process.stdout})
    try { if (!/^y(es)?$/i.test(await rl.question('Apply changes? [y/N] '))) return } finally { rl.close() }
  }
  dataDir(root,true)
  const applied: Edit[] = []
  try {
    for (const e of edits) {
      if (e.file === codexFile && !remove) fs.mkdirSync(codexDir(root),{recursive:true,mode:0o700})
      const file = path.join(root,e.file)
      if (read(file)!==e.original) throw Error('Configuration changed during setup')
      if (e.after !== e.original) { put(file,e.after); applied.push(e) }
    }
    put(manifest,remove ? null : JSON.stringify([...saved,...edits.map(({original,after,...record})=>({...record,installedHash:hash(after ?? '')}))]))
  } catch (err) { for (const e of applied.reverse()) put(path.join(root,e.file),e.original); throw err }
  console.log(remove?'Configuration removed. Test history stays in .testsight/.':'Configured. Run your existing test command.')
  if (remove && saved.some(e=>e.file===codexFile && e.createdDir)) {
    const dir = codexDir(root)
    if (fs.existsSync(dir) && !fs.readdirSync(dir).length) fs.rmdirSync(dir)
  }
}

