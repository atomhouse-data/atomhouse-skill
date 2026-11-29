import assert from 'node:assert/strict'
import { test } from 'node:test'
import { extractSkill, parseArgs, skillsDir } from '../src/cli.js'

test('parses the common flags', () => {
  const args = parseArgs(['add', '--profile', 'global', '--project', '--force'])
  assert.equal(args.command, 'add')
  assert.equal(args.profile, 'global')
  assert.equal(args.project, true)
  assert.equal(args.force, true)
})

test('rejects an unknown profile', () => {
  assert.throws(() => parseArgs(['add', '--profile', 'moon']), /cn or global/)
})

test('extracts one skill folder and rejects traversal', () => {
  const files = {
    'atomhouse/SKILL.md': 'body',
    'atomhouse/reference/data.md': 'data',
  }
  assert.equal(extractSkill(files).name, 'atomhouse')
  assert.throws(() => extractSkill({ '../evil/SKILL.md': 'x' }), /unsafe/)
  assert.throws(() => extractSkill({ 'a/SKILL.md': 'x', 'b/SKILL.md': 'y' }), /exactly one/)
})

test('uses the project skills directory', () => {
  assert.equal(skillsDir({ project: true }), `${process.cwd()}/.claude/skills`)
})
