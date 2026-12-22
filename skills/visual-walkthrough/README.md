# visual-walkthrough

A local UI in which an agent walks you through a design or prototype it made, and
you give feedback by annotating the screens.

- **Flow**: the main path is a row of cards on an infinite canvas
  ([React Flow](https://reactflow.dev), laid out with dagre), joined by arrows
  labelled with the action that leads there and routed around the cards.
  Decisions sit between them, failures are red, and a screen's side states
  (empty, error…) are folded under it until you open them. A large flow opens
  at a readable size on its first screens, with a minimap for the rest. Arrows
  always enter a card on the left and leave on the right; a link that loops back
  ends in a faded ghost of the screen it returns to. The canvas has the whole
  window. Pan, zoom, drag cards around; coming back from a screen leaves it as it
  was.
- **Screen**: click a card and its screenshot grows out of the canvas, with the
  outline of all steps on the left and the agent's description and notes on the
  right. The notes are lettered (A, B, C…) and pinned to the picture. **← Flow**,
  `Esc` or a click beside the screenshot goes back.
- **Annotate**: click for a pin, drag for a region, or draw around something.
  Each mark takes feedback or a question. You can also comment on one of the
  agent's notes or on the whole screen.
- **Ask now**: a question can go to the agent right away. Its answer shows up
  under the question (the page checks every 3 seconds while you wait), and you
  can ask a follow-up in the same thread. The outline marks screens with
  open (bold) and answered questions.
- **Rounds**: **Send round N** lists everything you wrote per screen, takes an
  overall comment, and hands it to the agent as Markdown, with copies of the
  screenshots that have your marks drawn on them. The agent answers with the
  next round in the same tab: new screenshots, with your earlier comments, its
  responses and the Q&A under **Earlier rounds** per screen. Switch rounds at
  the top to see an earlier one as it was. **Send and finish** ends the
  walkthrough.
- Your comments, questions and viewed steps are kept on the server, so a reload
  or another browser loses nothing.
- Keys: `←` / `→` (or `k` / `j`) previous / next step, `Enter` open the screen,
  `Esc` back to the flow, `f` switch view, `0` whole flow, `1` 100%, `+` / `-` zoom,
  `c` / `d` point-or-area / draw,
  `Ctrl/⌘+Enter` saves a comment.

## As a Claude Code skill

This folder is the `visual-walkthrough` skill (`SKILL.md`). `install.sh` in the
repo root links it into your skills directory. `/visual-walkthrough` makes the
agent capture its screens, write the walkthrough file and open it.

The launcher works without an agent too:

```sh
bun scripts/visual-walkthrough.ts <walkthrough.json> [--session <id> | --new] [--no-wait] [--no-open]
bun scripts/visual-walkthrough.ts --wait <id>
bun scripts/visual-walkthrough.ts --answer <id> <question id> <text | @file.md>
bun scripts/visual-walkthrough.ts --list
bun scripts/visual-walkthrough.ts --stop
```

`SKILL.md` describes the walkthrough file. The launcher starts the server in the
background on first use (log in `~/.cache/visual-walkthrough/server.log`), opens
your browser and, unless `--no-wait`, waits. It prints and exits on the first of:
questions you asked right away (`# Questions from the walkthrough`), or the round
you sent (`# Visual walkthrough: …, round N`). `--wait` waits again on a session.
Opening the same file again, or `--session <id>`, uploads it as the next round;
a round you have not sent yet gets the new screens in place and keeps your
comments.

Sessions (all rounds, comments and questions), the screenshots and the
marked-up copies live in `~/.cache/visual-walkthrough` and are kept after the
walkthrough is done. Creating a session or round, listing sessions, waiting and
answering need the secret in `~/.cache/visual-walkthrough/secret`, and the
server only answers requests whose `Host` and `Origin` are its own address.

## Notes

- Same design language as `visual-review` (tokens, chrome chips and dot-grid icons
  from `creative-portfolio`). The text face, Exposure (205TF), is licensed and kept
  out of git: an installed Exposure VAR is used first; otherwise copy
  `exposure-*.woff2` into `src/fonts/`. Without either the UI falls back to Georgia.
- Positions are fractions of the screenshot (0–1), so they hold at any zoom and
  for 2× screenshots.
- The folded states, decisions, red failures and the readable opening size are
  ideas from [ui-journey-review](https://github.com/OffloopHQ/ui-journey-review)
  (MIT); no code was copied.
- `VISUAL_WALKTHROUGH_PORT` overrides the port (default 5391).
- Sessions from before rounds existed are ignored.
