// Validate the actual payload before writing a distributable archive. Never execute examples.
import path from 'node:path'
import { HELP, RESOURCE_HELP, parseFlags } from '../skill/scripts/atomhouse.mjs'

export function checkSkill(files) {
  const text = key => Buffer.from(files[key]).toString('utf8')
  for (const file of ['SKILL.md', 'INSTALL.md', 'scripts/atomhouse.mjs', 'scripts/smart-device.py',
    'reference/smart-devices.md', 'reference/mobile-app.md', 'reference/wechat-miniprogram.md']) {
    if (!files['atomhouse/' + file]?.length) throw new Error('Missing skill file: ' + file)
  }
  for (const key of Object.keys(files).filter(key => key.endsWith('.md'))) {
    const md = text(key)
    for (const [, target] of md.replace(/`[^`\n]*`/g, '').matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^(https?:|VERIFICATION_URI_COMPLETE$|mailto:|\/api\/)/.test(target)) continue
      const [rel, anchor] = target.split('#')
      const dest = rel ? path.posix.join(path.posix.dirname(key), rel) : key
      if (!files[dest]) throw new Error(key + ' missing link: ' + target)
      if (anchor && !text(dest).split('\n').some(line => /^#+ /.test(line) &&
        line.replace(/^#+ /, '').toLowerCase().replace(/[^\p{L}\d -]/gu, '').replace(/ /g, '-') === anchor)) {
        throw new Error(key + ' missing heading: ' + target)
      }
    }
    // Probe each flag with a dummy value. Only unknown options matter here, not placeholder value types.
    for (const [, line] of md.replace(/\\\r?\n/g, ' ').matchAll(/node (?:"\$CLI"|scripts\/atomhouse\.mjs) ([^\n`]+)/g)) {
      const [cmd, sub] = line.trim().split(/\s+/)
      if (cmd.startsWith('<')) continue
      const help = RESOURCE_HELP[cmd]
      if (!help && !HELP.includes('node scripts/atomhouse.mjs ' + cmd + ' ')) {
        throw new Error(key + ': unknown command ' + cmd)
      }
      if (help && cmd !== 'sql' && sub && !sub.startsWith('-') &&
          !help.split('\n').some(row => row.trim() === cmd + ' ' + sub || row.trim().startsWith(cmd + ' ' + sub + ' '))) {
        throw new Error(key + ': unknown subcommand ' + cmd + ' ' + sub)
      }
      for (const [, flag] of line.matchAll(/(?:^|[\s[])(--?[a-z][a-z-]*)\b/g)) {
        try { parseFlags([flag, '1']) } catch (e) {
          if (/unknown option/.test(e.message)) throw new Error(key + ': ' + e.message)
        }
      }
    }
  }
}
