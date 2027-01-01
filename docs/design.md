# Design: margin notes

grammarfree lives inside other people's text fields. The in-page UI has one job:
show what is worth changing without getting in the way, and make accepting or
declining a change a flick of the wrist. Everything else (settings, popup,
welcome page) shares the same calm surfaces so the product feels like one thing.
The website is made of the buddy's paper instead (see Website).

The direction is a friendly stationery set: calm, neutral surfaces in the spirit of
a modern notes app, with warmth concentrated in two places only, the hand-drawn
marks under words and the sticky-note buddy in the corner of a field.

## Colour

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `--gf-paper` | `#ffffff` | `#1e1f24` | Surfaces |
| `--gf-wash` | `#f4f5f7` | `#2a2b31` | Hover, wells, segmented tracks |
| `--gf-rule` | `#e6e7eb` | `#363840` | Borders, dividers |
| `--gf-ink` | `#24252b` | `#ecedf0` | Text, primary buttons |
| `--gf-graphite` | `#6c6e78` | `#a2a5ae` | Secondary text |
| `--gf-faint` | `#9a9da6` | `#7b7e88` | Placeholders, disabled |
| `--gf-sticky` | `#ffe15a` | `#f2cf3d` | The buddy's paper, and the website's lemon sheet. Never text, never a highlight. |
| `--gf-focus` | `#4c6fff` | `#7d97ff` | Focus rings, links |
| `--gf-warn` | `#b86e00` | `#f0ad45` | A status that needs the person: no key yet, unsaved changes |

The tokens live in `src/ui/tokens.css`, and that file is the only copy. The
extension imports it and the site's build inlines it into `site.css`, so a
colour, size or radius changes in one place.

Suggestion kinds keep their meaning everywhere:

| Kind | Light | Dark | Underline |
| --- | --- | --- | --- |
| Correctness | `#e5484d` | `#ff7b7b` | Tight squiggle |
| Clarity | `#3e6bef` | `#7c9bff` | Single pencil line |
| Engagement | `#1f9d63` | `#4cc38a` | Dotted |
| Delivery | `#8d4fd8` | `#b78cf5` | Dashed |

Each kind has both its own colour and its own hand-drawn stroke: the colour
reads at a glance, the stroke adds variety and still tells kinds apart for people
who can't separate the colours. Underlines on a page follow the field's own
surface (light or dark text), not the OS theme.

The strokes are 7px tiles drawn at 2.2 to 2.4px, bold enough to read at a glance
on any text size. Each is centred max(4px, 0.22em) under the text's measured
baseline, so it sits the same distance from the words in every font, whatever
the font's descent. A highlighted word gets a faint wash of its kind's colour;
what a fix brings in is bold ink over a low marker swipe in the same colour.
Yellow stays with the buddy; on the website it is also the buddy's own paper
laid out as a sheet (see Website).

The buddy's paper is the user's choice of seven stationery colours (lemon,
tangerine, coral, bubblegum, lilac, sky, mint; `src/ui/buddy/palette.ts`). Each
sets `--gf-sticky`, a darker `--gf-sticky-back` seen on the folded corner and a
`--gf-sticky-blush` for the cheeks; the ink on it is always `--gf-sticky-ink`.
Lemon is the default and the colour of the brand.

## Type

Atkinson Hyperlegible Next for everything: UI, the user's words in cards and
proofs, headings, the website. It was drawn for legibility, which suits a tool
about clear writing, and its distinct letterforms give personality without
decoration. One family keeps the extension small and consistent.

- Scale (extension): 11.5, 13, 14, 16, 20, 28. Website display: 30 to 104.
- Weights: 400 body, 600 labels and buttons, 750 headings with -0.02em tracking.
- The user's words are 15px ink; the tool's words are 13px graphite.
- Sentence case. No all-caps labels, no middle-dot meta strings, no arrows on links.
- No eyebrow labels above headings, on the website either.

## Shape and depth

- Radii by role: pills and chips 999px (`--gf-r-pill`), small inline tags and
  keys 4px (`--gf-r-tag`), buttons and inputs 8px (`--gf-r-control`), cards and
  popovers 12px (`--gf-r-card`), the panel 16px (`--gf-r-panel`).
- Spacing steps of 4, 8, 12, 16, 24 and 32px (`--gf-space-1` to `--gf-space-6`).
- Controls are shared. `src/ui/components.css` holds the buttons (`gf-btn`:
  primary in ink, quiet on paper with a rule, ghost), the segmented control,
  the switch and the kind marks, for the extension's pages and the in-page UI
  alike; the site's pictured controls follow it. `src/pages/base.css` holds the
  page-level base for settings, popup and welcome.
