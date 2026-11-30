import fs from 'node:fs'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { parse } from 'smol-toml'

export const codexFile = '.codex/config.toml'
const server = Object.assign(Object.create(null), { command:'node', args:['./node_modules/testsight/src/cli.js','mcp'], cwd:'.' })
const block = '[mcp_servers.testsight]\ncommand = "node"\nargs = ["./node_modules/testsight/src/cli.js", "mcp"]\ncwd = "."\n'

export function codexDir(root) {
  const dir = path.join(root,'.codex')
  const stat = fs.lstatSync(dir,{throwIfNoEntry:false})
  if (stat && !stat.isDirectory()) throw Error('Expected a real .codex directory inside the project')
  return dir
}

export function codexEdit(original) {
  const text = original ?? ''
  const existing = parse(text).mcp_servers?.testsight
  if (existing !== undefined) {
    if (isDeepStrictEqual(existing,server)) return null
    throw Error('Existing Codex testsight server differs. Review .codex/config.toml before installing.')
  }
  const newline = text.includes('\r\n') ? '\r\n' : '\n'
  const added = (text && !text.endsWith('\n') ? newline : '') + block.replaceAll('\n',newline)
  const after = text + added
  if (!isDeepStrictEqual(parse(after).mcp_servers?.testsight,server)) throw Error('Cannot safely extend Codex configuration')
  return {file:codexFile,original,after,added,kind:'codex',created:original===null}
}

export function undoCodex(current,item) {
  const before = parse(current)
  if (!isDeepStrictEqual(before.mcp_servers?.testsight,server) || !current.includes(item.added)) return current
  const idx = current.indexOf(item.added)
  const head = current.slice(0,idx)
  const tail = current.slice(idx+item.added.length)
  const boundary = head && !head.endsWith('\n') && tail && !tail.startsWith('\n') ? (head.includes('\r\n') ? '\r\n' : '\n') : ''
  const next = head + boundary + tail
  const expected = before
  delete expected.mcp_servers.testsight
  const updated = parse(next)
  if (!updated.mcp_servers && !Object.keys(expected.mcp_servers).length) delete expected.mcp_servers
  if (!isDeepStrictEqual(updated,expected)) return current
  return item.created && !next ? null : next
}
