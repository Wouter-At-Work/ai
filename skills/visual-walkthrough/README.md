# visual-walkthrough

A local UI in which an agent walks you through a design or prototype it made, and
you give feedback by annotating the screens.

- **Flow**: every screen and state is a card on an infinite canvas
  ([React Flow](https://reactflow.dev), laid out with dagre), joined by arrows
  labelled with the action that leads there. Arrows always enter a card on the
  left and leave on the right; a link that loops back ends in a faded ghost of
  the screen it returns to. Pan, zoom, drag cards around.
- **Screen**: one screenshot at a time with the agent's description and its
  lettered notes (A, B, C…) pinned to the picture.
- **Annotate**: click for a pin, drag for a region, or draw around something.
  Each mark takes a question or feedback. You can also comment on one of the
  agent's notes or on the whole screen.
- **Send to agent** lists everything you wrote per screen, takes an overall
  comment, and hands it to the waiting agent as Markdown, with copies of the
  screenshots that have your marks drawn on them.
- Your comments and viewed steps are kept in the browser until you send, so a
  reload loses nothing.
- Keys: `←` / `→` (or `k` / `j`) previous / next step, `Enter` open the screen,
  `Esc` back to the flow, `f` switch view, `c` / `d` point-or-area / draw,
  `Ctrl/⌘+Enter` saves a comment.

## As a Claude Code skill

This folder is the `visual-walkthrough` skill (`SKILL.md`). `install.sh` in the
repo root links it into your skills directory. `/visual-walkthrough` makes the
agent capture its screens, write the walkthrough file and open it.

The launcher works without an agent too:

```sh
bun scripts/visual-walkthrough.ts <walkthrough.json> [--no-wait] [--no-open]
bun scripts/visual-walkthrough.ts --stop
```

`SKILL.md` describes the walkthrough file. The launcher starts the server in the
background on first use (log in `~/.cache/visual-walkthrough/server.log`), opens
your browser and, unless `--no-wait`, prints your feedback to stdout.

Sessions, the screenshots and the marked-up copies live in
`~/.cache/visual-walkthrough`. Creating a session or reading its result needs the
secret in `~/.cache/visual-walkthrough/secret`, and the server only answers
requests whose `Host` and `Origin` are its own address.

## Notes

- Same design language as `visual-review` (tokens, chrome chips and dot-grid icons
  from `creative-portfolio`). The text face, Exposure (205TF), is licensed and kept
  out of git: an installed Exposure VAR is used first; otherwise copy
  `exposure-*.woff2` into `src/fonts/`. Without either the UI falls back to Georgia.
- Positions are fractions of the screenshot (0–1), so they hold at any zoom and
  for 2× screenshots.
- `VISUAL_WALKTHROUGH_PORT` overrides the port (default 5391).