- The place you are is underlined with the pencil stroke (`--gf-stroke`): the
  site's header and docs menu, the settings sidebar and the panel's tabs. No
  filled pills or bars for the current item.
- Floating surfaces (card, toolbar, panel, buddy pill): 1px hairline plus a soft
  layered shadow. Settings uses borders, not shadows. The
  website's paper has a hard cut edge, never a blurred shadow.
- Motion answers the user: underlines draw in once when a suggestion first
  appears, a card grows 120ms from its word. The buddy is the one exception
  and the only thing that moves on its own (below). `prefers-reduced-motion`
  turns all of it off, the buddy included.

## The buddy

One character, drawn the same way everywhere (the corner of a field, the
extension's pages, the website, the toolbar icon) by one engine in
`src/ui/buddy`. It is a square sticky note with a face, and it is procedural
rather than a set of drawings. The face is a few strokes whose lengths, angles
and bends sit on springs, so any expression morphs into any other. The paper
folds along real creases. Hand-keyed clips play on top for reactions and idles.
One animation frame drives every buddy on a page and writes only what changed.

- **Face.** A few solid shapes in the paper's ink (`face.ts`): two soft-block
  eyes with a white glint and a small brushed mouth, thick in the middle and thin
  at its corners. Feeling comes from the eyes first: a lid lowers the top, level
  or slanted, and the eye is redrawn as a soft block in what is left; asleep it
  closes into a sagging arc, happy into a rising one, and size and tilt do the
  rest. The glint is white and whole or it is not there: it slides and shrinks to
  stay inside the eye and never fades. Each mood is a pose of those numbers:
  - content when clear;
  - a little lowered while checking, one eye large behind the magnifying glass;
  - tall, wide open eyes and an open smile with ideas;
  - worried, slanted lids and a wavy mouth for a mistake;
  - sleepy arcs and z's when paused;
  - sagging eyes and a frown when the AI check failed;
  - happy arches when a rewrite lands.
- **Blink.** The lids meet on a sagging line below the middle, hold a moment and
  open a touch too wide. Every change of mood starts behind one, so one expression
  shuts and the next opens. Closed eyes do not blink.
- **Looking.** The eyes dart and hold, as eyes do, and never drift. A long glance
  goes through a blink, and the eye further away narrows a little.
- **The pad behind.** At rest, only a sliver of the next two sheets peeks out
  behind the note's corner. They fan out when the pointer is over it, riffle
  while a check runs, and give a small shake when something changes.
- **Folds.** The models are data (`models.ts`): ordered creases, each a line
  across the square (or across part of it, `only`) with a side that moves and
  an angle. Angles of 180 are flat folds that stack layers; smaller ones are
  hinges that stay open. The engine (`origami.ts`) cuts the square into facets
  along them and folds each facet in 3D, drawing SVG polygons: front in the paper
  colour, back in `--gf-sticky-back`, lit by their tilt. The fan and the crane
  cannot be folded along straight lines alone, so they are panels with shared
  corners moved step by step (`sculpt.ts`).
  - **Paper bends before it creases.** `roll` spreads a fold over a curved strip,
    so a curled corner or a blanket is a bend, not a hinge, and its flap leads
    with the free edge.
  - **A crease is crisp.** A flap laid flat swings over gathering speed, stops
    dead on the paper and is pressed there for a moment before the next one moves
    (`crease` in `motion.ts`). Only paper left standing settles with a swing.
  - **Models are folded the way they are taught.** One crease at a time, in the
    order a person would make them, and each fold makes the paper smaller. The fan
    is pleated blade by blade until it is one blade wide, then flicked open. The
    subjects are Japanese, and each stands for one thing: the fan (sensu) for
    nothing left to fix, the crane for a rewrite that is done.
  - **Every model starts and ends as the note.** Going from one to another
    unfolds the old one in reverse, then folds the new one in order.
  - **The face is printed on the front.** It stays where it is while a corner
    curls (grip, tucked, droop). A model with no face is folded from the back of
    the note: the note turns over, and the sheet is swapped for the one that
    folds at the instant it is edge-on, when there is nothing to see.
  - **Which side shows is decided by perspective**, not by which way a panel
    points: near the edge of the drawing the two differ by a few degrees.

  To add a model: write its creases (`src/ui/buddy/models.ts` for the product,
  `src/lab/folded.ts` for the lab), choose the `view` that turns it to you, and
  name it in `src/lab/params.ts`. `tests/origami.test.ts` checks that it folds
  and unfolds, and `tests/fold-continuity.test.ts` that nothing jumps on the way.

  | Model | When |
  | --- | --- |
  | Flat, with a thought bubble | Ideas |
  | Flat | Clear, and a mistake |
  | Grip (a corner curls round the magnifier) | Checking |
  | Tucked in (the bottom edge pulled up like a blanket) | Paused |
  | Droop (the top corner flops forward) | The AI check failed |
  | Crane, which beats its wings and settles | A rewrite just landed |
  | Fan | The cheer when the last suggestion is fixed |
  | Dog-ear, corner peek, paper plane, boat, samurai helmet, Mount Fuji, butterfly, cup, cicada, cat, pinwheel, masu box, swan, the full crane | The lab only |

- **Motion.** Springs move the face and body: it squashes and stretches and
  always settles back to a crisp square. Its breath deepens and fades with the
  mood and never cuts out. A magnifier passes over the page while it checks and
  makes the eye behind it bigger; a pencil jots notes and ticks off a fix;
  sparks in the paper's colours go off for the cheer.
- **Reactions.** A new suggestion is a nudge, a fix a tick, nothing left a
  cheer; hovering waves hello and fans the pad, pressing squashes it, and it
  hops when it moves. Its eyes follow the pointer, and the caret while the
  user types.
- **Movement setting.** Lively (the default) idles and riffles its pad. Calm
  moves only to tell the user something. Still never moves: folds snap to their
  pose (no crane, no fan), but the face still changes. `prefers-reduced-motion`
  is Still.
- **Depth is shadow, not tint.** A panel that stands clear above another casts a
  soft two-part shadow onto it, clipped to the panels beneath so the page behind
  is never shaded, plus a faint ground shadow for the whole sheet, which falls
  away from it as it flies (only at 56px or larger). The shadow grows from
  nothing with the panel's height, so a sheet folded flat has none, and one that
  only meets another at a crease never bleeds across it. Creases are thin opaque
  lines, thinner on a larger buddy than its size alone would make them; a panel's
  outline is its crease width, so the line never breaks at a corner.
- **The lab.** `buddy-lab.html` shows every mood, fold and reaction, with paper
  colours, movement levels and a cycle to play. It is in test and dev builds
  of the extension only (`pnpm build:test`), and on the site at `/buddy-lab`,
  unlinked and noindexed. Query parameters set the start state for
  screenshots, by id or by the name the lab shows (`src/lab/params.ts`):
  `?mood=error&pose=boat&paper=sky&motion=still`, or `?mood=ideas`;
  `fold=0.5` starts part-folded.
  - The lab is an application, not a page: the window never scrolls. A menu bar,
    a toolbar and a status bar frame four docks. Each view is a panel the View
    menu shows or hides, and a dock with several panels offers them as tabs.
    Splitters take the pointer or the arrow keys (Shift for bigger steps), and
    the layout is saved in the browser (`src/lab/shell/layout.ts`).
  - With a model held, dragging across the buddy folds it by hand. Under it sit
    play, back and next, and a slider with a tick where each fold lands and the
    name of the fold in words. Live hands it back to its own timing.
  - Every tile acts: a sequence frame moves to that fold, a mood or model cell
    picks it.
  - `?edit=1&pose=crane` opens the editor: the inspector for the selected fold,
    the model's view and paper, the TypeScript to paste back, and a timeline of
    the folds. The Sheet panel lets you move a crease's ends and moving side on
    the unfolded square or on the paper as it lies before that fold. For a
    sculpture, move named vertices or edit its steps. Drag or use the arrow
    keys. Drafts stay in this browser. Copy as TypeScript exports the model.

**It never covers the user's text.** It sits in the field's bottom-right corner
(the right end of a single line) while that is clear, and moves when text comes
near: to the top-right corner of a tall field, then just outside the field's
right edge, then tucked onto its edge. Lines of text near the right edge count,
padded to the right by a letter or so (`max(10px, 0.8em)`), and so does the
caret plus one more letter, so it moves before the next character typed lands
under it. Moving back needs a little more room than staying, so it does not hop
to and fro. Outside the field it sits only on the bare background around it,
never over a neighbouring control or text. When no spot is clear it steps away
until one is, rather than cover a word.

## In-page behaviour

- **Underlines** are drawn only where the field's text is visible: clipped to the
  field's visible box, hidden where another element covers the field, and absent
  when the field is invisible.
- **The caret opens the card.** When the caret rests in a flagged word for about
  350ms (arrow keys, Home/End, or a pause in typing), the word's card opens under
  it. Focus stays in the field, so typing carries on, and Tab does what the page
  does with it; **Alt+Shift+K** moves into the card.
  Every keystroke restarts the wait. The card closes when the caret leaves the
  word. Escape puts it away until the caret has left the word and come back.
  Nothing opens while text is selected, or while grammarfree is paused or off.
- **Hover** over a flagged word washes it in its kind's colour and thickens its
  mark. It opens nothing.
- **Click or select a flagged word** opens its card directly under the word
  (under its last line if it wraps, above its first line when there is no room below). The
  card shows the whole change in its sentence, then the actions, then the reason
  in full (a long reason starts with its first sentence and a More link):

  ```
  ┌──────────────────────────────────────────┐
  │ ~ Spelling                            ⋯  │
  │ Bring your l̶i̶b̶a̶r̶y̶ library card.          │
  │ [✓ Accept]  [libretto]          Dismiss  │
  │ Looks like a typo for "library".         │
  └──────────────────────────────────────────┘
  ```

  Pointing at an alternative shows it in the sentence before it is picked.
  Accepting closes the card and leaves no message: the change is the
  confirmation, and ⌘Z / Ctrl+Z takes it back because the fix went in through
  the editor. Dismissing leaves a small "Dismissed  Undo" pill for a few
  seconds, since the editor's undo can't bring a suggestion back. Escape closes the card. The card's menu (⋯) adds to the
  dictionary, opens the assistant, dismisses every suggestion like this one,
  hides the kind on this page, turns off the Harper rule behind it everywhere
  (Settings lists those, to turn back on), or reports the suggestion as wrong.
  A dismissal is remembered for the same sentence on the same site. Selecting a word that isn't flagged opens
  the selection toolbar (synonyms first for a single word).
- **The buddy** is a small sticky note by the field, off its text, whose face
  shows the state: content when clear, busy with its pad while checking, curious
  when there are suggestions, surprised when there are mistakes, asleep when
  paused. A small tag pinned to its top-right corner shows the count in the
  most pressing kind's colour; clicking opens the assistant. It is sized to
  the field: 22px by a single line, 28px by a short box, 34px by a roomy one,
  as on the site's demo.
- **The assistant panel** floats at the right edge of the window, over the
  page rather than pushing it aside, with three tabs: Review, Rewrite and
  Insights. The header says how many suggestions there are, and nothing else.
  Review is a plain list: each row is the kind's mark and the change in
  place, with Accept and Dismiss showing on hover or focus. Opening a row adds
  why (with an Add to dictionary link for a word it can learn), then Accept,
  the other fixes and Dismiss. Enter
  accepts and Delete dismisses the focused row. "Fix N spelling and grammar
  mistakes" sits under the list when two or more have a clear fix: the only
  one, or, for a misspelled word of five letters or more, a first candidate
  that alone is one typing slip away. A word Harper doesn't know that starts
  with a capital may be a name, so its fix must also be two neighbouring letters
  swapped: "Teh" counts, "Definately" at the start of a sentence doesn't. AI
  corrections are made with the sentence in view and aren't held to this. A rich
  editor is edited one stretch of plain text at a time, so no formatting or line
  break is retyped. One undo still takes it all back, and one redo brings it all
  back, as long as nothing else has been typed or changed on the page since.
  After that it is one press per stretch, since the browser keeps one history for
  the whole page and a press too many could take back something else. Editors with
  an undo of their own (CKEditor, Slate, Lexical) always take one per stretch. The
  footer appears only when the AI check needs something (turning on,
  connecting, a retry), and not on Rewrite, which asks for an AI itself. The score lives in Insights. A Done fold at its foot lists
  every change made on the page (fixes, rewrites, synonyms, dismissals) with
  Undo or Restore. A failed check says why and offers Try again. Rewrite has a
  style picker and one primary button that rewrites in that style, and a fold
  with this page's goals; the goals for every page are in settings, one link
  away. Insights shows the score, length, reading and speaking time, and
  readability; tone joins them once an AI is connected.
- **Hiding the buddy** (settings or popup) removes it from every field.
  Underlines, cards and the shortcuts still work.

## Keyboard

Every in-page action has a key, and the keys are shown where they apply, as
`<kbd>` hints in the tool's 11.5px graphite, never as a separate help page.

- In the field with a card open, **Alt+Shift+K** moves focus into the card, onto
  Accept. So does **Tab**, but only when the user clicked the card open: with a
  card that opened by itself, Tab and Shift+Tab are the page's, and they never
  stop on the card or the buddy on their way out of a field. In the card,
  **Enter** accepts (or dismisses a note with no fix),
  **Delete** or **Backspace** dismisses, **Tab**, **Shift+Tab** and the up and
  down arrows move to the next or previous suggestion, left and right move
  between the card's buttons, and **Escape** goes back to typing. After a
  keyboard accept or dismiss the next suggestion's card opens with focus, so a
  run of fixes is Enter, Enter, Enter. The card's foot shows the keys while it
  has focus, and the key that moves into it while it doesn't (the shortcut as
  Chrome has it, or nothing if Chrome gave it none). A minimal card shows no keys.
