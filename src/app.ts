type PanelSummary = {run:string|null,started:number,status:string,note:string|null,counts?:Record<string,number>,groups:{id:string,message:string,count:number}[]}
const el = (id:string) => document.getElementById(id)!
function button(node:HTMLElement,label:string,action:()=>unknown) {
  const b = document.createElement('button')
  b.textContent = label
  b.onclick = () => Promise.resolve(action()).catch(err => { el('note').textContent = String(err) })
  node.append(b)
}
async function get<T>(route:string,params:Record<string,string|number>={}):Promise<T> {
  const r = await fetch(route+'?'+new URLSearchParams(Object.entries(params).map(([k,v])=>[k,String(v)])),{headers:{'x-testsight-session':sessionStorage.getItem('testsight') ?? ''}})
  if (!r.ok) throw Object.assign(Error(await r.text()), {
    status: r.status,
    retryMs: Number(r.headers.get('Retry-After') ?? 1) * 1000,
  })
  return r.json()
}
let run: string | null = null, offset = 0, last = '', selection = 0
async function showGroup(group:string, start=0) {
  const picked = ++selection
  const rows = await get<{id:string,name:string,file:string}[]>('/failures',{run:run!,group,offset:start})
  if (picked !== selection) return
  const box = el('detail')
  box.replaceChildren()
  const heading = document.createElement('h2')
  heading.textContent = 'Affected tests'
  box.append(heading)
  for (const t of rows) button(box,t.name+' · '+t.file,async () => {
    const info = await get<{name:string,file:string,message:string,frames:string}|null>('/detail',{run:run!,id:t.id})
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
  const data = await get<PanelSummary>('/summary',{offset})
  if (run !== data.run) {
    run = data.run
    selection++
    el('detail').replaceChildren()
    if (offset) { offset = 0; return }
  }
  el('state').textContent = data.run ? data.status+' · '+new Date(data.started).toLocaleTimeString() : 'Waiting for a test run'
  el('note').textContent = data.note || ''
  for (const id of ['passed','failed','skipped']) el(id).textContent = String(data.counts?.[id] ?? 0)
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
    const login = await fetch('/login',{method:'POST',headers:{'x-testsight-code':code}})
    if (!login.ok) throw Error('Link expired. Restart the panel to get a new link.')
    sessionStorage.setItem('testsight',await login.text())
  }
  async function tick() {
    let delay = 350
    try { await refresh() } catch (err) {
      el('state').textContent = String(err)
      if (err instanceof Error && 'status' in err) {
        if (err.status === 401) {
          sessionStorage.removeItem('testsight')
          return
        }
        if (err.status === 429 && 'retryMs' in err) delay = Math.max(1000,Number(err.retryMs))
      }
    }
    setTimeout(tick,delay)
  }
  await tick()
}
start().catch(err=>{el('state').textContent=err.message})

