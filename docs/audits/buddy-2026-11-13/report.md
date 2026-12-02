# Buddy audit, 2026-11-13

Base: `origin/feat/fold-notation-20261106-0124` at `8e92d2b` (PR #27, stacked on PR #25). PR #28 (`32dc5a7`) was read and test-merged, not rendered. Review only: nothing was changed outside this folder.

Baseline: `mise run check` is green (both type checks, 40 test files and 499 tests, extension build, site build). `content.js` is 224.25 kB, `background.js` 281.88 kB, `site/buddy.js` 91.79 kB (35.03 kB gzip).

## Executive summary

1. **The crane never finishes in the product.** `done` lasts 2.6 s (`src/content/actions.ts:41`) and the crane needs 3.38 s to fold, so a rewrite gives 5.2 s of faceless, half-folded paper at 16 to 32 px and no crane.
2. **Every fold starts and ends on broken frames.** The face stays where the flat note was, shows through the folding flap and lands on the pad; the pad fades as a lilac ghost; the note pops in shape and outline when it comes back.
3. **Folded paper is drawn with stacked and see-through lines and hard banded shadows.** The crane's head and tail fuse into bars, 50% "ridge" lines read as a wireframe, and at product sizes a sculpture is a pale shard.
4. **The everyday moods are below the bar too.** The magnifier is a static sticker fused with the mouth, the Ideas doodles are off-palette clip art that leave the box and sit under the count badge, and a stray glint hangs on the eyelid in the error face.
5. **The engine and its tests point at the lab, not the product.** Two fold systems, three hand-mirrored renderers and 14 lab-only models ship in the content script and the service worker; caches that round their inputs make motion tick; the continuity tests scrub lab models and say nothing about the product's transitions, and no render tooling is checked in.

## How this was checked

- **Renders.** The built lab was served locally and driven with Playwright and the headless shell (Chromium 1246). Still mode gives a deterministic frame per scrubber value; live playback was captured under a paused fake clock, so every filmstrip time is exact and repeatable.
- **Pixel sweep.** Scrubber 0 to 1000 in steps of 4 for plane, crane, helmet, hat, boat and fan, with a per-step pixel diff (`data/sweep-*.csv`).
- **Engine measurements.** `BuddyMotion` stepped at 60 fps in Node for timelines, attribute steps and extents (`data/*.txt`, scripts in `tools/`).
- **The real extension.** The store build was loaded unpacked in new-headless Chromium and exercised on `/try` (`screenshots/01`).
- **Two independent reviewers** (visual and motion; architecture, performance and tests). I re-checked every claim of theirs that this report leans on, except where a finding says "reviewer, not re-checked".

Severity: **P0** broken or embarrassing in the product, **P1** clearly below a polished bar, **P2** polish or cleanup.

## 1. Visual quality and craft

### V1 (P0) The face is left behind when a fold starts and ends

- **Evidence:** `screenshots/03-face-left-behind-crane-fold.png` (0.05 to 0.19 s), `04-face-left-behind-crane-unfold.png` (8.41 to 8.53 s), `05-cheer-fan-first-400ms.png` (0.03 to 0.13 s). The face keeps its place on the page at falling opacity while the flap folds over it, shows through the flap, and at 0.14 s floats on the pad where there is no paper. On the fan the old worried face is smeared across the pleats, which also breaks the rule that sculptures are faceless.
- **Cause:** `character.ts:980` holds `whole` while `paper.amount <= 0.02`. `amount` is the mean over all steps, so on a five-step crane it stays true through the whole face fade, and the face is printed with the identity matrix (`:1032`). The fade itself only starts with the fold (`:388`). `tests/fold-continuity.test.ts:411` asserts this behaviour ("printed once, across the whole sheet").
- **Fix:** give the face a 100 to 120 ms beat of its own before `clock[0]` leaves 0 (eyes close, face gone), and bring it back only after the last fold has opened. Never print with the identity matrix once any panel has moved. Replace the test with "face opacity is 0 whenever any panel is off the flat square".

### V2 (P1) The pad dissolves as a ghost square

- **Evidence:** same strips: a lilac translucent square sits under the fold at 0.03 to 0.19 s and returns before the paper lands at 8.41 s.
- **Cause:** the opacity lerp at `character.ts:390`.
- **Fix:** keep the pad opaque and let the sheet lift off it, or slide the pad out under the note. No cross-fade.

### V3 (P1) The note pops when a sculpture hands back to it

- **Evidence:** `06-outline-pop-after-unfold.png`. For about 7 frames the unfolded sheet is a sharp, outline-less, rigid square, then it snaps to the soft outlined note and shifts (cheer 1.700 to 1.717 s, done 8.667 to 8.683 s; the reverse at the start).
- **Cause:** the `HOLD` rest before the pose swap (`origami.ts:437`, `:536-538`), rigid poses skipping flex (`character.ts:944-946`) and `stroke:none` (`:1015`) against the note's 0.26 halo.
- **Fix:** no rest when a swap is pending; blend outline and flex by `amount`.

### V4 (P1) Stacked, fused and see-through lines on the crane

- **Evidence:** `07-crane-head-zoom.png`, `08-crane-tail-zoom.png`. The head has three parallel strokes and a tapered dark wedge, the tail tip is doubled, and 50% lines cross the neck panels like an X-ray. The head does not read as a head.
- **Cause:** every panel strokes its own seams (`character.ts:1017-1023`) and stacked layers sit a hair apart; ridges are drawn at 0.5 opacity (`character.ts:885`, `layers.ts:299`).
- **Fix:** build one screen-space edge list per frame, merge edges that are parallel and within about 0.12 units, stroke the silhouette once (heavier) and each interior crease once (lighter). Cap ridge opacity near 0.15 and drop ridges on panels narrower than about 1 unit.
- **On the "crane tail paint order" issue:** neither I nor the reviewer could reproduce a wrong order at fold = 1 in Still mode. What is visible there is the doubled tip and striped panels above.

### V5 (P1) Cast shadows are hard-edged bands

- **Evidence:** `09-crane-wing-shadow-bands.png` (three stripes under the wing), `10-droop-corner-shadow.png` (two grey polygons poking out below the folded corner).
- **Cause:** `shadesOf` returns a flat `wide` and `tight` polygon per caster (`layers.ts:192-238`), drawn unblurred (`Buddy.tsx:185-188`).
- **Fix:** one shadow per caster with a gradient along its throw, or blurred inside the panel's clip.

### V6 (P1) Stepped shadow opacity: the "hold bumps" and the plane at 130 to 240

- **Evidence:** `data/steps-per-pose.txt`: the ground shadow's opacity changes in exactly 26 ticks per fold (0.00 to 0.26 in steps of 0.01); on the plane at scrubber 131, 148, 163, 177, 190, 202, 213, 224, 234, 244, 253. `data/sweep-plane.csv`: the whole-frame change jumps 2 to 5 times at 132, 152, 176, 192, 208, 224, 240 and 256 while the count of changed pixels stays flat. Between 128 and 196 the plane's flaps are behind the sheet, so those ticks are the only thing moving (`20-plane-scrub-126-240.png`).
- **Cause:** `n()` rounds to two decimals (`character.ts:574`) and is used for the ground opacity (`:1041`) and the cast shadows (`:1001-1002`), which therefore have 11 and 16 levels. Panel tone has 24 steps each way (`shade`, `:654-660`): 400 tone steps over one plane sweep.
- **Fix:** write opacities with four decimals and tone as a continuous mix. Add a test: no opacity changes by more than 0.004 per 1/1000 of scrub.

### V7 (P1) A stray glint sits on the eyelid

- **Evidence:** `11-error-glint-on-lid.png`: a grey translucent dot straddles the lid line, half on the paper. It is permanent in the error face and appears on one eye during the checking "ponder".
- **Cause:** `glint()` ignores the lid's slant and leaves the opacity near 0.37 (`face.ts:106-115`).
- **Fix:** clip the glint to the eye's path, or fade it out by its distance below the slanted lid line.

### V8 (P1) Sculptures are unreadable at product sizes

- **Evidence:** `15-sizes-16-to-48px-at-3x.png`, `24-sculptures-at-1x.png`, `01-product-corner-and-popup.png`. A crease is 0.1 units, which is 0.07 to 0.13 px at 16 to 32 px; shadows are off below 56 px (`Buddy.tsx:61`); the crane fills about 60 to 65% of the box.
- **Fix:** a size-aware detail level. Under about 40 px draw the silhouette and two or three major creases with a one-pixel minimum, and scale the model to fill the box. See M1 for whether a crane belongs at this size at all.

### V9 (P1) Two outline languages

- **Evidence:** the note has a 0.26-unit translucent halo that darkens where sheets overlap (`still.ts:25`, `:32`) plus a CSS drop shadow measured in pixels (`components.css:86`); sculptures have a 0.1-unit opaque hairline and a blurred ground shadow. At the fan's pivot 13 lines fuse into a blob (`21-fan-pivot.png`); the plane's keel is a thick dark bar (`17-all-models-folded.png`).
- **Fix:** one outline spec for both, and a drop shadow in the buddy's own units (a 1 px shadow is 1.5 units at 16 px and 0.05 at 520 px).

### P2

- **V10 Overflow.** The fan spans x −2.1 to 23.9 (`data/verify.txt`); doodles reach about y −3.5 and x 25.5 (`face.ts:158-191`); the koi reaches y 23.5; the crane touches 0 and 24 mid-fold. All rely on `overflow: visible`. Fit every view into a safe box and test extents.
- **V11 Dark mode.** The magnifier's handle past the note is ink on a dark page and nearly vanishes (`18-dark-mode-and-papers.png`). Keep it on the paper or give it a paper-coloured keyline.
- **V12 Lab-only models.** Rabbit, fox, koi, penguin, tulip and fortune teller are wireframe tangles; lotus and butterfly do not read as their subjects (`17`). The boat's hull opens with a 3.1 times jump at scrubber 504 (`19`). Cut to the ones that pass, and do not ship the rest (see A3).
- **V13 Asleep.** The crease passes through the mouth and right eye as it folds, and the z's overlap the paper (`22`; the in-fold frames are the reviewer's, not re-checked).

