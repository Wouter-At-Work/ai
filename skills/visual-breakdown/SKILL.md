---
name: visual-breakdown
description: Take a real React component of a repo apart on a canvas in the browser - every part as its own card, with its sizes, spacing, corners, colours and motion values to change by hand or with the design tokens of the project, comments that a background agent works out as versions, and Save to write the result into the code. Use when the user says "/visual-breakdown", "break down this component", "take this component apart", "let me tweak this component", "open it in the breakdown", or wants to adjust how an existing component looks or moves by eye.
---

# visual-breakdown

A local app (this folder). It shows a component from the user's repo, running for real, on a canvas. The user changes
values, leaves comments and goes through versions. **Nothing in the repo changes until they press Save.** Your part is
small: open the right component, make sure it shows something real, and look after what was saved.

## 1. Open it

```bash
bun <skill-dir>/scripts/visual-breakdown.ts <component> --repo <repo> --no-open
```

`<component>` is a name in any spelling (`data table pagination`) or a file. `<repo>` is the folder with the app's
`package.json`, so in a monorepo the app and not the root. The command starts a server in the background, prints the
address and **returns at once**: don't run it in the background and don't wait for it. The first time it installs its
dependencies.

- No component named: leave it out, and the user gets a list of all of them.
- "There is no component called …": it prints the ones close to it. Pick the obvious one, else ask.
- What it shows is the working tree, with everything that isn't committed yet.

## 2. Check what it shows

```bash
bun <skill-dir>/scripts/visual-breakdown.ts --look <component> <scratchpad>/look.png --repo <repo>
```

This prints where the example is, takes a picture of the component and prints the errors and warnings of the page. Read
the picture. When the component breaks there is no picture, only the reason.

The example (`preview.tsx`) is written the first time a component is opened, from how the repo uses it. It is often good
enough. When the component is empty, broken, or shows "Text" and "Label 1" where the app has real content, **edit that
file** until it looks the way it does in the app. It is outside the repo and never written again, so it is safe to change:

- Import from the repo with `@repo/<path from the repo>` or the repo's own shortcuts. Its packages work too.
- Realistic content: names, amounts and lengths as the app has them. Copy them from where the component is used, from
  stories or from fixtures. Never put secrets or real customer data in it.
- "must be used within …" or "No … set": wrap it in that parent or provider. Query clients, routers and providers of
  the repo itself are usually there already.
- A prop that comes from a hook, such as the `table` of a data table: call that hook in `Preview`, as the parent does.
- Texts are missing: import the file that starts the translations, as the entry of the app does.
- Data from an API: fill the query cache (`queries.setQueryData(key, …)`) or give it as props. There is no backend.
- One part of something, such as a dialog's title: show the whole thing around it, open.
- If the component takes `version`, keep `key={version}` on it: it measures itself and has to start over.

Take the picture again after a change. If it still can't be shown (it only runs on a server, or needs too much around
it), say so and propose the closest component that can.

## 3. Hand it over

Run the first command again without `--no-open`: it uses the same server and your example, and opens in their browser.
If they are on another device, give the address instead. Then tell them in a few lines what opened and what they can do, and end your turn:

- The button at the right of the bar shows the parts. Click one to change its values; the diamond opens the tokens.
- `C` and a click leaves a comment for what values can't say. It becomes a version. `H` shows threads and versions.
- Save (Ctrl/⌘+S) writes what is on the canvas into the code.

Comments are for the app's own agent: a Claude Code in the background that works in a copy of the repo and uses the
user's own plan. **Don't work on them yourself**, and don't edit the component's files while the user is busy with it.
If they ask you for a change to it, make it in the code as usual: it shows up on the canvas as a version.

## 4. After Save

When the user says they saved, or asks what changed, read `git diff` in the repo. Look for what the canvas can't know:
the same component used elsewhere, a value that should be a token now, a test or story that has the old one. Say what you
find, and change it only if they want that. Don't commit unless asked.

## Options

- `--list`: the servers that run. `--stop`: stop them, with `--repo` only that one. An agent that is busy stops too;
  its thread says so and goes on after a reply. Check with the user before you stop one that they are using.
- `--no-agent`: comments only wait. `--model <name>`: the model that works on them.
- `--port <number>`: instead of 5310 or the first free one after it.
- `--origin <https address>`: also allow this address, for a tunnel or tailnet. Whoever can reach it can change the code
  and use the user's plan, so only when they ask for it.

`--no-agent`, `--model`, `--port` and `--origin` only count when the server starts: `--stop` first.

## Requirements

`bun` and `git` 2.43 or newer; `claude` for the comments; Chrome or Chromium for `--look`. The repo needs its packages
installed, and React 18 or 19 (it is shown with React 19).

Values can be changed in Tailwind classes (version 3 or 4, without a class prefix) and in plain numbers in the code,
such as those of an animation. For the rest, CSS files among it, there are comments.

Examples, versions and logs are in `~/.local/share/visual-breakdown` (or `$VISUAL_BREAKDOWN_DATA`). When something is
wrong with the server, look in `server-<repo>.log` there.
