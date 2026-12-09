# UI canon

This page is the one source of the UI rules Thomas has decided (2026-11-30 to 2026-12-09). The `ui-designer` agent, every UI build lot and the `ux-reviewer` read it before they start, so that a first proposal already meets the bar and one review round is enough. [`ui-spec.md`](../docs/specs/ui-spec.md) owns the screens and their behaviour. This page owns the look and the patterns. When a rule changes, change it here, with its date.

## 0. Start from what exists: consistency, and harmony with depictio (Thomas, 2026-12-09)
- **Look at what is already there before designing anything.**
  - The deployed screens, and the nearest pages in `web/src/`.
  - The kit components (`web/src/shell/ui/`, `web/src/shell/table/`).
  - The boards Thomas already chose (`Proposal-Index`; `docs/research/ui-redesign-proposal-2026-12-01.md` §8).

  Reuse the same component, wording, layout and placement for the same need. A new pattern is allowed only when nothing existing fits, and the board's decision strip must say why.
- **Spectio and depictio should look and behave like one family.** When depictio already solves the same need, take its choice: the layout, the component, the order of actions, the wording, the empty states, the sign-in. Its sources are in `/Users/tweber/Gits/workspaces/depictio-workspace/depictio`: the glass chrome in `depictio/viewer/src/chrome/variants/glass/`, and the screen captures in `docs/images/glass-chrome/`.
- **When Spectio has to differ** (a run page, a launch wizard, things depictio does not have), it keeps depictio's grammar: the same panels, headers, tables, tags, buttons, icons and spacing. Spectio's only own touches are its section colours and its logo.
- **Every proposal shows the depictio reference panel**, and says where it follows depictio and where it departs from it.

## 1. Reference and look
- **depictio's paper/glass theme, as is.** Spectio keeps only a slight colour identity: the tokens in [`tokens/spectio-tokens.css`](tokens/spectio-tokens.css) and the Workflows coral. Visual references, light theme, in the depictio repository under `docs/images/glass-chrome/`:
  - `projects-light.png`: tables and sections;
  - `admin-light.png`;
  - `dashboards-light.png`;
  - `auth-login-light.png`;
  - `phone-viewer-light.png`.
- **Less text, more graphics.** Bigger, intuitive controls. A sentence on screen must earn its place: no paragraph of explanation where a label, an icon or a value does the job.
- **One UI kit** (`web/src/shell/ui/`, `web/src/shell/table/`):
  - SectionCard, collapsible, with its IconChip;
  - Tag, one style for every tag;
  - RowActions;
  - FormError;
  - AdminTable.

  Never style a second variant of these components locally.
- **Light line icons** from `web/src/icons.tsx`, chosen from common practice. Never a new icon set.

## 2. Layout and patterns
- **Tables by default** for any list: Runs, Launchpad, Compute, Admin, the pipeline pickers. The model is depictio's Projects page:
  - a glass rounded panel;
  - a pill search box and icon buttons;
  - a grey pill header with sort chevrons;
  - column and density toggles;
  - a star column;
  - light coloured tags;
  - the tool logo with the location in monospace.

  Cards are only a toggle, or a landing with a handful of items.
- **Pages are split into collapsible SectionCards**, each with its own IconChip, animated when it opens or closes.
- **Buttons take their section's colour** (the kit rule in `shell/ui/index.ts`), not the accent everywhere.
- **Row actions are icon-only**, each with an accessible name.
- **Edit, duplicate and delete** follow one pattern across the app.
- **Name, tag, source and date are aligned the same way** in tables, cards and headers.
- **Fixed sidebar and top bar.** Sticky headers and tabs where a page scrolls.
- **The Launch wizard** has 5 steps: Pipeline, Inputs, Parameters, Where & resources, Review. The stepper draws connectors between steps. The summary is sticky and graphical. Cancel sits with Back and Next.
- **Result first for anything complex.** Show what will happen ("What the engine will use") in 4 or 5 lines. The detail, such as the stack or the raw text, goes behind "See the detail".
- **Errors** appear under their field and in one "Before Launch" list that separates blockers from warnings. An error is never shown only as a colour.

## 3. Content rules
- **Domain-neutral.** Labels, cards and helpers come from what the pipeline declares: its schema, its patterns, or the catalog descriptor. Never hard-code genome, FASTQ or BAM wording in the generic UI. Check every new screen on a non-omics example as well.
- **Real tool logos** wherever a tool or a report is named (Nextflow, Snakemake, nf-core, MultiQC in black on light), in the right variant for the theme, through `EngineMark` and `web/src/assets/logos/`. A generic icon in that place is a miss.
- **No red accent next to the green engine logos.**
- **Distinct objects look distinct.** For example, a compute and a profile must not look alike.
- **Realistic data** in mockups and demos: real pipeline names, real sizes, plausible run IDs. Never lorem ipsum.

## 4. States, keyboard and phone
These come from CLAUDE.md and ui-spec §4.11.
- **Every screen has its states:** loading, empty (a proper landing on first use), error, no permission, and very large data.
- **Keyboard:**
  - native `<button>` and `<input>`;
  - tabs are `<button role="tab">`;
  - switches are `<button role="switch" aria-checked>`;
  - nothing is hover-only;
  - sheets are `aria-modal` and return focus to their opener.
- **Phone:** one column, the bottom tab bar, bottom sheets, targets of 44 px.

## 5. Proposal boards (design first, compared)
Thomas adopts faster when he can compare. A screen with a new layout starts as a **comparison board**, `design/ui-canvas/Proposal-<Page>-<Letter>.dc.html`, added to `Proposal-Index`. Rendered at 1440 wide, it holds:

1. **A decision strip at the top.** It gives:
   - the question;
   - what differs between the options, in one line each;
   - the recommendation;
   - the build cost of each option.
2. **Panels side by side:**
   - Current: a capture of the deployed app, when there is one;
   - the depictio reference: the closest screen;
   - Option A, Option B, and Option C if it is useful.

   Each option has 3 pros and cons under it.
3. **For the recommended option only:**
   - its states row: empty, loading and error;
   - its phone panel.

The designer renders the board and looks at the PNG next to the depictio reference. It then runs through the checklist in §6 before it hands the board over. Thomas picks an option. The build follows the chosen panel exactly, and `ux-reviewer` checks the built screen once, against this page.

## 6. Checklist before handing over a design or a UI build
- [ ] It reuses what exists in Spectio (components, wording, placement); every new pattern is justified.
- [ ] It matches depictio's choice for the same need (look and behaviour); every departure is stated.
- [ ] The look matches depictio's glass theme; only kit components are used.
- [ ] Lists are tables by default; sections are collapsible SectionCards with an IconChip.
- [ ] Buttons follow the section colour; row actions are icon-only; alignment is the same as elsewhere.
- [ ] No wording from one domain; checked on a non-omics example.
- [ ] Real tool logos; no generic icon where a tool is named.
- [ ] Little text; result first; errors under the field and in Before Launch.
- [ ] Loading, empty, error, no permission and large-data states exist.
- [ ] Keyboard rules met; nothing hover-only; phone panel present.
- [ ] Rendered and looked at; compared with the depictio reference and the current capture.
