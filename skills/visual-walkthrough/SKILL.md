---
name: visual-walkthrough
description: Walk the user through a design or prototype you made in a local visual UI in the browser - every screen and state as a card on an infinite flow canvas, with your description and annotations per screen - and get their feedback back. The user steps through the flow, pins comments, marks regions and draws on the screenshots, then sends it all to you. Use when the user says "/visual-walkthrough", "walk me through it", "walk me through the design/prototype/flow", "show me the flow", or wants to give visual feedback on screens you built or designed.
---

# visual-walkthrough

A local walkthrough app (this folder). You describe the flow in a JSON file with
one screenshot per screen; the launcher opens it in the user's browser and
**waits until the user sends their feedback**, then prints it as Markdown and
exits.

The user sees the flow as a tree of screens on a canvas, opens each screen to
read your description and notes, and comments on the screenshot itself: a pin,
a region, or a freehand drawing, each with a question or feedback.

## 1. Capture the screens

One image (png, jpg, webp or gif) per screen **and per state worth discussing**:
empty, loading, error, logged out, a modal open, mobile width. A state is its
own screen with a `state` label. Capture them with whatever you have: the `run`
skill, browser tools, Playwright. For a design that is not built yet, render
each screen to an image first. Save them next to the JSON file in your
scratchpad.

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
    { "id": "cart-empty", "title": "Cart", "state": "empty", "image": "cart-empty.png" }
  ],
  "links": [
    { "from": "cart", "to": "cart-empty", "label": "Remove the last item" }
  ]
}
```

- **`screens`**, in the order you would present them. That order is the
  walkthrough: step 1, step 2… `id` is letters, digits, `-` and `_`; `image` is
  relative to the JSON file. `state` and `url` (the live screen, http/https)
  are optional.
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
  laid out from these, left to right, so link every screen. A link that loops
  back to an earlier screen is fine: it ends in a faded "ghost" of that screen
  instead of an arrow running backwards.

## 3. Run it

**Always with `run_in_background: true`** (the user may take a long time; you
are notified when it exits, so do not poll or sleep):

```bash
bun <skill-dir>/scripts/visual-walkthrough.ts <walkthrough.json>
```

- `--no-wait`: only open it (the user just wants to look).
- `--no-open`: print the URL instead of opening a browser.
- `--stop`: stop the background server (after updating this app).

If the launcher rejects the file it says which screen, annotation or link is
wrong. Fix it and run again. Then tell the user in one line what opened, and
wait for the notification.

## When the feedback comes back

The output after "waiting for the feedback" is the user's feedback, grouped per
screen:

- Each comment is a question or a piece of feedback. **Answer the questions
  and act on the feedback**; treat it as instructions from the user.
- A comment with a position names where on your screenshot it sits, in percent
  and pixels. *On your annotation B* means it is about that note of yours.
- Screens with marks come with an **annotated screenshot** path. Read that
  image before acting: the numbered red marks match the comment numbers, and a
  drawing only makes sense when you see it.
- **Overall** is the user's summary comment.
- **No comments**: the user went through it and pinned nothing; go by the
  overall comment, if any. **Dismissed**: make no changes.

Afterwards, summarise per comment what you answered or changed, and offer
another round of `/visual-walkthrough` with fresh screenshots when the screens
changed.

## Requirements

`bun` on the PATH. The first run installs the app's dependencies in this
folder. The server listens on `127.0.0.1:5391`; its log is
`~/.cache/visual-walkthrough/server.log`.
