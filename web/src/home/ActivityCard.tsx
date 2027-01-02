import { Link } from "@tanstack/react-router";
import { BarTip } from "../runs/BarTip";
import { plural } from "../runs/stateWord";
import { HomeCard } from "./HomeCard";
import { type Activity, type ActivityDay, ACTIVITY_DAYS, dayTotal } from "./homeData";

const SEGMENTS = [
  { key: "succeeded", word: "succeeded" },
  { key: "failed", word: "failed" },
  { key: "cancelled", word: "cancelled" },
  { key: "active", word: "active" },
] as const;

const dayName = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

/** Activity (Proposal Home H, item 3): the runs of the last 14 days, one bar per day stacked by
 * state, drawn in HTML; the figures beside say the totals. A day's bar says its counts on hover and
 * on focus, and opens the Runs list on that day. */
export function ActivityCard({ data }: { data: Activity }) {
  const peak = Math.max(1, ...data.days.map(dayTotal));
  const totals = SEGMENTS.map((s) => ({ ...s, n: data.days.reduce((n, d) => n + d[s.key], 0) }));
  const today = data.days[data.days.length - 1]?.day;
  return (
    <HomeCard id="home-activity" icon="chart" title="Activity" meta={`last ${ACTIVITY_DAYS} days`}>
      <div className="sp-home-activity">
        <dl className="sp-home-figs">
          <div>
            <dt>Runs</dt>
            <dd>{data.runs}</dd>
          </div>
          <div>
            <dt>Tasks done</dt>
            <dd>{data.tasks.toLocaleString("en-US")}</dd>
          </div>
          <div>
            <dt>Succeeded</dt>
            <dd>{data.successRate === null ? "—" : `${data.successRate} %`}</dd>
          </div>
        </dl>
        <ul className="sp-home-chart" aria-label={`Runs per day, last ${ACTIVITY_DAYS} days`}>
          {data.days.map((d) => (
            <li key={d.day}>
              <Day d={d} peak={peak} today={d.day === today} />
            </li>
          ))}
        </ul>
        <div className="sp-home-daynums" aria-hidden="true">
          {data.days.map((d) => (
            <span key={d.day} data-first={d.day.endsWith("-01") || undefined}>
              {Number(d.day.slice(8))}
            </span>
          ))}
        </div>
        <ul className="sp-seglegend" aria-label="Runs by state, last 14 days">
          {totals
            .filter((t) => t.n > 0)
            .map((t) => (
              <li key={t.key}>
                <i data-seg={t.key} aria-hidden="true" />
                <b>{t.n}</b> {t.word}
              </li>
            ))}
        </ul>
      </div>
    </HomeCard>
  );
}

/** One day: a link to its runs, named with its counts; a day with none is a gap that says so. */
function Day({ d, peak, today }: { d: ActivityDay; peak: number; today: boolean }) {
  const lines = SEGMENTS.map((s) => ({ ...s, n: d[s.key] })).filter((l) => l.n > 0);
  const name = dayName(d.day);
  if (!lines.length) return <span className="sp-sr">{name}: no run</span>;
  return (
    <BarTip title={`${name}: ${plural(dayTotal(d), "run", "runs")}`} lines={lines}>
      <Link
        to="/runs"
        search={{ started: d.day }}
        className="sp-home-day"
        data-today={today || undefined}
        aria-label={`${name}: ${lines.map((l) => `${l.n} ${l.word}`).join(", ")}. Show these runs`}
      >
        {lines.map((l) => (
          <i key={l.key} data-seg={l.key} style={{ height: `${(l.n / peak) * 100}%` }} />
        ))}
      </Link>
    </BarTip>
  );
}