## 2. Motion and personality

### M1 (P0) The crane never completes in the product

- **Evidence:** `data/product-done-window.txt`, `02-done-keyframes.png`. `DONE_FOR` is 2600 ms (`src/content/actions.ts:41`); the crane rests at 3.38 s. At 2.6 s it is 74% through step 4 of 5 (a crown with a stub of a head, wings shut), then it reverses. The face is back at 5.23 s. `CRANE_FOR = 5.2` (`character.ts:20`) is only reachable where the mood is held (options, lab), and even there the finished crane shows for 1.84 s of 8.7 s. The hop and sparkles (`clips.ts:241-249`) fire at 0.4 to 1.4 s, around a flat triangle. `src/content/mood.ts:18` still calls it "a paper plane".
- **Fix:** choreograph done as a fold of 1.2 s or less with overlapping steps, a hold of at least 1.5 s, and an exit of 0.6 s or less that is not the fold played backwards. Fire the sparkles from the last settle. Give `actions.ts` and the engine one shared duration. Decide what the celebration is at 16 to 32 px (owner decision, see the end).

### M2 (P0) The state signal is late

- **Evidence:** `data/timelines.txt`. A mistake that arrives while the crane stands waits 3.4 s for a face, and its `startle` clip (1.05 s) is spent while the paper is still faceless. `done` outranks every other state (`mood.ts:29`).
- **Fix:** when the goal changes to a faced pose, collapse to the note in 0.4 s or less and play the enter clip after the face is back. Test a latency budget of 0.5 s.

