# Install

Unzip into your skills directory as `atomhouse`, then `bootstrap` against the MCP endpoint `SKILL.md`
names. It can be done in one pass, with one exception worth stopping for: whose token is already on
the machine. Everything else waits on nothing.

**Find a token you already have, then check whose it is.** Look in `$ATOMHOUSE_TOKEN`, then
the OS keychain / agent credential store, then the fallback
`~/.config/atomhouse/credentials/`. A `200` from `GET /auth/me` proves a token is *live*, not that it
is theirs — read `user.email` and say the address out loud before calling the install done. If it
is not an account they recognise, stop: do not call `bootstrap`, do not read anything, run the
device flow instead. A live probe for somebody else is worse than a `401`, because nothing
downstream fails.

**One entry per account, and nothing else.** A name like `<account>.token` keeps two *accounts*
apart; a `.bak` beside it makes the choice ambiguous, and whatever scans the store picks silently.
More than one entry and no stated account: ask.

During the device flow, put `verification_uri_complete` on its own line as a bare link, never inside a sentence and never as `open_command`.

## Which service?

The default examples use `https://atomhouse.cn`. For the international service, use
`https://atomhouse.cloud` on both the install and login commands:

```bash
npx atomhouse-skill add --base-url https://atomhouse.cloud
npx atomhouse-skill login --base-url https://atomhouse.cloud
```

After `add`, run `login` once: it prints a browser link and a short code, waits for
the person to approve it, and stores the token with mode 600. For any other
self-hosted instance, substitute its URL.

## Getting the archive

```bash
rm -f /tmp/atomhouse-skill.zip
curl -fsSL -o /tmp/atomhouse-skill.zip "https://atomhouse.cn/api/v1/skill.zip" \
  && unzip -t /tmp/atomhouse-skill.zip >/dev/null && echo ok
```

`rm -f` first: `curl -o` leaves the old file on failure, so `unzip -l` shows a stale archive as if it worked.

```
URL:    https://atomhouse.cn/api/v1/mcp
Header: Authorization: Bearer <token>
```

Prefer the person's secret store. If there is none, and they agree, use
`~/.config/atomhouse/credentials/<account>.token` with `chmod 600` — never in the conversation, a
page, the skill directory, or beside this file. Replacing a token does not end the old one; see
*Ending a token* in `SKILL.md`.

When `bootstrap` answers, the install is done. Reply briefly: connected, and two things worth naming:

- **Build an app** — `create_app` makes the backend, `publish_site` the page. Ask what it should do.
- **Work with data that is already here** — `describe_table`, then `query`; nothing to build.

A good answer is the two possibilities, in the person's own terms. `SKILL.md` has the detail.
