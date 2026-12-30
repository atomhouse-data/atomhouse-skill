import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkSkill } from '../scripts/check-skill.mjs'

test('distribution check rejects missing guides, anchors, unknown commands and flags', () => {
  const base = Object.fromEntries(['INSTALL.md', 'scripts/smart-device.py', 'scripts/atomhouse.mjs',
    'reference/smart-devices.md', 'reference/mobile-app.md', 'reference/wechat-miniprogram.md'
  ].map(name => ['atomhouse/' + name, Buffer.from('# Example')]))
  const check = md => checkSkill({ ...base, 'atomhouse/SKILL.md': Buffer.from(md) })
  check('[mobile](reference/mobile-app.md#example)\nnode "$CLI" site upload --dir ./dist -a demo')
  assert.throws(() => check('[gone](reference/gone.md)'), /missing link/)
  assert.throws(() => check('[gone](reference/mobile-app.md#gone)'), /missing heading/)
  assert.throws(() => check('node "$CLI" obsolete list'), /unknown command/)
  assert.throws(() => check('node "$CLI" site obsolete'), /unknown subcommand/)
  assert.throws(() => check('node scripts/atomhouse.mjs site upload \\\n  --obsolete'), /unknown option/)
  delete base['atomhouse/scripts/smart-device.py']
  assert.throws(() => check('no device link'), /Missing skill file/)
})

test('packaged examples parse as JavaScript, JSON and shell without executing them', async () => {
  const { readdir, readFile } = await import('node:fs/promises')
  const { spawnSync } = await import('node:child_process')
  for (const dir of [new URL('../skill/', import.meta.url), new URL('../skill/reference/', import.meta.url)]) {
    for (const name of (await readdir(dir)).filter(n => n.endsWith('.md'))) {
      const text = await readFile(new URL(name, dir), 'utf8')
      for (const [, lang, input] of text.matchAll(/^ *```(js|json|bash|sh) *\n([\s\S]*?)^ *``` *$/gm)) {
        if (lang === 'json') {
          assert.doesNotThrow(() => JSON.parse(input), name)
          continue
        }
        if (lang !== 'js' && process.platform === 'win32') continue
        const [cmd, ...args] = lang === 'js'
          ? [process.execPath, '--check', '--input-type=module']
          : [lang, '-n']
        const result = spawnSync(cmd, args, { input, encoding: 'utf8' })
        assert.equal(result.status, 0, name + ': ' + (result.error || result.stderr))
      }
    }
  }
})