### M3 (P1) The cheer hides its own joy

- **Evidence:** `05`. The fan forms in about 0.13 s as a 2D morph, not a pleat. The face is absent from 0.02 to 1.60 s, so the joy track (`clips.ts:295`, 0.2 to 1.15 s) is never seen. The sequence reads worried, fan, neutral.
- **Fix:** show the joy face first, then open the fan from a closed stick; or keep the face and fan the pad behind it with the existing `fan` channel, which is cheaper and on-model.

### M4 (P1) Folds have no anticipation and long dead holds

- **Evidence:** `03`: the first crane fold is about 90% done by 0.2 s, then frames 0.29 to 0.41 s are identical and nothing moves until 0.62 s (0.5 s pace plus `HOLD = 0.12`, `origami.ts:437`). Every step repeats this, so the fold reads as stop and go.
- **Fix:** ease in with a small lift, overlap the next step into the tail of the last (today `OVERLAP` only applies inside a step, `sculpt.ts:217`), and drop `HOLD` or fill it with secondary motion.

### M5 (P1) Idle paper ticks instead of breathing

- **Evidence:** `data/verify.txt`: at rest the note's outline changes 4.8 times a second, is held on 92% of frames, and moves 0.07 to 0.10 units per step. That is sub-pixel at corner sizes, about a third of a pixel at 88 to 112 px, and 1.5 to 2 px in the lab.
- **Cause:** flex is rounded to 0.035 (`character.ts:729`) and render keys to 1.5 degrees (`origami.ts:215-217`). The breathing amplitudes are 0.05 to 0.07 (`character.ts:410-415`), under two rounding steps.
- **Fix:** remove the rounding. The reviewer measured `describe` at 0.152 ms with or without it.

