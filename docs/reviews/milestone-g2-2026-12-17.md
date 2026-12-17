# Milestone review: G2 interop evaluation (2026-12-17)

Scope: `docs/research/interop-2026-12-15.md`, `docs/research/spike-ood-batch-connect-2026-12-15.md`, `docs/progress/T14-interop.md`. Docs only; the spikes are throwaway, so no code review.

## Verdict

doc-reviewer verdict: **changes**, score 9/14 on the rubric of `documentation-system.md` §4.2 (one independent Sonnet pass, read-only). After the fixes below, the two majors and four minors are closed; the figure pair is embedded (finding 1). No blocker was raised. The docs gate (`tools/docs/check.py`) passed with 0 failures before and after.

The reviewer did not open the two OOD screenshots (media score provisional), did not run the mkdocs build, and did not run any command from the notes. No EMBL IPs, namespaces, quotas or IdP appear in the three files; the text is English.

## Findings and what was done

| # | Severity | Where | Finding | Outcome |
|---|---|---|---|---|
| 1 | major | `docs/progress/T14-interop.md:1-5` | No sketch pair and no "Figures and media" section; a figure is due at a milestone (§3.5). | Fixed: figure `t14-interop-verdicts` drawn and embedded (see the page). |
| 2 | major | `docs/progress/T14-interop.md` "Next" | Stale after the §11 fact-check: listed the OOD spike as unlanded and five items as open that §11 answered. | Fixed: "Next" now follows interop §9 and §11; only job egress and the SLURM cgroup point stay open. |
| 3 | minor | `docs/progress/T14-interop.md:37` | "no base-path setting in `web/`" still marked to be validated; §11 confirms it at `836b8232`. | Fixed: mark dropped, §11 cited. |
| 4 | minor | `spike-ood-batch-connect…:85`, `interop…:216` | Said the schedulers §6 edit was not applied; it is (schedulers §6.2, auth §3.2). | Fixed in both. The PAT half is applied too (auth §3.2). |
| 5 | minor | `docs/map.md` | No row for the OOD spike or for the interop note. | Fixed: two rows added. |
| 6 | minor | `interop…:7-9, 158` | Method omitted the 2026-12-17 pass; §8 said the lots were "proposed". | Fixed. |
| 7 | minor | `interop…:23` | Galaxy licence (MIT since 2026-02-25) vs the pinned `27.0.dev0`: plausible and sourced in the landscape note. | No action; re-check at the next pass. |

## Open

Nothing for Thomas. No successor lot.
