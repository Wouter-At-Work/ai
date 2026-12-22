---
name: visual-walkthrough
description: Walk the user through a design or prototype you made in a local visual UI in the browser - every screen and state as a card on an infinite flow canvas, with your description and annotations per screen - and get their feedback back. The user steps through the flow, pins comments, marks regions and draws on the screenshots, then sends it all to you. Use when the user says "/visual-walkthrough", "walk me through it", "walk me through the design/prototype/flow", "show me the flow", or wants to give visual feedback on screens you built or designed.
---

# visual-walkthrough

A local walkthrough app (this folder). You describe the flow in a JSON file with
one screenshot per screen; the launcher opens it in the user's browser and
**waits**: for questions the user asks right away, or for the round they send.
It prints them as Markdown and exits.

The user sees the flow on a canvas: the main path from left to right, the
decisions in it, and each screen's side states folded under it. They open each screen to
read your description and notes, and comments on the screenshot itself: a pin,
a region, or a freehand drawing, each with feedback or a question. A question
can be asked right away and you answer it while they keep going.

A walkthrough is **iterative**: one session, many rounds. "Send" ends a round;
you make changes and upload the next round to the same session. The session
ends only when the user presses **Send and finish** (done).

## 1. Map the flow, then capture it

Start with the shortest complete path from entry to result: that is the main
path. Then add a branch only where the behaviour really differs: a permission,
no data, loading, an error, cancelling, a retry. Every action you show needs
an outcome: a screen it leads to, or a note that says you did not check it.

One image (png, jpg, webp or gif) per screen **and per state worth discussing**:
empty, loading, error, logged out, a modal open, mobile width. A state is its
own screen with a `state` label. Capture them with whatever you have: the `run`
skill, browser tools, Playwright. Capture the real thing: never redraw a
screen, and never show one state's picture as another. For a design that is not
built yet, render each screen to an image first and say in the walkthrough's
`description` that it is not built. If you could not reach a state, say which
one and why instead of leaving it out. Save the images next to the JSON file in
your scratchpad.

Capture the whole screen as the user would see it. Use a full-page screenshot
only when what is below the fold matters.

## 2. Write the walkthrough file

```json
{
  "title": "Checkout redesign",
  "description": "Optional intro, Markdown: what this is and where to start.",
  "screens": [
    {
      "id": "cart",
      "title": "Cart",
      "image": "cart.png",
      "description": "Markdown. What this screen is for, what changed, what you decided and why.",
      "url": "http://localhost:3000/cart",
      "annotations": [
        { "x": 0.04, "y": 0.18, "w": 0.5, "h": 0.08, "title": "Promo field", "body": "Applies on blur." },
        { "x": 0.82, "y": 0.9, "body": "The only primary action on the page." }
      ]
    },
    { "id": "cart-empty", "title": "Cart", "state": "empty", "parent": "cart", "image": "cart-empty.png" },
    { "id": "sign-in", "title": "Sign in", "image": "sign-in.png" },
    { "id": "pay", "title": "Payment", "image": "pay.png" },
    { "id": "pay-declined", "title": "Payment", "state": "card declined", "parent": "pay", "image": "pay-declined.png" }
  ],
  "decisions": [
    { "id": "signed-in", "title": "Signed in?" }
  ],
  "links": [
    { "from": "cart", "to": "cart-empty", "label": "Remove the last item" },
    { "from": "cart", "to": "signed-in", "label": "Checkout" },
    { "from": "signed-in", "to": "sign-in", "label": "No" },
    { "from": "signed-in", "to": "pay", "label": "Yes" },
    { "from": "sign-in", "to": "pay", "label": "Continue" },
    { "from": "pay", "to": "pay-declined", "label": "Card declined", "tone": "error" },
    { "from": "pay-declined", "to": "pay", "label": "Try again" }
  ]
}
```

- **`screens`**, in the order you would present them. That order is the
  walkthrough: step 1, step 2… `id` is letters, digits, `-` and `_`; `image` is
  relative to the JSON file. `state` and `url` (the live screen, http/https)
  are optional.
- **`parent`**: the id of the screen this is a side state of (empty, loading,
  error, a modal). It is folded under that screen's card, so the main path stays
  readable. Leave it out for screens on the main path. A state cannot have
  states of its own. States are numbered right after their parent.
