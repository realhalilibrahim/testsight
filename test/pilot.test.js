import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { chromium } from 'playwright-core'
import { database, checkJournalBudget, summary, groups, failures, detail } from '../dist/store.js'
import { panel } from '../dist/panel.js'

const root = fileURLToPath(new URL('../',import.meta.url))
const cli = path.join(root,'src/cli.js')
const vitest = path.join(root,'node_modules/vitest/vitest.mjs')
function project(t) {
  const dir = fs.mkdtempSync(path.join(root,'.pilot-'))
  fs.mkdirSync(path.join(dir,'node_modules'))
  const installed = path.join(dir,'node_modules/testsight')
  fs.mkdirSync(installed)
  fs.copyFileSync(path.join(root,'package.json'),path.join(installed,'package.json'))
  fs.cpSync(path.join(root,'dist'),path.join(installed,'dist'),{recursive:true})
  fs.cpSync(path.join(root,'src'),path.join(installed,'src'),{recursive:true})
  t.after(()=>{
    assert.equal(path.dirname(dir),path.resolve(root))
    assert.ok(path.basename(dir).startsWith('.pilot-'))
    fs.rmSync(dir,{recursive:true,force:true})
  })
  fs.writeFileSync(path.join(dir,'package.json'),'{"type":"module","scripts":{"test":"vitest run"}}')
  return dir
}
function command(dir,...args) {
  const result = spawnSync(process.execPath,args,{cwd:dir,encoding:'utf8',env:{...process.env,TESTSIGHT_ENABLE:'1'},timeout:30000})
  assert.ifError(result.error)
  return result
}
function configure(dir,cmd='init') {
  const result = command(dir,cli,cmd,'--yes')
  assert.equal(result.status,0,result.stderr)
}
test('init previews, is idempotent, restores originals and preserves later edits', t => {
  const dir = project(t)
  const mcp = '{\n  "mcpServers": {"other":{"command":"other"}}\n}\n'
  const cfg = "import { defineConfig } from 'vitest/config'\nexport default defineConfig({ test: {} })\n"
  fs.writeFileSync(path.join(dir,'.mcp.json'),mcp)
  fs.writeFileSync(path.join(dir,'vitest.config.js'),cfg)
  fs.writeFileSync(path.join(dir,'.gitignore'),'coverage')
  assert.equal(command(dir,cli,'init').status,1)
  assert.equal(fs.existsSync(path.join(dir,'.testsight')),false)
  configure(dir); configure(dir); configure(dir,'remove')
  assert.equal(fs.readFileSync(path.join(dir,'.mcp.json'),'utf8'),mcp)
  assert.equal(fs.readFileSync(path.join(dir,'vitest.config.js'),'utf8'),cfg)
  assert.equal(fs.readFileSync(path.join(dir,'.gitignore'),'utf8'),'coverage')
  configure(dir)
  const file = path.join(dir,'vitest.config.js')
  fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace(']', '], retry: 2'))
  fs.appendFileSync(path.join(dir,'.gitignore'),'dist/\n')
  configure(dir,'remove')
  assert.match(fs.readFileSync(file,'utf8'),/retry: 2/)
  assert.doesNotMatch(fs.readFileSync(file,'utf8'),/testsight/)
  assert.equal(fs.readFileSync(path.join(dir,'.gitignore'),'utf8'),'coverage\ndist/\n')
})
test('Codex-only install preserves existing settings and handles repeated setup and removal', t=>{
  const dir = project(t)
  const cfg = path.join(dir,'.codex/config.toml')
  fs.mkdirSync(path.dirname(cfg))
  const old = '# personal settings\r\n[mcp_servers.other]\r\ncommand = "other"'
  fs.writeFileSync(cfg,old)
  for (let i=0;i<2;i++) assert.equal(command(dir,cli,'init','--agent','codex','--yes').status,0)
  assert.equal(fs.existsSync(path.join(dir,'.mcp.json')),false)
  assert.equal(fs.readFileSync(cfg,'utf8').split('[mcp_servers.testsight]').length,2)
  configure(dir,'remove')
  assert.equal(fs.readFileSync(cfg,'utf8'),old)
  configure(dir)
  fs.appendFileSync(cfg,'[mcp_servers.new]\r\ncommand = "new"\r\n')
  configure(dir,'remove')
  assert.equal(fs.readFileSync(cfg,'utf8'),old+'\r\n[mcp_servers.new]\r\ncommand = "new"\r\n')
  configure(dir)
  fs.appendFileSync(cfg,'startup_timeout_sec = 20\n')
  configure(dir,'remove')
  assert.match(fs.readFileSync(cfg,'utf8'),/startup_timeout_sec = 20/)
})
test('Codex conflicts stop setup before writes and Claude-only setup leaves Codex alone',t=>{
  const dir = project(t)
  const cfg = path.join(dir,'.codex/config.toml')
  fs.mkdirSync(path.dirname(cfg))
  const old = '[mcp_servers."testsight"]\ncommand = "custom"\n'
  fs.writeFileSync(cfg,old)
  assert.equal(command(dir,cli,'init','--yes').status,1)
  assert.equal(fs.existsSync(path.join(dir,'.mcp.json')),false)
  assert.equal(fs.existsSync(path.join(dir,'vitest.config.mjs')),false)
  assert.equal(command(dir,cli,'init','--agent','claude','--yes').status,0)
  assert.equal(fs.readFileSync(cfg,'utf8'),old)
})
test('invalid setup metadata stops removal before configuration changes', t=>{
  const dir=project(t)
  configure(dir)
  const file=path.join(dir,'vitest.config.mjs')
  const original=fs.readFileSync(file,'utf8')
  const manifest=path.join(dir,'.testsight/setup.json')
  for (const invalid of ['{', JSON.stringify([{file:'vitest.config.mjs',kind:'ignore',added:'invalid',created:true}])]) {
    fs.writeFileSync(manifest,invalid)
    assert.equal(command(dir,cli,'remove','--yes').status,1)
    assert.equal(fs.readFileSync(file,'utf8'),original)
  }
})
test('readers handle empty history; concurrent run IDs and read-only access remain isolated',t=>{
  const dir=project(t)
  assert.equal(database(dir),null)
  assert.equal(fs.existsSync(path.join(dir,'.testsight')),false)
  const writer=database(dir,true)
  const reader=database(dir)
  try {
    const put=writer.prepare('INSERT INTO runs VALUES (?,?,?,NULL)')
    put.run('first',Date.now(),'running')
    put.run('second',Date.now()+1,'running')
    assert.equal(summary(reader).run,'second')
    assert.equal(summary(reader,'first').status,'running')
    assert.equal(summary(reader,'unknown').run,null)
    assert.throws(()=>reader.prepare('UPDATE runs SET status=? WHERE id=?').run('done','first'),/readonly/i)
  } finally {reader.close(); writer.close()}
})
test('retention removes expired runs and SQLite rejects non-regular storage',t=>{
  const dir=project(t)
  const db=database(dir,true)
  db.prepare('INSERT INTO runs VALUES (?,?,?,NULL)').run('expired',0,'passed')
  db.close()
  const reopened=database(dir,true)
  try {assert.equal(summary(reopened,'expired').run,null)} finally {reopened.close()}
  const file=path.join(dir,'.testsight/results.sqlite')
  fs.linkSync(file,path.join(dir,'second-name.sqlite'))
  assert.throws(()=>database(dir,true),/Unsafe file/)
})
test('damaged history does not change a successful Vitest result',t=>{
  const dir=project(t)
  configure(dir)
  fs.writeFileSync(path.join(dir,'.testsight/results.sqlite'),'unreadable fixture')
  fs.writeFileSync(path.join(dir,'case.test.js'),"import {it} from 'vitest'; it('ok',()=>{})")
  const result=command(dir,vitest,'run')
  assert.equal(result.status,0)
  assert.match(result.stderr,/Recording unavailable/)
  assert.equal(fs.readFileSync(path.join(dir,'.testsight/results.sqlite'),'utf8'),'unreadable fixture')
})
test('unavailable storage preserves passing and failing exit codes without the panel', t=>{
  const dir=project(t)
  configure(dir)
  fs.renameSync(path.join(dir,'.testsight'),path.join(dir,'saved'))
  fs.writeFileSync(path.join(dir,'.testsight'),'unavailable')
  for (const expected of [0,1]) {
    fs.writeFileSync(path.join(dir,'case.test.js'),"import {it,expect} from 'vitest'; it('case',()=>expect(0).toBe("+expected+"))")
    const base=command(dir,vitest,'run','--reporter=default')
    const monitored=command(dir,vitest,'run')
    assert.equal(base.status,expected)
    assert.equal(monitored.status,base.status)
    assert.match(monitored.stderr,/Recording unavailable/)
  }
})
test('10,000 Vitest results persist; sensitive messages are masked and different error sites stay distinct',t=>{
  const dir=project(t)
  configure(dir)
  fs.writeFileSync(path.join(dir,'large.test.js'),[
    "import {test} from 'vitest'",
    "test.each(Array.from({length:9998},(_,i)=>i))('check %i',()=>{})",
    "test('first site',()=>{ throw Error('Bearer example-private-value') })",
    "test('second site',()=>{ throw Error('Bearer example-private-value') })"
  ].join('\n'))
  const result=command(dir,vitest,'run','--reporter=dot','--reporter=testsight/reporter')
  assert.equal(result.status,1)
  const db=database(dir)
  try {
    const s=summary(db)
    assert.deepEqual(s.counts,{passed:9998,failed:2,skipped:0})
    const all=groups(db,s.run)
    assert.equal(all.length,2)
    for (const g of all) {
      assert.equal(g.message,'[redacted]')
      const [row]=failures(db,s.run,g.id)
      assert.equal(detail(db,s.run,row.id).message,'[redacted]')
    }
  } finally { db.close() }
})
test('panel expires links and sessions and recovers after throttling',async t=>{
  const dir=project(t)
  let time=0
  const log=t.mock.method(console,'log',()=>{})
  const server=await panel(dir,false,()=>time)
  const code=new URL(log.mock.calls[0].arguments[0]).hash.slice(1)
  log.mock.restore()
  t.after(()=>{server.closeAllConnections();return new Promise(resolve=>server.close(resolve))})
  const origin='http://127.0.0.1:'+server.address().port
  const login = () => fetch(origin+'/login',{method:'POST',headers:{origin,'x-testsight-code':code}})
  for (let i=0;i<120;i++) assert.equal((await fetch(origin+'/summary')).status,401)
  const limited=await fetch(origin+'/summary')
  assert.equal(limited.status,429)
  assert.equal(limited.headers.get('retry-after'),'60')
  time=60000
  assert.equal((await fetch(origin+'/summary')).status,401)
  const session=await login()
  assert.equal(session.status,200)
  const headers={'x-testsight-session':await session.text()}
  const summary=()=>fetch(origin+'/summary',{headers})
  for (let i=0;i<360;i++) {
    const response=await summary()
    assert.equal(response.status,200)
    await response.text()
  }
  assert.equal((await summary()).status,429)
  time+=60000
  assert.equal((await summary()).status,200)
  time=3660000
  assert.equal((await summary()).status,401)

  const nextLog=t.mock.method(console,'log',()=>{})
  const next=await panel(dir,false,()=>time)
  const url=new URL(nextLog.mock.calls[0].arguments[0])
  nextLog.mock.restore()
  t.after(()=>{next.closeAllConnections();return new Promise(resolve=>next.close(resolve))})
  time+=10*60000
  assert.equal((await fetch(url.origin+'/login',{method:'POST',headers:{origin:url.origin,'x-testsight-code':url.hash.slice(1)}})).status,403)
})
test('SQLite limits new pages and can reclaim journal space',t=>{
  const dir=project(t)
  const db=database(dir,true)
  try {
    const {max_page_count}=db.prepare('PRAGMA max_page_count').get()
    const {page_size}=db.prepare('PRAGMA page_size').get()
    assert.equal(max_page_count * page_size,64 * 1024 * 1024)
    db.exec('CREATE TABLE quota_probe (value BLOB)')
    assert.throws(()=>db.exec('INSERT INTO quota_probe VALUES (zeroblob(67108864))'),/full/i)
    checkJournalBudget(dir,db,1)
    assert.equal(db.prepare('SELECT count(*) AS n FROM quota_probe').get().n,0)
  } finally {db.close()}
})
test('browser and stdio MCP follow a real Vitest run, with shared errors and protected details', {timeout:90000},async t=>{
  const dir=project(t)
  configure(dir)
  fs.copyFileSync(path.join(root,'examples/pilot/sample.test.js'),path.join(dir,'sample.test.js'))
  fs.writeFileSync(path.join(dir,'checkpoint.test.js'),"import fs from 'node:fs'; import {test} from 'vitest'; test('live checkpoint', async()=>{while(!fs.existsSync('release')) await new Promise(r=>setTimeout(r,100))},65000)")
  const server=spawn(process.execPath,[cli,'open','--no-browser'],{cwd:dir,stdio:['ignore','pipe','inherit']})
  try {
    const [line]=await once(server.stdout,'data')
    const link=line.toString().trim()
    const origin=new URL(link).origin
    assert.equal((await fetch(origin+'/summary')).status,401)
    assert.equal((await fetch(origin+'/login',{method:'POST',body:'unused'})).status,413)
    assert.equal((await fetch(origin+'/summary',{headers:{Origin:'https://example.org'}})).status,403)
    const edge='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
    const browser=await chromium.launch(fs.existsSync(edge) ? {executablePath:edge} : {})
    try {
      const page=await browser.newPage()
      await page.goto(link)
      await page.getByText('Waiting for a test run').waitFor()
      assert.equal(new URL(page.url()).hash,'')
      assert.equal((await page.context().cookies()).length,0)
      assert.equal((await fetch(origin+'/login',{method:'POST',headers:{origin,'x-testsight-code':new URL(link).hash.slice(1)}})).status,403)
      const invalidPage=await page.evaluate(async()=> (await fetch('/summary?offset=-1',{headers:{'x-testsight-session':sessionStorage.getItem('testsight')}})).status)
      assert.equal(invalidPage,400)
      const theme = page.getByLabel('Theme', {exact:true})
      const surface = () => page.evaluate(()=>getComputedStyle(document.documentElement).backgroundColor)
      await page.emulateMedia({colorScheme:'light'})
      assert.equal(await theme.inputValue(),'dark')
      const dark = await surface()
      await theme.selectOption('system')
      await page.reload()
      assert.equal(await theme.inputValue(),'system')
      const light = await surface()
      assert.notEqual(light,dark)
      await page.emulateMedia({colorScheme:'dark'})
      assert.equal(await surface(),dark)
      await theme.selectOption('dark')
      await page.reload()
      await page.getByText('Waiting for a test run').waitFor()
      assert.equal(await theme.inputValue(),'dark')
      assert.equal(await surface(),dark)
      const runner=spawn(process.execPath,[vitest,'run','--maxWorkers=2'],{cwd:dir,stdio:'ignore',env:{...process.env,TESTSIGHT_ENABLE:'1'}})
      const done=once(runner,'exit')
      try {
        await page.waitForFunction(()=>document.querySelector('#failed').textContent==='30' && document.querySelector('#state').textContent==='Running',null,{polling:100,timeout:45000})
        fs.writeFileSync(path.join(dir,'release'),'')
        assert.equal((await done)[0],1)
      } finally {runner.kill()}
      await page.waitForFunction(()=>document.querySelector('#passed').textContent==='2' && document.querySelector('#state').textContent==='Failed')
      assert.equal(await page.locator('#skipped').textContent(),'1')
      await page.getByRole('button',{name:/Fixture database unavailable.*30 tests/}).click()
      await page.getByRole('button',{name:/^checkout 1 sample\.test\.js/}).click()
      await page.locator('#detail .comparison').waitFor()
      assert.deepEqual(await page.locator('.comparison pre').allTextContents(),['200','503'])
      await theme.selectOption('light')
      assert.equal(await surface(),light)
      assert.deepEqual(await page.locator('.comparison pre').allTextContents(),['200','503'])
      assert.match(await page.locator('#detail .location').textContent(),/sample\.test\.js:4:/)
      assert.equal(await page.locator('.trace pre').isVisible(),false)
      await page.locator('.trace summary').click()
      assert.equal(await page.locator('.trace pre').isVisible(),true)
      const client=new Client({name:'pilot-check',version:'1'})
      await client.connect(new StdioClientTransport({command:process.execPath,args:[cli,'mcp'],cwd:dir}))
      try {
        const list=await client.listTools()
        assert.equal(list.tools.length,3)
        assert.ok(list.tools.every(x=>x.annotations.readOnlyHint))
        async function call(name,args) {
          const r=await client.callTool({name,arguments:args})
          assert.ok(!r.isError)
          return JSON.parse(r.content[0].text).untrusted_test_output
        }
        const s=await call('get_test_summary',{})
        assert.deepEqual(s.counts,{passed:2,failed:30,skipped:1})
        assert.equal(s.groups.length,1)
        const rows=await call('get_failed_tests',{run:s.run,group:s.groups[0].id})
        assert.equal(rows.length,30)
        const d=await call('get_failure_details',{run:s.run,id:rows[0].id})
        assert.match(d.frames,/sample\.test\.js:4:/)
      } finally {await client.close()}
    } finally {await browser.close()}
  } finally { const stopped=once(server,'exit'); server.kill(); await stopped }
})