- Chrome commands, changeable at `chrome://extensions/shortcuts` and shown on
  the welcome page: **Alt+Shift+G** opens the assistant for the focused field;
  **Alt+Shift+K** moves into the open card, or, with none open, checks the
  focused field again and opens its first suggestion, or the assistant's Review
  tab when there is nothing to open.

## Writing styles

A style is a saved way of writing that rewrites and drafts follow: a name, a
short description, tone, formality, length (concise, balanced, detailed),
audience, goal, an example to imitate and free instructions. Built-in styles
can't be edited, only duplicated. The style in use is the page's pick in the
assistant or the selection toolbar, else the site's default, else the user's
default, else none. Settings show the exact text the style adds to the prompt,
updating as the user types, so nothing about a style is hidden.

## Settings and popup

- **Connection** is one provider select (grouped into cloud and on this
  computer), a status badge beside it, and below it only the fields that
  provider needs: key, address, model, then one Test connection button. The
  badge reads Connected, Needs a key, Needs an address, Not connecting or Not
  tested yet. A test result counts only for the provider, address and model it
  ran with.
- **Pausing** in the popup is one power button, as in uBlock Origin: on a site
  it turns grammarfree off or on there; on grammarfree's own pages, or while
  everything is paused, it turns grammarfree off or on everywhere. Timed pauses
  (an hour, until tomorrow) live in Settings, which list what is paused and
  until when, with Resume. The popup's settings cog sits beside the power
  button, and its week of stats is one line that opens Stats.