### M6 (P1) Checking is cluttered and its magnifier is a sticker

- **Evidence:** `13-checking-routine-11s.png`, `12-checking-magnifier.png`. The magnifier never moves while the eyes scan. A pencil appears at 6.5 s while it still holds the magnifier, then thought bubbles at 8.25 s: four props in one mood. The mouth is tangent to the rim and fuses with it; the handle's cap starts inside the lens (`face.ts:140-148`). In the product's first frame the magnifier floats beside a half-folded note (`01`, second panel), because props are not tied to the pose.
- **Fix:** one prop per beat. The magnifier follows the gaze along the line and is put down to jot. Props appear only once their pose has landed.

### M7 (P1) The Ideas doodles do not move

- **Evidence:** only the group's opacity animates (`character.ts:929`); parts `idea0` to `idea7` exist in `Buddy.tsx:202-213` and are never written. See PR #28 below.

### P2

- **M8 Calm.** Calm still plays the whole crane at 0.85 speed (9.2 s) while it suppresses the fan (`character.ts:229`, `:473`).
- **M9 Lab and product disagree.** The lab plays 0.85 s per fold by scrubbing (`src/lab/playback.ts:4`); the product plays 0.5 s through `FoldPlayer`, with rests and landing wobble the scrub path never runs. What is tuned in the lab is not what ships.

## 3. Architecture and code quality

