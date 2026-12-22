---
name: write-ticket
description: Write or rewrite a ticket so it is short and readable - a 1 to 3 sentence summary, a few acceptance criteria, and optional technical notes and test steps with before/after screenshots. Use whenever you create, draft, split, rewrite or shorten a ticket, issue, bug report, user story or task in any tracker (Jira, ProjectProject, GitHub, Linear), also when that is one step of a larger job, and when adding test instructions or screenshots to a ticket.
---

# write-ticket

Someone should understand the ticket in under 30 seconds. Write only what the
reader needs to build it and test it.

## Format

```markdown
Title: <what changes, in under 10 words>

<Summary: 1 to 3 sentences. What is wrong or missing, for whom, and what we want instead.>

## Acceptance criteria
- [ ] <observable result>

## Technical notes
- <something the builder would not find quickly>

## Testing
1. <where to go and what to do> → <what you should see>

| Before | After |
| --- | --- |
| <screenshot> | <screenshot> |
```

Leave out any optional section that has nothing useful in it. No empty
headings, no "N/A".

- **Summary** (always): no background story, no restating the title.
- **Acceptance criteria** (always): usually 2 to 5, never more than 7. One line
  each, a result you can check with yes or no. Skip what is always expected
  ("no console errors", "code is reviewed", "works as before") and do not split
  one result into several criteria.
- **Technical notes** (optional): at most 3 bullets. A file, endpoint, cause,
  constraint or dependency. Not an implementation plan.
- **Testing** (only if someone can test it by using the product): see below.

More than 7 real criteria means the ticket is too big. Propose a split into
separate tickets; do not squeeze them together or drop requirements silently.

## Testing

Write for a tester who has not seen the code.

- At most 5 steps, each with its expected result. Start with the page or URL,
  and the role or test data if it matters.
- Cover the main path, plus an edge case only if it is likely to break.
- Leave the section out for work with no visible effect, such as a refactor.

Screenshots, for visible changes only:

- **Before**: capture the current state when you write the ticket, if you can
  reach the screen. For something new there is no before; leave it out.
- **After**: add it once the change is built. Until then use the design if there
  is one, labelled "Design", or leave the column out.
- One pair is normally enough. Same screen, same size, cropped to what changed.
- Upload the images to the ticket; a local file path is useless to others. If
  you cannot capture or upload them, say so to the user, not in the ticket.
- Use test data. No real customer details, tokens or passwords in the image.

## Rules

- Never invent requirements. If something essential is unknown, ask the user;
  if it can wait, add one line to the ticket: `Open question: ...`.
- Write in the language the project's tickets already use, in plain words.
- If the project has its own ticket template or fields, use its headings and
  put each part in the matching field. The length limits here still apply.
- When rewriting a ticket, keep every real requirement, link and attachment.
  Tell the user what you removed if it was more than wording.

## Example

```markdown
Title: Keep invoice filters after opening an invoice

Filters on the invoice list reset when you open an invoice and go back, so
finance has to set them again every time. The list should keep them.

## Acceptance criteria
- [ ] Going back from an invoice shows the list with the same filters
- [ ] The filters survive a page refresh
- [ ] "Clear filters" still resets everything

## Technical notes
- Filters live in component state in `InvoiceList.tsx`; the order list already
  keeps them in the URL.

## Testing
1. Go to Invoices and filter on "Overdue" → only overdue invoices show
2. Open an invoice and go back → the "Overdue" filter is still on
3. Refresh the page → the filter is still on
4. Click "Clear filters" → all invoices show
```

## Before you save

Delete every sentence the builder or tester would not miss. Then check the
limits: 3 sentences, 7 criteria, 3 notes, 5 test steps. They are maximums, not
targets.
