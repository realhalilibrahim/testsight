type Status = 'passed' | 'failed' | 'skipped'
type FailureGroup = { id: string; message: string; count: number }
type Summary = { run: string | null; started?: number; status?: string; note?: string; counts?: Record<Status, number>; groups: FailureGroup[] }
type TestRow = { id: string; name: string; file: string; status: Status; ms: number }
type Failure = { message: string; frames: string; expected?: string; actual?: string }
type Page = { rows: TestRow[]; more: boolean }

const el = (id: string) => document.getElementById(id)!
const theme = document.querySelector<HTMLSelectElement>('#theme')!
try {
  const saved = localStorage.getItem('testsight-theme')
  if (saved === 'dark' || saved === 'light' || saved === 'system') theme.value = saved
} catch { /* Browser storage can be disabled. */ }
document.documentElement.dataset.theme = theme.value
theme.addEventListener('change', () => {
  document.documentElement.dataset.theme = theme.value
  try { localStorage.setItem('testsight-theme', theme.value) } catch { /* Keep the current selection. */ }
})
const label = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
const number = new Intl.NumberFormat()
const duration = (ms: number) => ms >= 1000 ? (ms / 1000).toFixed(2) + ' s' : Math.round(ms) + ' ms'
const filters = [...el('filters').querySelectorAll<HTMLButtonElement>('button[data-status]')]
const pageSize = 30
const groupSize = 20
let run: string | null = null
let filter = ''
let group = ''
let pageOffset = 0
let groupOffset = 0
let groupKey = ''
let pageKey = ''
let countsKey = ''
let listRequest = 0
let detailRequest = 0
let selected = ''

function node<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') {
  const element = document.createElement(tag)
  element.className = className
  element.textContent = text
  return element
}

function button(className: string, action: () => void | Promise<void>) {
  const b = node('button',className)
  b.type = 'button'
  b.addEventListener('click', async () => {
    try { await action() } catch (error) { notice((error as Error).message) }
  })
  return b
}

function notice(message: string) {
  el('note').textContent = message
  el('note').hidden = !message
}

async function get<T>(route: string, params: Record<string,string|number> = {}): Promise<T> {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) query.set(key,String(value))
  const response = await fetch(route+'?'+query,{headers:{'x-testsight-session':sessionStorage.getItem('testsight') ?? ''}})
  if (!response.ok) throw Object.assign(Error(await response.text()), {
    status: response.status,
    retryMs: Number(response.headers.get('Retry-After') ?? 1) * 1000,
  })
  return response.json()
}

function pagination(id: string, offset: number, more: boolean, step: number, change: (offset: number) => Promise<void>) {
  const container = el(id)
  container.replaceChildren()
  container.hidden = !offset && !more
  for (const [text, target] of [['Previous',offset-step],['Next',offset+step]] as const) {
    if (target < 0 || (text === 'Next' && !more)) continue
    const b = button('',()=>change(target))
    b.textContent = text
    container.append(b)
  }
}

function updateFilters() {
  for (const b of filters) b.setAttribute('aria-pressed',String((b.dataset.status ?? '') === filter))
  for (const b of el('groups').querySelectorAll<HTMLButtonElement>('button')) b.setAttribute('aria-pressed',String(b.dataset.group === group))
  el('clear-group').hidden = !group
}

function statusBadge(status: Status) {
  const badge = node('span', 'status '+status)
  badge.append(node('span','dot'),label(status))
  return badge
}

function clearDetail(message = 'Select a test to see its result and any failure details.') {
  selected = ''
  detailRequest++
  el('detail').replaceChildren(node('p','placeholder',message))
}

async function showDetail(row: TestRow, reveal: boolean) {
  if (!run) return
  selected = row.id
  const request = ++detailRequest
  for (const b of el('tests').querySelectorAll<HTMLButtonElement>('button')) b.setAttribute('aria-pressed',String(b.dataset.test === selected))
  const inspector = el('detail')
  inspector.replaceChildren(statusBadge(row.status),node('h3','',row.name),node('p','test-file',[row.file,duration(row.ms)].filter(Boolean).join(' | ')))
  if (reveal && matchMedia('(max-width: 790px)').matches) inspector.parentElement?.scrollIntoView({block:'start'})
  if (row.status !== 'failed') {
    inspector.append(node('h4','','Result'),node('p','placeholder',row.status === 'passed' ? 'This test passed.' : 'This test was skipped.'))
    return
  }
  const info = await get<Failure|null>('/detail',{run,id:row.id})
  if (request !== detailRequest) return
  inspector.append(node('h4','','Error message'),node('pre','error',info?.message || 'No error message recorded.'))
  if (info?.expected !== undefined && info.actual !== undefined) {
    const comparison = node('div','comparison')
    for (const [title,value] of [['Expected',info.expected], ['Received',info.actual]]) {
      const cell = node('section')
      cell.append(node('h4','',title),node('pre','',value === '' ? '""' : value))
      comparison.append(cell)
    }
    inspector.append(comparison)
  }
  if (info?.frames) {
    inspector.append(node('h4','','Location'),node('code','location',info.frames.split('\n')[0]))
    const trace = node('details','trace')
    trace.append(node('summary','','Stack trace'),node('pre','',info.frames))
    inspector.append(trace)
  }
}

