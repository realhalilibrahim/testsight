import type { AddressInfo } from 'node:net'
import http from 'node:http'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { database, summary, groups, failures, detail } from './store.js'

export async function panel(root: string, launch: boolean) {
  let code: string | null = randomBytes(32).toString('hex')
  const session = randomBytes(32).toString('hex')
  const assets = new Map([['/', ['panel.html','text/html']],['/app.js',['app.js','text/javascript']],['/style.css',['style.css','text/css']]])
  const server = http.createServer((req,res) => {
    let db
    const send = (status: number,body: string | Buffer,type='text/plain') => { res.writeHead(status,{'Content-Type':type+'; charset=utf-8'}); res.end(body) }
    try {
      res.setHeader('Cache-Control','no-store')
      res.setHeader('Referrer-Policy','no-referrer')
      res.setHeader('X-Content-Type-Options','nosniff')
      res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
      const host = '127.0.0.1:' + (server.address() as AddressInfo).port
      const origin = 'http://' + host
      if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== origin)) return send(403,'Forbidden')
      if (req.headers['transfer-encoding'] || Number(req.headers['content-length'] ?? 0) !== 0) return send(413,'Request body not supported')
      const url = new URL(req.url ?? '/',origin)
      if (url.pathname === '/login' && req.method === 'POST') {
        if (!code || req.headers.origin !== origin || req.headers['x-testsight-code'] !== code) return send(403,'Invalid or expired link')
        code = null
        return send(200,session)
      }
      if (req.method !== 'GET') return send(405,'Method not allowed')
      const asset = assets.get(url.pathname)
      if (asset) return send(200,readFileSync(new URL('./'+asset[0],import.meta.url)),asset[1])
      if (req.headers['x-testsight-session'] !== session) return send(401,'Open the link printed by testsight.')
      const p = url.searchParams
      const offset = Number(p.get('offset') || 0)
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1000000) return send(400,'Invalid offset')
      db = database(root)
      let result
      if (url.pathname === '/summary') {
        const s = summary(db)
        result = {...s, groups: s.run ? groups(db,s.run,offset) : []}
      } else if (url.pathname === '/failures') result = failures(db,p.get('run'),p.get('group'),offset)
      else if (url.pathname === '/detail') result = detail(db,p.get('run'),p.get('id'))
      else return send(404,'Not found')
      send(200,JSON.stringify(result),'application/json')
    } catch { send(503,'Test data unavailable') } finally { db?.close() }
  })
  await new Promise<void>((resolve,reject) => { server.once('error',reject); server.listen(0,'127.0.0.1',resolve) })
  const link = 'http://127.0.0.1:'+(server.address() as AddressInfo).port+'/#'+code
  console.log(link)
  if (launch) {
    const [cmd,args]: [string,string[]] = process.platform === 'win32' ? ['rundll32.exe',['url.dll,FileProtocolHandler',link]] :
      process.platform === 'darwin' ? ['open',[link]] : ['xdg-open',[link]]
    spawn(cmd,args,{stdio:'ignore',windowsHide:true}).on('error',()=>console.error('Open the link above in a browser.'))
  }
  return server
}

