# atomhouse-skill

Install the **AtomHouse China** skill for Claude Code and other agent runtimes:

```bash
npx atomhouse-skill add
```

This package is the domestic package. It downloads:

```text
https://atomhouse.cn/api/v1/skill.zip
→ atomhouse/SKILL.md
→ ~/.claude/skills/atomhouse/
```

Project-local installation:

```bash
npx atomhouse-skill add --project
```

For the international hosted service, use the dedicated package:

```bash
npx atomhouse-cloud-skill add
```

For a self-hosted instance, use an explicit base URL:

```bash
npx atomhouse-skill add --base-url https://atomhouse.example.com
```

The package contains no token. The installed skill explains how to obtain one
and prefers a secret store over a home-directory file.
