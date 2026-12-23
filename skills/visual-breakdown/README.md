# visual-breakdown

Takes a real component of your app apart: see its parts, try other values on it, comment on what values can't say, and
go through the versions. Your code isn't touched until you press Save.

```sh
bun scripts/visual-breakdown.ts --repo ~/code/my-app             # pick a component from the list
bun scripts/visual-breakdown.ts ~/code/my-app/src/ui/button.tsx  # or open one
bun scripts/visual-breakdown.ts --stop
```

It opens in your browser. Nothing has to be prepared in your app: no stories, no config, no extra package.

## As a Claude Code skill

This folder is the `visual-breakdown` skill (`SKILL.md`). `install.sh` in the repo root links it into your skills
directory. `/visual-breakdown button` makes the agent open the component, and first give it realistic content when the
example it starts with has none.

To use only this skill, copy or link this folder to `~/.claude/skills/visual-breakdown`.

## What you need

- [Bun](https://bun.sh), and git 2.43 or newer.
- An app with React 18 or 19, with its packages installed. It is shown with React 19.
- [Claude Code](https://claude.com/claude-code), logged in, for the comments. The rest works without it.
- Chrome or Chromium, for the pictures that the agents take. On an unusual place: set `CHROME_PATH`.

It was tried on Next.js and Vite apps, on Linux with Chromium. macOS should work but wasn't tried. Windows only through
WSL.

## Values

The button on the right shows the parts. Click one, then drag a number, type one, or use the arrow keys. The small
diamond next to a size opens the design tokens: the project's own first, then Tailwind's. The link button changes every
value that is the same along with it. A part with more than five values gets tabs above the bar, with a dot on a tab
that has a change in it.

It finds Tailwind classes (version 3 or 4) and plain numbers in the code, such as those of an animation. Hover colours,
CSS files, style objects and Tailwind classes with a prefix can't be changed this way: leave a comment for those.

| Key | |
| --- | --- |
| `/` or Ctrl/⌘+K | another component |
| `C` | comment: click what it is about, type, Enter |
| `H` | the threads, with their versions |
| Ctrl/⌘+S | save in the code |
| Escape | one step back |

## Threads and versions

Every comment starts a thread. It goes to Claude Code, which works in its own copy of the repo while you go on. One at a
time for every component; the rest waits in line. What it makes becomes a version, and shows up on the canvas unless you
were looking at an older one. It can also ask something back. Your values stay on top of what it made.

The list shows the threads first; open one for what was said and the versions that came out of it. What you changed
yourself is under “Changed by hand”. Every version stays. Click one to see it, and Save writes the one you see. Undo puts
the old text back. What changes in the code by other hands comes in as a version too.

It uses your own Claude Code, and so your own plan. That agent may read and edit in its copy, and take pictures of the
component. Anything else that needs permission is refused, unless the Claude Code settings in your repo allow it.

## When a component shows nothing

It is shown with an example, written from how the repo uses it, with the query client, router and providers it needs
when those are easy to find. The message on the canvas says where that file is. Change it when it needs other content;
it is never written again once it is there. Pages that only run on a server can't be shown, and there is no backend.

## Options

| | |
| --- | --- |
| `--repo <path>` | which code: also a worktree, or one app of a monorepo |
| `--look <component> [picture.png] [steps]` | a picture of it; the steps are in `scripts/look.ts` |
| `--list`, `--stop` | the servers that run; stop them, or only the one of `--repo` |
| `--no-open` | print the address only |
| `--no-agent` | comments only wait |
| `--model <name>` | the model that works on the comments |
| `--port <number>` | instead of 5310 or the first free one after it |
| `--origin <url>` | also allow this https address, such as that of a tunnel |

The server only listens on `127.0.0.1`. Whoever can reach an address that you allow with `--origin` can change your code
and use your plan.

Examples, versions and logs are in `~/.local/share/visual-breakdown`, or in `$VISUAL_BREAKDOWN_DATA`. Delete that folder to
start over; your code has everything you saved. Google fonts of a Next app are fetched from Google once and kept there.

## How it is made

- `scripts/visual-breakdown.ts` starts the server and finds the component, `scripts/look.ts` takes the pictures.
- `src/server/analyse.ts` reads the code and gives every element and value an id. `source.ts` adds those ids while the
  code is on its way to the page, and writes values back.
- `project.ts` finds the components and fonts of a repo, `styles.ts` its styles, `example.ts` writes the examples.
- `history.ts` keeps the versions, in a git folder of its own. `agent.ts` works through the comments.
- `src/app` is the canvas. `tree.ts` makes the parts from what is on the page, `stage.ts` moves everything in one loop,
  `notes.tsx` has the threads and the versions.

The canvas is built when the page loads, so reload after changing something in `src/app`. Use `--stop` for the rest.
`bun run check` checks the types.

Text that changes morphs with [torph](https://torph.dev), and the tabs melt into the bar with
[liquid-gooey](https://libraries.dev/gooey). The idea comes from the component breakdown that
[CJ showed on X](https://x.com/CJfromJBW/status/2120862806505353670); this is written from scratch.
