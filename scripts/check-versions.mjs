// The version lives in two files and a server compares them: `package.json` is what npm
// publishes, and the frontmatter of `skill/SKILL.md` is what an agent reports back as
// `skill_version`. A release that bumps one and not the other installs cleanly and then
// tells every server it is older than it is.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { parseSkillVersion } from '../skill/scripts/atomhouse.mjs'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))

const skill = readFileSync(path.join(root, 'skill/SKILL.md'), 'utf8')
const declared = parseSkillVersion(skill)
if (!declared) {
  console.error('skill/SKILL.md frontmatter has no version:')
  process.exit(1)
}

if (declared !== pkg.version) {
  console.error(
    `version mismatch: package.json says ${pkg.version}, skill/SKILL.md says ${declared}`
  )
  process.exit(1)
}

console.log(`versions match: ${pkg.version}`)
