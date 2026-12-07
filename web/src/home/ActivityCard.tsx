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
 * state, drawn in HTML; the figures beside say the totals, and a table for screen readers says
 * each day. The bars are decoration. */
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
            <dd>{data.partial ? `${data.runs}+` : data.runs}</dd>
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
        <div className="sp-home-chart" aria-hidden="true">
          {data.days.map((d) => (
            <span key={d.day} className="sp-home-day" data-today={d.day === today || undefined}>
              {SEGMENTS.map(({ key }) =>
                d[key] > 0 ? <i key={key} data-seg={key} style={{ height: `${(d[key] / peak) * 100}%` }} /> : null,
              )}
            </span>
          ))}
        </div>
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
        <DayTable days={data.days} />
        {data.partial && <p className="sp-muted sp-home-note">Counted from the latest runs only: older ones of the period are left out.</p>}
      </div>
    </HomeCard>
  );
}

/** The chart's values, day by day, for a screen reader. */
function DayTable({ days }: { days: ActivityDay[] }) {
  return (
    <table className="sp-sr">
      <caption>Runs per day, last {ACTIVITY_DAYS} days</caption>
      <thead>
        <tr>
          <th scope="col">Day</th>
          {SEGMENTS.map((s) => (
            <th key={s.key} scope="col">
              {s.word}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {days.map((d) => (
          <tr key={d.day}>
            <th scope="row">{dayName(d.day)}</th>
            {SEGMENTS.map((s) => (
              <td key={s.key}>{d[s.key]}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
