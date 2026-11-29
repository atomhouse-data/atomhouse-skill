# atomhouse-skill

Install the **AtomHouse China** skill for Claude Code and other agent runtimes:

```bash
npx atomhouse-skill add
```

The skill is bundled in this npm package:

```text
atomhouse/SKILL.md
atomhouse/reference/*
atomhouse/INSTALL.md
→ ~/.claude/skills/atomhouse/
```

No network request is made and no token is stored. For the international hosted
service, use the dedicated package:

```bash
npx atomhouse-cloud-skill add
```

For a self-hosted instance, ask this package to download the deployment-specific
skill instead:

```bash
npx atomhouse-skill add --base-url https://atomhouse.example.com
```

Project-local installation:

```bash
npx atomhouse-skill add --project
```

Check the installation and endpoint:

```bash
npx atomhouse-skill doctor
```