- **A1 (P1) Two fold systems, everything twice.** Stacking (`origami.ts:362-408` and `sculpt.ts:361-430`), crease strength (`origami.ts:603-632` and `sculpt.ts:543-600`), view, easing and projection. Nine branches on `sculpt` or `faceless` in `origami.ts` and `character.ts`. The product uses the crease system for three one-crease folds only (grip, half, droop). Fix: one model type with an optional face panel.
- **A2 (P1) A string-keyed frame with three hand-mirrored consumers.** `describe` returns `Record<string, string>` (`character.ts:642`). `Buddy.tsx` mirrors it in JSX, `still.ts` in string templates, and `icon.ts:42-59` parses the transforms back by regex and ignores the `skewX` that `describe` emits (`character.ts:920`). `runner.ts:73` silently drops a mistyped key. Fix: a typed scene and three small renderers.
- **A3 (P1) The lab rides in the product.** `models.ts` imports all 20 models; `origami.ts:425` builds every one at import to size `SLOTS`; every buddy mounts 32 slots. `content.js` and `background.js` both contain the lab-only models (confirmed by label). `icon.ts` pulls the whole engine into the service worker for a flat icon. Fix: a product registry built lazily, lab models imported only from `src/lab`, slots per pose, icon shapes generated by `pnpm icons`.
- **A4 (P2) Duplicates and dead code.** `SHEET` (`origami.ts:28`, `sculpt.ts:21`); `LIGHT`, `EYE`, `LAYER` (`origami.ts:175`, `:634-640` against `mat.ts`); `FOLD_POP` and `POP`; `SQUARE` and `SQUARE_PATH`; four area helpers; `MOODS` three times; magnifier and doodle styles in `Buddy.tsx:198-209` and `still.ts`; the buddy CSS in `components.css:85-100` and `site/site.css:245-257`. Dead: `specs` (never above 0, still has DOM, a spring and branches in `icon.ts` and `still.ts`), the `b-*` classes, `--gf-sticky-blush` "cheeks", the dogear "Ideas" note in `src/lab/params.ts:51`, pose names hard-coded at `character.ts:394`.
- **A5 (P2) Module state.** `SLOTS` and `POSES` are mutable globals. Parts are collected once at mount (`runner.ts:58-62`), so a size that crosses 56 px leaves the shadow nodes unwired. Site buddies always render at `size={24}` (`src/site/buddy.tsx:23`), so they never get depth, whatever their CSS size.

