import { ProseSection } from "./ProseView";
import { SheetFooter } from "./ScrollMaterial";
import { useEffect, useMemo, useState } from "react";
import { Activity as Pulse, ArrowUpRight, X } from "lucide-react";
import { Sheet } from "./Dialog";
import { history } from "./drafts";
import { dayKey, notWritten, totals, weekKey, type Activity } from "./activity";
import { manuscriptWords, type Project } from "./projects";
import { GoalsSection, type Goals } from "./GoalsView";
import { SprintsSection } from "./SprintView";
import type { SprintRecord } from "./sprints";
type Row = Activity & { root: string };
const number = (n: number) =>
  Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(n);
function group(
  rows: Row[],
  key: (r: Row) => string,
  value: (r: Row) => number,
) {
  const m = new Map<string, number>();
  for (const r of rows) {
    const k = key(r);
    m.set(k, (m.get(k) || 0) + value(r));
  }
  return [...m].sort(([a], [b]) => a.localeCompare(b));
}
function duration(ms: number) {
  if (ms > 0 && ms < 1000) return "<1 sec";
  const s = Math.round(ms / 1000);
  return s < 60
    ? s + " sec"
    : s < 3600
      ? number(s / 60) + " min"
      : number(s / 3600) + " hr";
}
export function Stats({
  projects,
  goals,
  openGoals,
  sprints,
}: {
  projects: Project[];
  goals: Goals;
  openGoals: () => void;
  sprints: SprintRecord[];
}) {
  const [bookWords, setBookWords] = useState<Record<string, number>>({});
  useEffect(() => {
    let live = true;
    void Promise.all(
      projects
        .filter((p) => p.meta.target)
        .map(
          async (p) =>
            [
              p.root,
              Object.values(await manuscriptWords(p)).reduce(
                (a, b) => a + b,
                0,
              ),
            ] as const,
        ),
    ).then((pairs) => {
      if (live) setBookWords(Object.fromEntries(pairs));
    });
    return () => {
      live = false;
    };
  }, [projects]);
  const [all, setAll] = useState<Row[]>([]),
    [root, setRoot] = useState(""),
    [doc, setDoc] = useState(""),
    [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [day, setDay] = useState(""),
    [error, setError] = useState("");
  const [details, setDetails] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [dismissed, setDismissed] = useState(() =>
    Number(localStorage.getItem("milestone") || 0),
  );
  useEffect(() => {
    let live = true;
    void Promise.all(
      projects.map(async (p) =>
        (await history(p)).map((a) => ({ ...a, root: p.root })),
      ),
    )
      .then((parts) => {
        if (live) setAll(parts.flat());
      })
      .catch((e) => setError(String(e)));
    return () => {
      live = false;
    };
  }, [projects]);
  const rows = useMemo(
    () => [
      ...new Map(
        all
          .filter(
            (r) =>
              (!root || root === r.root) &&
              (!doc || doc === r.root + "\n" + r.doc) &&
              (!from || r.day >= from) &&
              (!to || r.day <= to) &&
              (!day || r.day === day),
          )
          .map((e) => [e.id, e]),
      ).values(),
    ],
    [all, root, doc, from, to, day],
  );
  const n = totals(rows),
    total = totals([...new Map(all.map((e) => [e.id, e])).values()]),
    sessions = new Set(
      rows.filter((r) => !notWritten(r.kind)).map((r) => r.session),
    ).size;
  const daily = group(
      rows,
      (r) => r.day,
      (r) => r.typed,
    ),
    weekly = group(
      rows,
      (r) => r.week,
      (r) => r.words,
    ),
    distribution = group(
      rows,
      (r) => r.root,
      (r) => r.active,
    ).filter(([, v]) => v > 0);
  const today = dayKey(new Date()),
    week = weekKey(new Date());
  const milestone =
    [100, 1000, 10000, 100000, 1000000].filter((k) => total.typed >= k).pop() ||
    0;
  const max = Math.max(1, ...daily.map(([, v]) => v)),
    maxWeekly = Math.max(1, ...weekly.map(([, v]) => v));
  const colors = ["#338ced", "#e76624", "#b793ec", "#48b99e", "#d7b65b"];
  let angle = 0;
  const stops = distribution.map(([, v], i) => {
    const start = angle;
    angle += (v / n.active) * 360;
    return colors[i % colors.length] + " " + start + "deg " + angle + "deg";
  });
  const days = Array.from({ length: 84 }, (_, i) => {
    const d = new Date((to || day || today) + "T12:00:00");
    d.setDate(d.getDate() - 83 + i);
    return dayKey(d);
  });
  const points = daily.map(([, v], i) => [
    10 + (i / Math.max(1, daily.length - 1)) * 480,
    96 - (v / max) * 80,
  ]);
  const sessionRows = new Map<
    string,
    { time: number; active: number; typed: number; doc: string; root: string }
  >();
  for (const r of rows) {
    if (notWritten(r.kind)) continue;
    const summary = sessionRows.get(r.session) || {
      time: r.time,
      active: 0,
      typed: 0,
      doc: r.doc,
      root: r.root,
    };
    summary.time = Math.min(r.time, summary.time);
    summary.active += r.active;
    summary.typed += r.typed;
    sessionRows.set(r.session, summary);
  }
  const metrics = [
    ["Characters typed", number(n.typed)],
    ["Active writing", duration(n.active)],
    ["Words per minute", number(n.wpm)],
    ["Characters per minute", number(n.cpm)],
    ["Words produced", number(n.words)],
    ["Net words", (n.net > 0 ? "+" : "") + number(n.net)],
    [
      "Paragraphs today",
      number(totals(rows.filter((r) => r.day === today)).paragraphs),
    ],
    [
      "Words this week",
      number(totals(rows.filter((r) => r.week === week)).words),
    ],
    ["Revision churn", number(n.churn * 100) + "%"],
    ["Earlier characters revised", number(n.revised)],
    ["Characters removed", number(n.removed)],
    [
      "Replacement edits",
      number(rows.filter((r) => r.kind === "replace").length),
    ],
    ["Sessions", number(sessions)],
    ["Average active session", duration(sessions ? n.active / sessions : 0)],
    ["Paragraphs produced", number(n.paragraphs)],
    ["Lifetime characters", number(total.typed)],
  ];
  return (
    <div className="view stats">
      <h1>Writing statistics</h1>
      <GoalsSection
        goals={goals}
        projects={projects}
        counts={bookWords}
        open={openGoals}
      />
      <SprintsSection records={sprints} />
      <div className="filter-summary">
        <button onClick={() => setFilterOpen(true)}>Filter statistics</button>
        <small>
          {[
            projects.find((p) => p.root === root)?.meta.name || "All projects",
            from,
            to,
          ]
            .filter(Boolean)
            .join(" · ")}
        </small>
        {day && (
          <button onClick={() => setDay("")}>
            {day}
            <X />
          </button>
        )}
      </div>
      {filterOpen && (
        <Sheet title="Statistics filters" close={() => setFilterOpen(false)}>
          <div className="filter-dialog">
            <select
              aria-label="Statistics project"
              value={root}
              onChange={(e) => {
                setRoot(e.target.value);
                setDoc("");
              }}
            >
              <option value="">All projects</option>
              {projects.map((p) => (
                <option key={p.root} value={p.root}>
                  {p.meta.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Statistics chapter"
              value={doc}
              onChange={(e) => setDoc(e.target.value)}
            >
              <option value="">All chapters</option>
              {projects
                .filter((p) => !root || p.root === root)
                .flatMap((p) =>
                  p.items
                    .filter((i) => !i.folder)
                    .map((i) => (
                      <option key={p.root + i.id} value={p.root + "\n" + i.id}>
                        {p.meta.name} / {i.path}
                      </option>
                    )),
                )}
            </select>
            <label>
              From
              <input
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
            </label>
            <label>
              Through
              <input
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
              />
            </label>
            {day && (
              <button onClick={() => setDay("")}>
                {day}
                <X />
              </button>
            )}
          </div>
          <SheetFooter>
            <button className="primary" onClick={() => setFilterOpen(false)}>
              Done
            </button>
          </SheetFooter>
        </Sheet>
      )}
      {error && <p role="alert">{error}</p>}
      {milestone > dismissed && (
        <div className="milestone">
          <Pulse /> {number(milestone)} characters typed.{" "}
          <button
            aria-label="Dismiss milestone"
            onClick={() => {
              localStorage.setItem("milestone", String(milestone));
              setDismissed(milestone);
            }}
          >
            <X />
          </button>
        </div>
      )}
      <div className="metrics">
        {metrics.slice(0, 4).map(([label, value]) => (
          <div key={label}>
            <small>{label}</small>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      {!rows.length && (
        <p>Your writing activity will appear here as you draft and revise.</p>
      )}
      <div className="charts">
        <article>
          <h2>Characters by day</h2>
          <svg
            viewBox="0 0 500 110"
            role="img"
            aria-label={
              daily.map(([k, v]) => k + ": " + v + " characters").join(", ") ||
              "No characters yet"
            }
          >
            <path d="M10 96 H490" stroke="var(--line)" />
            <polyline
              points={points.map((p) => p.join(",")).join(" ")}
              fill="none"
              stroke={colors[0]}
              strokeWidth="3"
            />
            {points.map(([x, y], i) => (
              <circle key={i} cx={x} cy={y} r="4" fill={colors[0]} />
            ))}
          </svg>
          {daily.slice(-14).map(([k, v]) => (
            <button key={k} onClick={() => setDay(k)}>
              {k} · {number(v)}
              <ArrowUpRight />
            </button>
          ))}
        </article>
        <article>
          <h2>Words by week</h2>
          {!weekly.length && (
            <small>Weeks appear after your first writing session.</small>
          )}
          {weekly.map(([k, v]) => (
            <button
              className="bar-row"
              key={k}
              onClick={() => {
                setFrom(k);
                const end = new Date(k + "T12:00:00");
                end.setDate(end.getDate() + 6);
                setTo(dayKey(end));
                setDay("");
              }}
            >
              <small>{k}</small>
              <i style={{ width: (v / maxWeekly) * 45 + "%" }} />
              <b>{number(v)}</b>
            </button>
          ))}
        </article>
        <article>
          <h2>Writing days</h2>
          <div className="calendar">
            {days.map((k) => {
              const v = daily.find((x) => x[0] === k)?.[1] || 0;
              return (
                <button
                  key={k}
                  title={k + " · " + v + " characters"}
                  aria-label={k + " · " + v + " characters"}
                  style={{
                    background: v
                      ? "color-mix(in srgb, #338ced " +
                        (28 + (v / max) * 72) +
                        "%, var(--surface))"
                      : "var(--hover)",
                  }}
                  onClick={() => setDay(k)}
                />
              );
            })}
          </div>
          <small>
            {days[0]} — {days[83]}
          </small>
        </article>
        <article>
          <h2>Active time by project</h2>
          {!distribution.length && (
            <small>No active intervals in this period.</small>
          )}
          <div
            className="donut"
            style={{
              background: stops.length
                ? "conic-gradient(" + stops.join(",") + ")"
                : "var(--hover)",
            }}
            role="img"
            aria-label={"Total active time " + duration(n.active)}
          />
          {distribution.map(([k, v], i) => (
            <button
              key={k}
              onClick={() => {
                setRoot(k);
                setDoc("");
              }}
            >
              <i style={{ background: colors[i % colors.length] }} />
              {projects.find((p) => p.root === k)?.meta.name} · {duration(v)}
            </button>
          ))}
        </article>
      </div>
      <h2>Writing totals</h2>
      <div className="metrics secondary">
        {metrics.slice(4).map(([k, v]) => (
          <div key={k}>
            <small>{k}</small>
            <strong>{v}</strong>
          </div>
        ))}
      </div>
      <h2>Chapter activity</h2>
      <div className="activity-list">
        {group(
          rows,
          (r) => r.root + "\n" + r.doc,
          (r) => r.typed,
        )
          .sort((a, b) => b[1] - a[1])
          .map(([key, v]) => {
            const [base, id] = key.split("\n");
            const p = projects.find((p) => p.root === base),
              i = p?.items.find((i) => i.id === id);
            return (
              <button
                key={key}
                onClick={() => {
                  setRoot(base);
                  setDoc(key);
                }}
              >
                <span>
                  {p?.meta.name} / {i?.path || "Deleted chapter"}
                </span>
                <strong>{number(v)} typed</strong>
              </button>
            );
          })}
      </div>
      {sessionRows.size > 0 && (
        <>
          <h2>Recent writing sessions</h2>
          <div className="activity-list">
            {[...sessionRows.entries()]
              .sort((a, b) => b[1].time - a[1].time)
              .slice(0, 12)
              .map(([id, s]) => (
                <button
                  key={id}
                  onClick={() => {
                    setRoot(s.root);
                    setDoc(s.root + "\n" + s.doc);
                    setDay(dayKey(new Date(s.time)));
                  }}
                >
                  <span>
                    {new Date(s.time).toLocaleString(undefined, {
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    })}
                  </span>
                  <span>
                    {number(s.typed)} characters · {duration(s.active)}
                  </span>
                </button>
              ))}
          </div>
        </>
      )}
      <ProseSection projects={projects} />
      <button className="metric-help" onClick={() => setDetails(true)}>
        How statistics are counted
      </button>
      {details && (
        <Sheet
          title="How statistics are counted"
          close={() => setDetails(false)}
        >
          {" "}
          <p className="definitions">
            Active time adds intervals of up to 60 seconds between edits in the
            same chapter session. Rates use directly typed characters and words
            per active minute. Churn is the share of removed characters that
            existed when the chapter session opened. Replacements count as
            removals and additions. Words use Unicode word boundaries. A new
            nonempty text block counts as a paragraph. Dates use local time at
            the edit; weeks begin Monday.
          </p>
          <p>
            Gross words include typed and pasted words. Undo, redo, imports and
            external changes affect net words. Imports and external changes add
            no typing time. A single edit has no measurable interval.
          </p>
        </Sheet>
      )}
    </div>
  );
}
