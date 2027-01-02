import path from 'node:path'
import { homedir } from 'node:os'
import { readdir, realpath, readFile, writeFile } from 'node:fs/promises'

/**
 * Where a skill goes, and which entry file an agent is expected to read.
 *
 * Only formats we can name without guessing are first-class. A new agent should use
 * `--dir` and the generic adapter rather than having this file invent a directory.
 */
export const TARGETS = {
  claude: {
    label: 'Claude Code',
    entry: 'SKILL.md',
    root: ({ project }) => {
      const base = project
        ? path.join(process.cwd(), '.claude')
        : process.env.CLAUDE_CONFIG_DIR || path.join(homedir(), '.claude')
      return path.join(base, 'skills')
    },
  },
  antigravity: {
    label: 'Antigravity',
    entry: 'SKILL.md',
    root: ({ project }) => {
      const base = project
        ? path.join(process.cwd(), '.agents')
        : process.env.ANTIGRAVITY_HOME || path.join(homedir(), '.gemini', 'config')
      return path.join(base, 'skills')
    },
  },
  codex: {
    label: 'Codex',
    entry: 'SKILL.md',
    root: ({ project }) => project ? path.resolve('.agents', 'skills') : path.join(process.env.CODEX_HOME || path.join(homedir(), '.codex'), 'skills'),
  },
  dsh: {
    label: 'DeepSeek Harness',
    entry: 'SKILL.md',
    root: () => path.join(process.env.DSH_HOME || path.join(homedir(), '.dsh'), 'skills'),
  },
  cursor: {
    label: 'Cursor',
    entry: 'SKILL.md',
    root: ({ project }) => project ? path.resolve('.cursor', 'skills') : path.join(process.env.CURSOR_HOME || path.join(homedir(), '.cursor'), 'skills'),
  },
  workbuddy: {
    label: 'WorkBuddy',
    entry: 'SKILL.md',
    root: () =>
      path.join(process.env.WORKBUDDY_HOME || path.join(homedir(), '.workbuddy'), 'skills'),
  },
  generic: {
    label: 'generic skill directory',
    entry: 'AGENTS.md',
    root: ({ dir }) => dir,
  },
}

export function targetNames() {
  return Object.keys(TARGETS)
}

export function resolveTarget({ target = 'claude', project = false, dir } = {}) {
  const spec = TARGETS[target]
  if (!spec) {
    throw new Error(`unknown target "${target}"; choose ${targetNames().join(', ')} or pass --dir`)
  }
  if (target === 'generic' && !dir) {
    throw new Error('--target generic needs --dir /path/to/skills')
  }
  if (project && dir) throw new Error('Choose either --project or --dir')
  if (project && !['claude', 'antigravity', 'codex', 'cursor'].includes(target)) {
    throw new Error('--project requires claude, antigravity, codex or cursor. Use --dir for other agents.')
  }
  const root = path.resolve(dir || spec.root({ project }))
  const roots = [root]
  // Reuse a shared installation only when the host supports this scope.
  const shared = project ? target === 'cursor' : target === 'codex' || target === 'antigravity'
  if (!dir && shared) {
    roots.push(path.resolve(project ? process.cwd() : homedir(), '.agents', 'skills'))
  }
  return { target, label: spec.label, entry: spec.entry, root, roots }
}

export async function findInstallation(resolved) {
  const matches = new Map()
  for (const root of resolved.roots) {
    const names = await readdir(root).catch(error => {
      if (error.code === 'ENOENT') return []
      throw error
    })
    for (const name of names) {
      if (name !== 'atomhouse' && !name.startsWith('atomhouse__')) continue
      const dir = path.join(root, name)
      const actual = await realpath(dir)
      if (!matches.has(actual)) matches.set(actual, dir)
    }
  }
  if (matches.size > 1) {
    const paths = [...matches.values()]
    const error = new Error('Multiple AtomHouse installations found. Select one with --dir or use its script directly: ' + paths.join(', '))
    error.installations = paths
    throw error
  }
  return matches.values().next().value || path.join(resolved.root, 'atomhouse')
}

/** Strip the Claude frontmatter so a generic AGENTS.md starts with real instructions. */
export function withoutFrontmatter(body) {
  if (!body.startsWith('---\n')) return body
  const end = body.indexOf('\n---\n', 4)
  if (end === -1) return body
  return body.slice(end + 5).replace(/^\n+/, '')
}

/** Add the one file a non-Claude filesystem agent is likely to look for. */
export async function writeGenericEntry(targetPath) {
  const skill = path.join(targetPath, 'SKILL.md')
  const body = await readFile(skill, 'utf8')
  const header = '# AtomHouse\n\n'
  await writeFile(path.join(targetPath, 'AGENTS.md'), header + withoutFrontmatter(body), {
    mode: 0o644,
  })
}