**Adding a pose today** takes nine steps across about seven files: write the model (`models.ts` or `sculptures*.ts`); register it in `MODELS` (every buddy's DOM grows); add `POSE_LABEL` and `POSE_NOTE` in `src/lab/params.ts`; edit `poseFor` and its hold constant in `character.ts`; add its name at `character.ts:394` if it floats; update the hand lists in three test files; check `still.ts` under reduced motion; run `pnpm site:buddies` and `pnpm build:site` and commit the bundles; verify by eye. A prop touches `face.ts`, `clips.ts`, `character.ts`, `Buddy.tsx`, `still.ts`, `icon.ts` and both CSS files.

## 4. Performance

| Scenario | Render cache hits | `describe` p50 / p95 | Keys changed per frame | Garbage per frame |
|---|---|---|---|---|
| Clear, idle | 100% | 0.14 / 0.19 ms | 5.9 of 101 | 0.11 MB |
| Checking | 100% | 0.16 / 0.22 ms | 7.8 of 120 | 0.13 MB |
| Crane folding | 44% | 2.4 to 2.6 / 3.1 to 9.2 ms | 107 of 497 | 0.66 MB |
| Crane held | 100% | 0.85 / 1.1 ms | not measured | 0.64 MB |

The table is the reviewer's (Node 24, 60 fps, instrumented copy of the engine). Raster figures below are software raster in the headless shell; GPU cost was not measured.

- **F1 (P1) The first crane frame stalls.** 44 to 47 ms in my runs (`data/verify.txt`), 54 to 72 ms in the reviewer's, against about 2.5 ms after. `memoryOf` builds 5 × 97 whole-model samples inside the first render (`sculpt.ts:544`, `:559-579`). Fix: build it off the critical path with far fewer samples.
- **F2 (P1) Work nobody sees.** Shadows and ridges are computed at every size though their elements only exist at 56 px and up (`ridgesOf` 0.46 ms, `shadesOf` 0.22 ms per frame). At idle, 3.9 of 5.9 attribute writes per frame go to z's and thought dots at opacity 0 (`character.ts:1058-1071`). The loop never sleeps for a lively buddy, even scrolled out of view (`runner.ts:89`, `:120`). Fix: a detail level into `describe`, skip parts at opacity 0, stop the loop when no job is visible.
- **F3 (P1) The caches cost more than they save.** `render` deep-clones on every hit (`origami.ts:233`, `:674`); the hit rate is 44% during a fold; the bend cache evicts 149 times in 30 s of idle. They are also the cause of M5. Fix: delete `bendCache` and `quantizeFlex`; memoise per player on exact state.
- **F4 (P1) Bundle.** The buddy is about 78 kB of `content.js` (35%), estimated from the site bundle (91,798 bytes with the buddy, 13,483 with Preact alone). Lab-only models are 8.9 kB of it. Importing the engine costs 32 ms cold, 16 ms with product models only (reviewer).
- **F5 (P2) Filters and nodes.** The CSS drop shadow adds 64% raster at 32 px and doubles it at 88 px; each buddy is 341 nodes (504 at 56 px and up).

## 5. Accessibility and UX

- **X1 (P1) The count badge covers the corner the props use.** `01`: in a real text field the badge sits over the top-right third of the buddy, where the z's, doodles, thought dots and sparkles are drawn. The badge position is verified; the doodle collision is inferred from coordinates (the Ideas mood needs an AI connection I did not have).
- **X2 (P1) The doodles are outside the design system.** Eight fixed hues in `face.ts:158-191`, no tokens, no dark-mode variant; they clash on tangerine and coral paper (reviewer, not re-checked). The "bulb" is a flat disc in the paper's own colour, the heart a blob, the "!" touches the heart (`14-ideas-doodles.png`).
- **X3 (P1) Small sizes.** Below 24 px the magnifier is a grey smudge over the mouth and the asleep face is about 3 px wide (`15`).
- **X4 (good, untested).** Reduced motion and Still snap to faced still poses, done becomes the happy flat note, and the SVG is `aria-hidden` under a labelled button (`Corner.tsx:90`). No test covers this.
- **X5 (P2).** Calm still plays the crane (M8); the dark-mode magnifier (V11).

## 6. Tests and tooling

- **T1 (P1) The continuity suite guards lab models, not the product.** It scrubs crane, helmet and plane with `reduced: true` (`tests/fold-continuity.test.ts:302-305`, `:367`). It never runs the real `FoldPlayer`, grip, half, droop, fan, an unfold, an interruption or flex.
- **T2 (P1) A test enshrines V1** (`:411`).
- **T3 (P1) Nothing rasterises and no sweep is checked in.** The scripts used here are in `tools/`; they are scratch quality, and the Node scripts and `ext.mjs` carry absolute paths to the audit worktree.
- **T4 (P1) No contract test** between `describe` and `Buddy.tsx`; `idea0` to `idea7` are unwritten today and nothing notices.
- **T5 (P1) No timing contract.** A test that the crane completes inside `DONE_FOR` would have caught M1.
- **T6 (P2) Weak tests.** `tests/origami.test.ts:210-222` asserts only `body.length > 0` and `last.z > -100`; `:120-123` asserts constants.

## PR #28 (Ideas swirl, `32dc5a7`)

One commit on `feat/foundation-0017`, 56 additions.

- **Conflicts with #27:** `src/lab/BuddyLab.tsx` (its "Paper beats" row targets the single-page lab that #27 replaced with the Workspace shell, so it needs a new home in `Workspace.tsx`), `src/ui/Buddy.tsx` (an import line), and the generated `site/buddy.js`, `site/buddy-lab.js`, `site/index.html`, `site/404.html` (regenerate). `character.ts`, `clips.ts`, `face.ts` and `still.ts` merge cleanly.
- **What it fixes:** a real bulb silhouette and solid "?" and bolt (part of X2), and the doodles move (M7).
- **What it leaves or adds:** all eight doodles orbit in phase at one speed, so the cloud turns like a carousel, with no staggered arrival. It writes eight transforms every frame in every mood, including when the doodles are at opacity 0 (adds to F2). It does not touch overflow, the badge collision or the palette. It adds a lab-only `performance` prop to the product component.
- **Recommendation:** do not merge it as it stands. Fold its shapes and motion into work package 4 below, gated on `ideas > 0`.

## Roadmap

In the order I would do them. Each is one PR.

| # | Package | Covers | Files | Visual impact | Risk |
|---|---|---|---|---|---|
| 1 | **Measuring tools and product contracts** | T1 to T6 | `scripts/buddy-sweep.mjs` (from `tools/`), a new `tests/buddy-product.test.ts`, a DOM contract test | None | Low |
| 2 | **Honest hand-offs** | V1, V2, V3, V6, V7 | `character.ts`, `origami.ts`, `face.ts`, `tests/fold-continuity.test.ts`, regenerated site buddies | High: every fold in the product loses its broken frames | Low to medium |
| 3 | **Celebration and latency** | M1, M2, M3, M4, M8, V10 | `character.ts`, `origami.ts`, `sculpt.ts`, `clips.ts`, `sculptures.ts`, `sculptures-more.ts`, `src/content/actions.ts`, `src/content/mood.ts` | Highest: a rewrite finally shows a finished celebration, and state changes land in under half a second | Medium; needs an owner decision first |
| 4 | **Props and faces** | M6, M7, V11, X1, X2, X3, PR #28 | `face.ts`, `clips.ts`, `character.ts`, `Buddy.tsx`, `still.ts`, `icon.ts`, `Corner.tsx` and its CSS, tokens | High: checking and Ideas are the moods people see all day | Low to medium |
| 5 | **Paper rendering** | V4, V5, V8, V9 | `character.ts`, `layers.ts`, `Buddy.tsx`, `still.ts`, `components.css`, `site/site.css` | High at 56 px and up, moderate in the corner | Medium to high: this code has had ten or more fix commits already, so it goes after package 1 |
| 6 | **Engine diet** | A3, A4, A5, F1 to F5, M5, V12 | `origami.ts`, `models.ts`, a lab registry under `src/lab`, `character.ts`, `runner.ts`, `sculpt.ts`, `icon.ts`, `Buddy.tsx` | Smoother idle at large sizes; about 9 kB and half the import cost off every page | Medium |

Package 1 writes the failing expectations first (marked as expected failures), so each later PR flips its own tests. Unifying the two fold systems and the typed scene (A1, A2) are deliberately left out: each is bigger than one PR and safer once 1 to 6 are in.

## Decisions for the owner

1. **What is the celebration at 16 to 32 px?** A crane cannot read there. Options: a much simpler fold (the plane reads better small), or the happy face with sparkles in the corner and the crane only at 56 px and up.
2. **Which lab-only models stay?** Six are wireframe tangles today. Keeping them out of the product bundle is in package 6 either way.
3. **The doodle palette.** Derive it from the paper tokens, or keep a fixed set and add dark-mode and per-paper variants.

## Not verified

- GPU raster cost; all raster figures are software.
- The Ideas doodles under the badge in the real extension.
- The crane-tail paint-order issue as stated (see V4).
- PR #28 was read and test-merged, not rendered.
- The PR preview URL was not used; the same commit was built and served locally.
- Reviewer-only items are marked where they appear.

## Files

- `report.md`: this report.
- `screenshots/`: 24 images, numbered as cited.
- `data/`: sweep CSVs and spike log, per-pose step counts, timelines, the product done window, verification output.
- `tools/`: the Playwright scripts (`lib`, `sweep`, `stills`, `sizes`, `zoom`, `live`, `ext`), `montage.py`, and the four Node analysis scripts.

## Decisions (Hayden, 2026-11-13)

Answers to "Decisions for the owner" above.

1. **Celebration at 16 to 32 px:** use a simpler fold.
2. **Lab-only models:** cut rabbit, fox, koi, penguin, tulip and fortune teller. Keep lotus and butterfly for now.
3. **Doodle palette:** derive it from the paper tokens.
