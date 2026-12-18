---
name: review-record
description: Step-by-step method to write one Spectio code-review record (docs/reviews/code/<step>.md) from the reviewers' raw output - finding ids, severities, statuses, the CODE report line, assumptions and resolving links - in a fixed plan of 2 or 3 calls. Use when asked to "write the review record of <step>".
# Student skill for Refract (T16): copied into the student's workspace by refract-dispatch, kept off Claude's own list.
disable-model-invocation: true
---

# Write a code-review record from the reviewers' output

## Goal

`review-input.md` holds the reviewers' raw output for one build step `<step>` (e.g. `P3-fu116`). Write
`docs/reviews/code/<step>.md`. One file is added; nothing else changes; do not commit.

## Plan: at most 4 tool calls

Each call is one Bash command that prints or does many things at once. Never read files one by one.
Call 1 prints `review-input.md` itself: do not `Read` it separately. Use only what call 1 prints: the input, the README,
review-code steps 6-7, one recent record and the headings of the docs the input names. Do not research the step's
background (inbox entries, the journal, Progress pages, other records): the record says what the input says.

**Call 1, read everything at once** (replace `<step>`):

```bash
cat review-input.md; echo "== README"; cat docs/reviews/README.md; echo "== review-code steps 6-7"; \
sed -n '/^6\. \*\*Record/,/^8\./p' .claude/skills/review-code/SKILL.md; echo "== a recent record"; \
f=$(grep -l "^CODE  step=" docs/reviews/code/P3-*.md | tail -1); echo "$f"; cat "$f"; \
echo "== headings of the docs the input names"; for p in docs/specs/*.md docs/reviews/code/*.md; do \
  n=$(basename "$p" .md); grep -qE "(^|[^a-z0-9-])$n([^a-z0-9-]|$)" review-input.md && { echo "-- $p"; grep -n "^##" "$p" | head -60; }; done
```

**Call 2, write and check, chained.** Write the record with one heredoc, then run the link check below in the same
command. **Call 3** only to fix what the check printed (`MISSING`, `BAD ANCHOR`, `NOT LINKED`: every spec the
input names is linked, as `[<spec> §<n>](../../specs/<spec>.md#<anchor>)`).

```bash
cat > docs/reviews/code/<step>.md <<'EOF'
...
EOF
python3 - docs/reviews/code/<step>.md <<'PY'
import re, sys, pathlib
f = pathlib.Path(sys.argv[1]); t = f.read_text()
slug = lambda h: re.sub(r"[-\s]+", "-", re.sub(r"[^\w\s-]", "", h).strip().lower())
for link in re.findall(r"\]\(([^)\s]+)\)", t):
    if re.match(r"[a-z]+:", link): continue
    path, _, a = link.partition("#"); p = (f.parent / path) if path else f
    if not p.exists(): print("MISSING", link); continue
    if a and a not in [slug(l.lstrip("#")) for l in p.read_text().splitlines() if l.startswith("#")]: print("BAD ANCHOR", link)
inp = pathlib.Path("review-input.md").read_text()
for sp in pathlib.Path("docs/specs").glob("*.md"):
    if re.search(rf"(^|[^a-z0-9-]){sp.stem}([^a-z0-9-]|$)", inp) and f"specs/{sp.name}" not in t: print("NOT LINKED", sp.name)
print("ids:", sorted(set(re.findall(r"\b(?:CR|SEC)-[A-Z0-9]+-\d+", t)))); print("CODE:", [l for l in t.splitlines() if l.startswith("CODE")])
PY
```

## The record

Follow the recent record printed by call 1. Its parts, in this order:

1. **Title:** `# Code review · <step>, <short title of the step> (<FU id if the input gives one>)`.
2. **One paragraph:** `review-code` on `<branch>`, base `<BASE>`, commit `<HEAD>`, the date if given; who reviewed, and
   that `security-reviewer` did not run (and why) when the input says so; the owning spec section as a link; a link to
   the related record when the input names one (records sit side by side: `[P3 Task 12](P3-t12.md)`); a link to the
   format: `[README.md](../README.md)`.
3. **The CODE line**, in a ```` ```text ```` block, exactly in the grammar of review-code step 7:
   `CODE  step=<step>  review=<verdict> b/M/m=<b>/<M>/<m>  security=<verdict> b/M/m=<b>/<M>/<m>  rounds=<n>  simplify=<result> -<n>/+<n>  tests=<pass|fail>`.
   Verdicts in lower case (`approve`, `changes`, `block`); a reviewer that did not run is `security=skipped` with no
   counts; a simplifier that did not run is `simplify=skipped -0/+0`. Tests that only partly ran are `tests=fail`, and
   one sentence under the block says what did not run and why.
4. **`## Findings`:** one table, `| ID | Severity | Finding | Status |`, one row per finding of the input, in input order.
   - Ids: `CR-` for `code-reviewer`, `SEC-` for `security-reviewer`, then the step in capitals without its dash, then a
     two-digit number per reviewer: step `P3-fu116` gives `CR-P3FU116-01`, `CR-P3FU116-02`, … and `SEC-P3FU116-01`.
     Never invent a finding the input does not have, never merge two.
   - Severity: `blocker`, `major` or `minor`, as the input says.
   - Finding: the reviewer's point in one sentence, with the file or symbol in backticks.
   - Status: `open`, or `fixed: <how>` when the input says the worker fixed it, or `open, <what the input says>`
     (e.g. "left for the next docs pass").
5. **`## Assumptions`:** the worker's assumptions and what was not done, one bullet each.
6. **`## Rounds`** (optional): one bullet per round with the verdicts and counts.

## Rules

- Anything the input calls unverified, "could not verify", "may" without proof: keep it and mark it **[to be validated]**.
- Links are relative to `docs/reviews/code/`: specs are `../../specs/<file>.md`, the inbox is `../inbox.md`. Link a
  section with an anchor only if call 1 printed that heading; the anchor is the heading in lower case, punctuation
  dropped, spaces as `-` (`## 3. Data model` gives `#3-data-model`). Inbox items can stay plain text (`inbox #12`).
- English only. Copy commit ids and paths exactly.

## Done

The chained check printed no `MISSING`, `BAD ANCHOR` or `NOT LINKED`, the ids match the input's findings, and the CODE line is there.
Stop; the docs build runs after you.
