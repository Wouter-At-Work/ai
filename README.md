# ai

My personal Claude Code setup: global `AGENTS.md` and skills.

## Install

```bash
git clone <this repo> ~/ai
~/ai/install.sh
```

`install.sh` symlinks `AGENTS.md` (as `CLAUDE.md`) and each folder in `skills/` into every Claude Code config directory:
`~/.claude`, `~/.claude-work` (the `claude-work` profile) if it exists, and `$CLAUDE_CONFIG_DIR` if set. It
also links the skills into `~/.agents/skills` for other agents, and runs `bun install` in every skill that
has a `bun.lock`. Any existing file or folder that isn't a symlink is moved to `~/.ai-backup/<timestamp>/`
first. It is safe to run again at any time.

Edits to an existing skill or to `AGENTS.md` apply right away through the symlinks, so on another machine
you only need `git pull`.

## Adding a skill

1. Create `skills/<name>/` with a `SKILL.md` (frontmatter with `name` and `description`).
2. Run `~/ai/install.sh`. A new folder is not linked anywhere until you do, so the skill shows up in
   neither `claude` nor `claude-work` before this step.
3. Start a new Claude Code session. Sessions that are already open keep their old skill list.
4. Commit and push. On other machines: `git pull`, then `~/ai/install.sh` again, because the new folder
   needs its own link there too.

If a skill is missing in one profile only, check that its link exists in that profile's `skills/` folder
(`ls -la ~/.claude-work/skills`) and run `install.sh` again.

## Skills

Only my own skills live here. Third-party skills are installed separately and aren't tracked.

- `visual-breakdown`: takes a real React component apart on a canvas in the browser. Change its values, comment on it
  (a background agent turns that into versions) and save the result in the code. See its README.
- `visual-review`: merged in from the old `bb-review` repo, with its history. See its README.
- `visual-walkthrough`: the agent walks me through a design or prototype on a flow canvas; I annotate the
  screens and send the feedback back. See its README.
- `write-ticket`: keeps tickets short: a 1 to 3 sentence summary, a few acceptance criteria, and optional
  technical notes and test steps with before/after screenshots.

### Design workflow (studio)

The `studio-*` skills live in my design repo, not here: clone it to `~/web/design` (or set `DESIGN_REPO`), then run
`install.sh`. They are linked into every Claude config dir, so they work on either subscription; each skill refuses to run in a repo that has its own design workflow. Without
the repo, `install.sh` skips them with a one-line hint. `AGENTS.md` holds the rule that keeps the studio out of repos
with their own design workflow.

### Setup on a new machine

- The `visual-*` skills need `bun`; `visual-review` and `visual-breakdown` also need `git` (2.43 or newer for the
  second). `install.sh` installs their dependencies.
- `visual-review` PR reviews need `~/.config/visual-review/.env` (see its `.env.example`). Local reviews
  work without it. `visual-walkthrough` and `visual-breakdown` need no configuration.
- The Exposure font is licensed, so it's gitignored. Review and walkthrough use an installed Exposure VAR first.
  Without it, copy `exposure-*.woff2` from `creative-portfolio/src/app/(frontend)/fonts/` into
  `skills/visual-review/src/fonts/` and `skills/visual-walkthrough/src/fonts/` (create the folders) by hand.
