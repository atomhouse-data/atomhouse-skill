import { existsSync, readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { parseSkillVersion } from '../skill/scripts/atomhouse.mjs'

const root = new URL('../', import.meta.url)
const expected = JSON.parse(readFileSync(new URL('package.json', root))).version
const zip = readFileSync(new URL('dist/atomhouse-skill.zip', root))
const embedded = new URL('../pdata/crates/atomhouse-api/assets/atomhouse-skill.zip', root)
function archiveVersion(bytes) {
  const files = unzipSync(bytes, { filter: file => /^(atomhouse\/)?SKILL\.md$/.test(file.name) && file.originalSize < 1024 * 1024 })
  const md = files['atomhouse/SKILL.md'] || files['SKILL.md']
  return md ? parseSkillVersion(Buffer.from(md).toString('utf8')) : ''
}

function check(name, version) {
  console.log(name, version || 'missing version')
  if (version !== expected) process.exitCode = 1
}

check('distribution', archiveVersion(zip))
if (existsSync(embedded) && !readFileSync(embedded).equals(zip)) {
  console.error('Embedded ZIP differs from dist. Run ../pdata/dev/sync-skill.sh and include the updated asset.')
  process.exitCode = 1
}

// A separate post-release audit. Never contact production during builds or tests.
if (process.argv.includes('--published')) {
  const sources = [
    ['npm', 'https://registry.npmjs.org/atomhouse-skill/latest'],
    ['CN', 'https://atomhouse.cn/api/v1/skill.zip'],
    ['Global', 'https://atomhouse.cloud/api/v1/skill.zip'],
    ['SkillHub', 'https://api.skillhub.cn/api/v1/download?slug=@user_c126d936/atomhouse'],
  ]
  for (const [name, url] of sources) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(15000) })
      if (!response.ok) throw new Error('HTTP ' + response.status)
      check(name, name === 'npm' ? (await response.json()).version : archiveVersion(new Uint8Array(await response.arrayBuffer())))
    } catch (error) {
      console.error(name, 'not verified:', error.message)
      process.exitCode = 1
    }
  }
}