- **Files**: styles export and import as JSON, the dictionary as one word per
  line (JSON lists also import), and reports as JSON. A bad file is rejected
  whole with a sentence that says what is wrong.

## Website

- Pages are written once in `site/` and built into `.output/site`
  (`scripts/stage-site.mjs`). The head, header, footer and docs menu are
  partials in `site/_partials`, so every page has the same chrome and the
  current link is marked at build time.
- **White paper is writing.** Anything a visitor can correct, write on or read
  at length is on white paper (the dark page colour in dark mode). Everything
  the site says for itself is on a coloured sheet, and a heading sits on white
  only when it holds a mistake to fix.
- **Sheets** run the full width, overlap with a rolled edge, and have square
  corners and a hard cut edge. Each page has its own colour: home goes through
  them all, `/start` opens on mint, `/try` is sky, `/notes` lemon, `/privacy`
  mint, `/changelog` lilac, a docs page a thin sheet of its own, the 404 lemon.
  Pink is kept for the ending. Ink on each, with its measured contrast:

  | Sheet | Light | Ink `#2b2a22` | Dark | Ink `#f4f1ec` |
  | --- | --- | --- | --- | --- |
  | Lemon | `#ffe15a` | 11.1 | `#f2cf3d` | 9.5 (ink stays `#2b2a22`) |
  | Sky | `#94d4ff` | 9.0 | `#233d51` | 10.0 |
  | Lilac | `#c9b0ff` | 7.6 | `#3b3054` | 10.7 |
  | Mint | `#97e6bb` | 9.9 | `#214838` | 9.1 |
  | Pink | `#ffa6d2` | 8.0 | `#57253f` | 10.7 |
  | Footer | `#e2b931` | 7.7 | `#c9a226` | 6.0 (ink stays `#2b2a22`) |

- **The face** on the home page keeps score: each of the eleven fixes makes it
  a step happier, and it is happiest at the last. The paper fan is kept for
  the ending, which unrolls in the page after the last fix and can be closed.
- Fixing a mistake never leaves a gap: the paper closes up around the new
  words. A card never covers the words it is about.
- Nothing on the site moves until the visitor does something, apart from a docs
  clip, which plays once and has a pause button.
- **Notes** keeps a draft in the browser and, when the user picks one, in a
  file. The dot beside the status says where the words are: green when saved,
  faint while a change is waiting to be kept, amber when the file is behind or
  the browser is blocking storage but a file holds the words, red when nothing
  holds them. The text says which, and the page asks before closing while
  anything would be lost. Shortcuts are shown with the platform's keys (⌘ on a
  Mac, Ctrl elsewhere).