async function showTests() {
  if (!run) return
  const key = JSON.stringify([run,filter,group,pageOffset,countsKey])
  if (pageKey === key) return
  pageKey = key
  const request = ++listRequest
  const params: Record<string,string|number> = { run,offset:pageOffset }
  if (filter) params.status = filter
  if (group) params.group = group
  let page: Page
  try { page = await get<Page>('/tests',params) }
  catch (error) {
    if (request !== listRequest) return
    pageKey = ''
    throw error
  }
  if (request !== listRequest) return
  const rows = page.rows.map(row => {
    const b = button('test-row',()=>showDetail(row,true))
    b.dataset.test = row.id
    b.setAttribute('aria-pressed',String(row.id === selected))
    const name = node('span')
    name.append(node('span','test-name',row.name),node('span','test-file',row.file))
    b.append(name,statusBadge(row.status),node('span','duration',duration(row.ms)))
    return b
  })
  el('tests').replaceChildren(...(rows.length ? rows : [node('p','placeholder','No tests match this view.')]))
  el('test-range').textContent = rows.length ? number.format(pageOffset+1)+'–'+number.format(pageOffset+rows.length) : ''
  pagination('test-pages',pageOffset,page.more,pageSize,async next => {
    pageOffset = next
    clearDetail()
    await showTests()
  })
  if (!page.rows.some(row=>row.id === selected)) {
    clearDetail()
    if (page.rows[0]?.status === 'failed') await showDetail(page.rows[0],false)
  }
}

async function changeFilter(status: string, groupId = '') {
  if (filter === status && group === groupId && !pageOffset && pageKey) return
  filter = status
  group = groupId
  pageOffset = 0
  clearDetail()
  updateFilters()
  await showTests()
}

function showGroups(items: FailureGroup[]) {
  const key = JSON.stringify([run,groupOffset,items])
  if (groupKey === key) return
  groupKey = key
  el('group-section').hidden = !items.length && !groupOffset && !group
  el('groups').replaceChildren(...items.map(item => {
    const b = button('group-row',()=>changeFilter('failed',group === item.id ? '' : item.id))
    b.dataset.group = item.id
    const message = item.message || 'Failure'
    b.title = message
    b.append(node('span','dot failed'),node('span','group-message',message),
      node('span','group-count',number.format(item.count)+(item.count === 1 ? ' test' : ' tests')))
    return b
  }))
  pagination('group-pages',groupOffset,items.length === groupSize,groupSize,async next => {
    groupOffset = next
    await refresh()
  })
  updateFilters()
}

async function refresh() {
  const requestedOffset = groupOffset
  const data = await get<Summary>('/summary',{offset:requestedOffset})
  if (requestedOffset !== groupOffset) return
  if (run !== data.run) {
    run = data.run
    listRequest++
    filter = group = pageKey = ''
    pageOffset = groupOffset = 0
    el('tests').replaceChildren()
    clearDetail()
    if (requestedOffset) return refresh()
  }
  el('waiting').hidden = !!run
  el('results').hidden = !run
  el('state').textContent = run ? label(data.status ?? 'Recorded') : 'Waiting for a test run'
  el('state').dataset.status = data.status ?? ''
  el('run-time').hidden = !data.started
  el('run-time').textContent = data.started ? 'Started '+new Date(data.started).toLocaleString() : ''
  notice(data.note ?? '')
  if (!run) return
  const counts = data.counts ?? {passed:0,failed:0,skipped:0}
  for (const status of ['passed','failed','skipped'] as const) el(status).textContent = number.format(counts[status])
  el('total').textContent = number.format(counts.passed+counts.failed+counts.skipped)
  countsKey = JSON.stringify([counts,data.status])
  showGroups(data.groups)
  await showTests()
}

for (const filterButton of filters) filterButton.addEventListener('click',()=>{
  changeFilter(filterButton.dataset.status ?? '').catch(error=>notice(error.message))
})
el('clear-group').addEventListener('click',()=>changeFilter('failed').catch(error=>notice(error.message)))

async function start() {
  const code = location.hash.slice(1)
  if (code) {
    history.replaceState(null,'','/')
    const login = await fetch('/login',{method:'POST',headers:{'x-testsight-code':code}})
    if (!login.ok) throw Error('Link expired. Restart the panel to get a new link.')
    sessionStorage.setItem('testsight',await login.text())
  }
  async function tick() {
    let delay = 500
    try { await refresh() } catch (error) {
      el('state').textContent = (error as Error).message
      if (error instanceof Error && 'status' in error) {
        if (error.status === 401) {
          sessionStorage.removeItem('testsight')
          return
        }
        if (error.status === 429 && 'retryMs' in error) delay = Math.max(1000,Number(error.retryMs))
      }
    }
    setTimeout(tick,delay)
  }
  await tick()
}
start().catch(error=>{ el('state').textContent = error.message })