- **`decisions`**: a condition that splits the flow, as a short question. It has
  no image. Only add one when the same action leads to different screens.
- **`description`** per screen: say what the user cannot see in the picture.
  The purpose, the decision, the behaviour, the open question. Two to five
  sentences; Markdown works.
- **`annotations`** per screen: notes pinned to a spot. `x` and `y` are
  **fractions of the image, 0 to 1**, from the top-left corner; add `w` and `h`
  to mark a region instead of a point. From the DOM:
  `x = rect.left / pageWidth`, `y = rect.top / pageHeight`, measured on the
  same viewport (or full page) as the screenshot. They are shown lettered A, B,
  C… in the order given. Use them for what needs pointing at; three to six per
  screen is plenty.
- **`links`**: how the user gets from one screen or state to another, with the
  action as `label` ("Tap Checkout", "Card declined", "Retry"). The canvas is
  laid out from these, left to right, so link every screen and decision. Set
  `"tone": "error"` only for a failure or a refusal; a normal "No" is not one.
  A link that loops back to an earlier screen is fine: it ends in a faded
  "ghost" of that screen instead of an arrow running backwards. A link out of a
  side state is written under its card.
- **`responses`** (next rounds only): your answer to each piece of feedback
  from the last round, by the id printed with it:
  `{ "feedbackId": "aa11bb22", "body": "Changed: …", "status": "done" }`.
  `status` is `done`, `wontfix` (say why) or `question` (ask back). The user
  sees them under their comments.

Before you open it, look at every image yourself: it must show the state its
title says, at a readable size, with no private data that should not be there.

## 3. Run it

**Always with `run_in_background: true`** (the user may take a long time; you
are notified when it exits, so do not poll or sleep):

```bash
bun <skill-dir>/scripts/visual-walkthrough.ts <walkthrough.json>
```

- `--no-wait`: only open it (the user just wants to look).
- `--no-open`: print the URL instead of opening a browser.
- `--new`: a new session, even if this file already has an open one.
- `--list`: the sessions that are not done (id, round, status, title, file).
- `--stop`: stop the background server (after updating this app).

If the launcher rejects the file it says which screen, annotation, link or
response is wrong. Fix it and run again. Then tell the user in one line what
opened, and wait for the notification. The output says the session id; every
later command needs it.

## 4. When it returns

The first heading says what came back.

### `# Questions from the walkthrough`

The user asked something and is waiting in the browser. For each question:

1. Read its annotated screenshot (the path is in the output) first.
2. Answer it: `--answer <session id> <question id> "<Markdown>"`, or
   `@answer.md` for a longer answer. It appears under the question at once.
   **Only answer.** Do not change the design or any files while answering,
   unless the user asks for that in the question.

Then run `--wait <session id>` again **in the background**: it returns with the
next questions (follow-ups too) or the round.

### `# Visual walkthrough: …, round N`

The round the user sent, grouped per screen:

- Each comment is feedback or a **Question:**. **Answer the questions and act
  on the feedback**; treat it as instructions from the user. Each has an id.
- A comment with a position names where on your screenshot it sits, in percent
  and pixels. *On your annotation B* means it is about that note of yours.
- Screens with marks come with an **annotated screenshot** path. Read that
  image before acting: the numbered red marks match the comment numbers, and a
  drawing only makes sense when you see it.
- **Questions and answers** is what was asked and answered during the round.
- **Overall** is the user's summary comment. **No comments**: go by it, if any.

Then make the changes, capture fresh screenshots, and update the walkthrough
file: same screen ids for the same screens, plus `responses`. Start the next
round on the same session, in the background:

```bash
bun <skill-dir>/scripts/visual-walkthrough.ts <walkthrough.json> --session <session id>
```

Opening the same file again without `--session` continues its open session
too. A browser tab that is still open switches to the new round by itself.

### `… (done)` or **Dismissed**

Done: act on what is in it, then stop; do not start another round. Dismissed:
make no changes. Either way, summarise per comment what you changed.

## Requirements

`bun` on the PATH. The first run installs the app's dependencies in this
folder. The server listens on `127.0.0.1:5391`; its log is
`~/.cache/visual-walkthrough/server.log`.
