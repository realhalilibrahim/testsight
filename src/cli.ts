#!/usr/bin/env node
const [cmd,...args] = process.argv.slice(2)
const root = process.cwd()
try {
  if (cmd === 'mcp') await (await import('./mcp.js')).serveMcp(root)
  else if (cmd === 'open') await (await import('./panel.js')).panel(root,!args.includes('--no-browser'))
  else if (cmd === 'init' || cmd === 'remove') {
    const i = args.indexOf('--agent')
    if (i >= 0 && (cmd === 'remove' || !args[i+1])) throw Error('--agent needs a value and is available on init only.')
    await (await import('./setup.js')).setup(root,cmd==='remove',args.includes('--yes'),i < 0 ? 'both' : args[i+1])
  }
  else {
    console.log('testsight init [--agent codex|claude|both] [--yes] | open [--no-browser] | mcp | remove [--yes]')
    if (cmd && !['--help','-h'].includes(cmd)) process.exitCode=1
  }
} catch (error) { console.error('[testsight] '+(error instanceof Error ? error.message : String(error))); process.exitCode=1 }

