# Reference index

These files are read lazily. Resolve every link against the directory containing `SKILL.md`, not
the workspace's current directory: the skill runtime may inject only `SKILL.md`, and a relative
path from a project cwd will not find these files. Use the installed skill directory's absolute
path when reading them.

| Document | Read it when |
|---|---|
| [data.md](data.md) | writing SQL, dates, models, or importing and exporting CSV |
| [functions.md](functions.md) | the app needs server logic, a schedule, a task, or file storage |
| [publishing.md](publishing.md) | putting the page on the web, or a visitor is involved |
| [access.md](access.md) | the app's own identity, scoping who sees what, members, invitations, deletion, or an error |
| [pitfalls.md](pitfalls.md) | a result looked successful but was wrong, or you are about to call an app done |
| [auth.md](auth.md) | device flow, password/Google options, or published-site sign-in and logout |

The main document is [SKILL.md](../SKILL.md). Start there; these files carry the detail.
