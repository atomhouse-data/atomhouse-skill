import path from 'node:path'
import { homedir } from 'node:os'
import { readFile, writeFile } from 'node:fs/promises'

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
    root: () => path.join(process.env.CODEX_HOME || path.join(homedir(), '.codex'), 'skills'),
  },
  dsh: {
    label: 'DeepSeek Harness',
    entry: 'SKILL.md',
    root: () => path.join(process.env.DSH_HOME || path.join(homedir(), '.dsh'), 'skills'),
  },
  cursor: {
    label: 'Cursor',
    entry: 'SKILL.md',
    root: () => path.join(process.env.CURSOR_HOME || path.join(homedir(), '.cursor'), 'skills'),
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
  if (target !== 'claude' && target !== 'antigravity' && project) {
    throw new Error(
      '--project is only meaningful for --target claude or --target antigravity; pass --dir instead',
    )
  }
  const root = spec.root({ project, dir: dir ? path.resolve(dir) : undefined })
  return { target, label: spec.label, entry: spec.entry, root: path.resolve(root) }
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
