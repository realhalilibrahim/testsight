const el = id => document.getElementById(id)
function button(node,label,action) {
  const b = document.createElement('button')
  b.textContent = label
  b.onclick = () => Promise.resolve(action()).catch(err => { el('note').textContent = err.message })
  node.append(b)
}
async function get(route,params={}) {
  const r = await fetch(route+'?'+new URLSearchParams(params))
  if (!r.ok) throw Error(await r.text())
  return r.json()
}
let run, offset = 0, last = '', selection = 0
async function showGroup(group, start=0) {
  const picked = ++selection
  const rows = await get('/failures',{run,group,offset:start})
  if (picked !== selection) return
  const box = el('detail')
  box.replaceChildren()
  const heading = document.createElement('h2')
  heading.textContent = 'Affected tests'
  box.append(heading)
  for (const t of rows) button(box,t.name+' · '+t.file,async () => {
    const info = await get('/detail',{run,id:t.id})
    if (!info || picked !== selection) return
    box.querySelector('pre')?.remove()
    const pre = document.createElement('pre')
    pre.textContent = [info.name,info.file,info.message,info.frames].filter(Boolean).join('\n')
    box.append(pre)
    pre.scrollIntoView({block:'nearest'})
  })
  if (start) button(box,'Previous tests',()=>showGroup(group,start-30))
  if (rows.length === 30) button(box,'More tests',()=>showGroup(group,start+30))
}
async function refresh() {
  const data = await get('/summary',{offset})
  if (run !== data.run) {
    run = data.run
    selection++
    el('detail').replaceChildren()
    if (offset) { offset = 0; return }
  }
  el('state').textContent = data.run ? data.status+' · '+new Date(data.started).toLocaleTimeString() : 'Waiting for a test run'
  el('note').textContent = data.note || ''
  for (const id of ['passed','failed','skipped']) el(id).textContent = data.counts?.[id] ?? 0
  const key = JSON.stringify([run,offset,data.groups])
  if (last === key) return
  last = key
  el('groups').replaceChildren()
  el('pages').replaceChildren()
  for (const g of data.groups) button(el('groups'),g.count+' × '+(g.message || 'Failure'),()=>showGroup(g.id))
  if (!data.groups.length) el('groups').textContent = 'No failure groups on this page.'
  if (offset) button(el('pages'),'Previous groups',()=>{offset -= 20})
  if (data.groups.length === 20) button(el('pages'),'More groups',()=>{offset += 20})
}
async function start() {
  const code = location.hash.slice(1)
  if (code) {
    history.replaceState(null,'','/')
    await fetch('/login',{method:'POST',headers:{'x-testsight-code':code}})
  }
  async function tick() {
    try { await refresh() } catch (err) { el('state').textContent = err.message }
    setTimeout(tick,350)
  }
  await tick()
}
start().catch(err=>{el('state').textContent=err.message})

