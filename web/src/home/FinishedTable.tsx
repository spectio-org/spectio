import "../shell/table/table.css";
import { Table } from "@mantine/core";
import { Link } from "@tanstack/react-router";
import type { Run } from "../api";
import { Icon } from "../icons";
import { BarTip, tallies } from "../runs/BarTip";
import { Progress, RunLink, StateWord, runName } from "../runs/RunState";
import { RunCard } from "../runs/RunsPage";
import { SegBar } from "../runs/RunVisuals";
import { duration, plural, words } from "../runs/stateWord";
import { Ago } from "../shell/Ago";
import { EngineMark } from "../shell/EngineMark";
import { HomeCard } from "./HomeCard";

/** Finished recently (Proposal Home H, item 4): the last runs to end as a compact table in
 * depictio's Projects look (the admin table's frame, its header one soft pill); cards on the phone. */
export function FinishedTable({ runs, phone }: { runs: Run[]; phone: boolean }) {
  if (!runs.length) return null;
  return (
    <HomeCard
      id="home-ended"
      icon="history"
      section="runs"
      title="Finished recently"
      meta={plural(runs.length, "run", "runs")}
      actions={
        <Link to="/runs" className="sp-link sp-link-end">
          All runs <Icon name="arrowRight" />
        </Link>
      }
    >
      {phone ? (
        <ul className="sp-run-cards" aria-label="Finished recently">
          {runs.map((run) => (
            <RunCard key={run.id} run={run} />
          ))}
        </ul>
      ) : (
        <div className="sp-atable-frame sp-home-table">
          <Table verticalSpacing={6} highlightOnHover>
            <Table.Caption className="sp-sr">Finished recently</Table.Caption>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Status</Table.Th>
                <Table.Th>Run</Table.Th>
                <Table.Th>Pipeline</Table.Th>
                <Table.Th>
                  <span className="sp-sr">Engine</span>
                </Table.Th>
                <Table.Th>Tasks</Table.Th>
                <Table.Th data-align="right">Duration</Table.Th>
                <Table.Th data-align="right">Ended</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {runs.map((run) => {
                const w = run.workflow;
                const t = run.summary.tasks;
                return (
                  <Table.Tr key={run.id}>
                    <Table.Td>
                      <StateWord state={run.state} />
                    </Table.Td>
                    <Table.Th scope="row">
                      <RunLink run={run} />
                    </Table.Th>
                    <Table.Td className="sp-home-pipe">
                      {[w.name ?? w.location, w.version].filter(Boolean).join(" ")}
                    </Table.Td>
                    <Table.Td>
                      <EngineMark engine={w.engine} size={18} />
                    </Table.Td>
                    <Table.Td>
                      <span className="sp-home-tasks">
                        <Progress done={t.done} total={t.total} lower={t.lower_bound} />
                        {t.total > 0 && (
                          <BarTip title={`${words(w.engine).Units} of ${runName(run)}`} lines={tallies(run.task_counts, t.total)}>
                            <span className="sp-prog-bar">
                              <SegBar counts={run.task_counts} of={t.total} size="sm" />
                            </span>
                          </BarTip>
                        )}
                        {t.failed > 0 && <span className="sp-bad-inline">{t.failed} failed</span>}
                      </span>
                    </Table.Td>
                    <Table.Td data-align="right">{duration(run.started_at, run.ended_at)}</Table.Td>
                    <Table.Td data-align="right">
                      <Ago iso={run.ended_at} dateOnly />
                    </Table.Td>
                  </Table.Tr>
                );
              })}
            </Table.Tbody>
          </Table>
        </div>
      )}
    </HomeCard>
  );
}
