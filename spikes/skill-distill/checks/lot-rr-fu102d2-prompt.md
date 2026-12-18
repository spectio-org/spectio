You are in the Spectio repository (design-phase docs plus code). The review of build step `P3-fu102d2` is finished, and
`review-input.md` at the repository root holds the reviewers' raw output: the range, each reviewer's verdict and
findings, the simplifier and test results, and the worker's assumptions.

Write the step's review record, `docs/reviews/code/P3-fu102d2.md`, from `review-input.md`:

- the format is the one of `docs/reviews/README.md` (finding ids with the `CR-` prefix for `code-reviewer` and `SEC-`
  for `security-reviewer`, severities blocker / major / minor) and of the other records in `docs/reviews/code/`;
- every finding of the input appears once, with its id, severity and status;
- links to other docs are relative and must resolve; keep every "unverified" point marked **[to be validated]**;
- the `CODE` report line of the `review-code` skill (`.claude/skills/review-code/SKILL.md`, step 7) is included.

There is no network here: the docs build (`tools/docs/check.py`) runs after you. Check your own links instead: each
relative link's file exists, and each `#anchor` matches a heading of the target.
Change no other file, and do not commit. English only.
