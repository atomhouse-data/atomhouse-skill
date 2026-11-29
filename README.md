# atomhouse-skill

Install the AtomHouse skill for Claude Code and other agent runtimes:

```bash
npx atomhouse-skill add
```

The command asks whether you use AtomHouse Cloud (global), AtomHouse Cloud
(China), or a self-hosted instance, then downloads
`<instance>/api/v1/skill.zip` and installs it into `~/.claude/skills/<name>`.

For scripts, choose the instance explicitly:

```bash
npx atomhouse-skill add --profile global --yes
npx atomhouse-skill add --base-url https://atomhouse.example.com --yes
npx atomhouse-skill add --project --base-url https://atomhouse.example.com
```

The archive contains no token. The installed skill explains how to obtain one
and to prefer a secret store over a home-directory file.
