import './check-versions.mjs'
import { checkSkill } from './check-skill.mjs'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { zipSync } from 'fflate'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const skillDir = path.join(root, 'skill')
const outDir = path.join(root, 'dist')
const outFile = path.join(outDir, 'atomhouse-skill.zip')

async function collectFiles(dir, prefix = 'atomhouse') {
  const entries = await readdir(dir, { withFileTypes: true })
  const out = {}
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const full = path.join(dir, entry.name)
    const rel = `${prefix}/${entry.name}`
    if (entry.isDirectory()) {
      Object.assign(out, await collectFiles(full, rel))
    } else if (entry.isFile()) {
      out[rel] = new Uint8Array(await readFile(full))
    }
  }
  return out
}

const files = await collectFiles(skillDir, 'atomhouse')
checkSkill(files)
// Stable order and DOS timestamps keep the embedded archive identical after a test rebuild.
const zipped = zipSync(Object.fromEntries(Object.keys(files).sort().map(key => [key, files[key]])), {
  level: 6, mtime: new Date(1980, 0, 1),
})
await mkdir(outDir, { recursive: true })
await writeFile(outFile, zipped)
console.log(`Built ${outFile} (${zipped.byteLength} bytes, ${Object.keys(files).length} files)`)
