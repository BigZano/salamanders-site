# Read: /history

## Scope and mode
- Mode: Read. The visitor understands something; structure serves comprehension.
- Primary `src/views/History.vue` (/history, Version History). No related targets.
- The page is a ledger in a frame: `src/components/ledger/ledger.css` (frame, index tabs, panes), `src/components/history/` (the register, an open entry, the revoked list) and `src/components/ForgeSheet.vue` (the phone's bottom sheet).

## Audience and job
- The forge and Legion leadership. The server decides who sees it; a refusal reads "Version History is restricted to the forge and Legion leadership", and a signed-out visitor gets only a sign-in prompt. Job: see what changed, when, and by whom. "Nothing here is ever removed."

## Action or task
- Filter (All, Perks, Builds, Privileges) with the index tabs, search (the words it found are marked in the entries), open an entry for its note and what changed, page back with "Older entries". Revert and revoke show only to those allowed.
- The page also holds a "Revoked privileges" section at the foot of the book with "Reinstate", shown only to those who can revoke, and only when there are revocations.
- An entry that a revert undid stays on the page, struck through, and links to the entry that struck it; the revert links back. A link is offered only for an entry that is on the page.

## Proof and content
- The text is the content: dated entries under a heading for each day, the old and the new wording with only the words that changed marked, event snapshots behind a "Full record" toggle. Nothing is summarised or invented.
- The kind of an entry (Perk, Build, Privilege) is written as a word in its colour, not as a stud or a stripe.
- Entries carry member names at run time from the API. They never appear in the repo, a fixture or a screenshot.

## Constraints
- The page walls on Discord sign-in first; a refusal has short plain copy.
- Phone first: a left-aligned reading column, ledes near 52 characters, 44px taps, no horizontal page scroll (an open entry's raw record wraps inside its panel). On a phone an open entry is a bottom sheet that slides up from the foot of the screen, with its actions at the thumb; the panes are denser and carry no blur.
- A long list that wants a quiet volcano profile (DESIGN.md, Layout) and has none today: /history falls to the catch-all profile. The mountain must stay visible through the panes of the book. Text on dense panels at 4.5:1.

## Direction and memorable moment
- Memorable moment: none. Motion is feedback and state only (an entry opening, press, loading, the ring that finds an entry a link pointed at).
- Refuses: stat tiles, charts or a card grid over what is a dated record, and any glow or flame on a log. Heading, intro, controls, list: structure does the work.
- Structure, top to bottom, inside one gold cut-corner frame: the title page (eyebrow, title, lede, when the ledger was last written), the index tabs and the search standing on the register's top rule, the register with its margin rule and its column heads, the "Older entries" line, the revoked list.

## Unresolved
- none
