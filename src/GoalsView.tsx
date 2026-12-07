import { useEffect, useMemo, useRef, useState } from "react";
import { Flame, Target as TargetIcon, X } from "lucide-react";
import { Sheet } from "./Dialog";
import { SheetFooter } from "./ScrollMaterial";
import { history as activityHistory } from "./drafts";
import { dayKey, uniqueEvents, type Activity } from "./activity";
import {
  addDays,
  dailyValues,
  daysBetween,
  goalHistory,
  goalOn,
  metricLabel,
  metrics,
  pace,
  parseDay,
  setGoal,
  streaks,
  wordsByDay,
  type GoalEntry,
  type Metric,
  type Target,
} from "./goals";
import { saveTarget, type Project } from "./projects";

const number = (n: number) => Intl.NumberFormat().format(Math.round(n));
const longDate = (day: string) =>
  parseDay(day).toLocaleDateString(undefined, {
    month: "long",
    day: "numeric",
    year:
      parseDay(day).getFullYear() === new Date().getFullYear()
        ? undefined
        : "numeric",
  });

const shortDate = (day: string) =>
  parseDay(day).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });

// Word counts accept digits only, up to a size no book reaches.
const digits = (value: string) => value.replace(/\D/g, "").slice(0, 7);

function loadHistory(): GoalEntry[] {
  try {
    return goalHistory.parse(JSON.parse(localStorage.getItem("goals") ?? "[]"));
  } catch {
    return [];
  }
}

// Writer-level goal state: the goal history on this device and every project's activity.
export function useGoals(projects: Project[], ready: boolean) {
  const [entries, setEntries] = useState(loadHistory);
  const [persisted, setPersisted] = useState<Activity[]>([]);
  // Which project list the loaded activity belongs to; "loaded" means the current list is in.
  const [loadedFor, setLoadedFor] = useState<Project[]>();
  const [live, setLive] = useState<Activity[]>([]);
  const [today, setToday] = useState(() => dayKey(new Date()));
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const timer = setInterval(() => setToday(dayKey(new Date())), 30000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    let active = true;
    void Promise.all(projects.map((p) => activityHistory(p)))
      .then((parts) => {
        if (!active) return;
        setPersisted(parts.flat());
        setLoadedFor(projects);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [projects]);
  // Saved events reappear in the activity files; IDs keep them from counting twice.
  const rows = useMemo(
    () => uniqueEvents([...persisted, ...live]),
    [persisted, live],
  );
  const goal = goalOn(entries, today);
  const result = useMemo(
    () => streaks(entries, rows, today),
    [entries, rows, today],
  );
  const value = goal ? (dailyValues(rows, goal.metric).get(today) ?? 0) : 0;
  const previous = useRef(value);
  useEffect(() => {
    const before = previous.current;
    previous.current = value;
    if (!goal || before >= goal.words || value < goal.words) return;
    if (!live.some((e) => e.day === today)) return;
    try {
      // Once per day and goal size, so raising the goal and meeting it again still counts.
      const key = today + ":" + goal.words;
      if (localStorage.getItem("goal-celebrated") === key) return;
      localStorage.setItem("goal-celebrated", key);
    } catch {
      // Without storage the notice can repeat after a relaunch; it is still dismissible.
    }
    setNotice(
      "Daily goal met: " +
        number(goal.words) +
        " " +
        metricLabel[goal.metric] +
        "." +
        (result.current > 1 ? " " + result.current + "-day streak." : ""),
    );
  }, [value, goal, live, today, result.current]);
  function save(entry: Omit<GoalEntry, "since">) {
    const next = setGoal(entries, { ...entry, since: today });
    setEntries(next);
    localStorage.setItem("goals", JSON.stringify(next));
  }
  return {
    entries,
    loaded: ready && loadedFor === projects,
    rows,
    today,
    goal,
    value,
    streak: result,
    save,
    add: (event: Activity) => setLive((list) => [...list, event]),
    notice,
    setNotice,
  };
}
export type Goals = ReturnType<typeof useGoals>;

function Ring({ fraction }: { fraction: number }) {
  const r = 6,
    c = 2 * Math.PI * r;
  return (
    <svg className="ring" viewBox="0 0 16 16" aria-hidden>
      <circle cx="8" cy="8" r={r} stroke="var(--hover)" />
      <circle
        cx="8"
        cy="8"
        r={r}
        stroke={fraction >= 1 ? "var(--viz-3)" : "var(--viz-1)"}
        strokeDasharray={c}
        strokeDashoffset={c * (1 - Math.min(1, Math.max(0, fraction)))}
        transform="rotate(-90 8 8)"
      />
    </svg>
  );
}

// The quiet line under the manuscript: today's progress and the streak.
export function GoalReadout({
  goals,
  open,
}: {
  goals: Goals;
  open: () => void;
}) {
  const { goal, value, streak } = goals;
  if (!goal)
    return (
      <button className="goal-readout" onClick={open}>
        <TargetIcon />
        Set a daily goal
      </button>
    );
  return (
    <button
      className="goal-readout"
      onClick={open}
      aria-label={
        number(value) +
        " of " +
        number(goal.words) +
        " " +
        metricLabel[goal.metric] +
        " today, " +
        streak.current +
        "-day streak. Edit goals"
      }
    >
      <Ring fraction={value / goal.words} />
      {number(Math.max(0, value))} / {number(goal.words)}{" "}
      {metricLabel[goal.metric]} today
      {streak.current > 0 && (
        <>
          {" "}
          · <Flame /> {streak.current}
        </>
      )}
    </button>
  );
}

export function GoalNotice({ goals }: { goals: Goals }) {
  const { notice, setNotice } = goals;
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 9000);
    return () => clearTimeout(timer);
  }, [notice]);
  // iOS scrolls the page up under the software keyboard; follow the visible viewport instead.
  const [shift, setShift] = useState(0);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport || !notice) return;
    const sync = () => setShift(viewport.offsetTop);
    sync();
    viewport.addEventListener("resize", sync);
    viewport.addEventListener("scroll", sync);
    return () => {
      viewport.removeEventListener("resize", sync);
      viewport.removeEventListener("scroll", sync);
    };
  }, [notice]);
  if (!notice) return null;
  return (
    <div
      className="toast"
      role="status"
      style={{ "--viewport-top": shift + "px" } as React.CSSProperties}
    >
      <Flame />
      <span>{notice}</span>
      <button aria-label="Dismiss" onClick={() => setNotice("")}>
        <X />
      </button>
    </div>
  );
}

export function GoalsSheet({
  goals,
  project,
  projectWords,
  update,
  close,
}: {
  goals: Goals;
  project?: Project;
  projectWords?: number;
  update: (p: Project) => void;
  close: () => void;
}) {
  const current = goals.goal;
  const [words, setWords] = useState(String(current?.words ?? "")),
    [metric, setMetric] = useState<Metric>(current?.metric ?? "net"),
    [rest, setRest] = useState(String(current?.rest ?? 1));
  const target = project?.meta.target;
  const [targetWords, setTargetWords] = useState(String(target?.words ?? "")),
    [deadline, setDeadline] = useState(target?.deadline ?? ""),
    [error, setError] = useState("");
  async function submit() {
    const daily = Math.max(0, Math.round(Number(words) || 0));
    if (
      daily !== (current?.words ?? 0) ||
      (daily && (metric !== current?.metric || Number(rest) !== current?.rest))
    )
      goals.save({ words: daily, metric, rest: Number(rest) });
    if (!project) return;
    const total = Math.round(Number(targetWords) || 0);
    let next: Target | undefined;
    if (total > 0)
      next =
        target && target.words === total
          ? { ...target, deadline: deadline || undefined }
          : {
              words: total,
              deadline: deadline || undefined,
              since: goals.today,
              startWords: projectWords ?? 0,
            };
    if (JSON.stringify(next) !== JSON.stringify(target))
      update(await saveTarget(project, next));
  }
  return (
    <Sheet deliberate title="Goals" close={close}>
      <form
        className="goal-form"
        onSubmit={(e) => {
          e.preventDefault();
          void submit()
            .then(close)
            .catch((err) => setError(String(err)));
        }}
      >
        <h3>Every day</h3>
        <label>
          Daily goal in words
          <input
            inputMode="numeric"
            placeholder="Off"
            value={words}
            onChange={(e) => setWords(digits(e.target.value))}
          />
        </label>
        <label>
          Count
          <select
            value={metric}
            onChange={(e) => setMetric(e.target.value as Metric)}
          >
            {metrics.map((m) => (
              <option key={m} value={m}>
                {metricLabel[m].charAt(0).toUpperCase() +
                  metricLabel[m].slice(1)}
              </option>
            ))}
          </select>
        </label>
        <small>
          Net words are words added minus words removed, including pasted text.
          Typed words count only what you type, so deleting doesn’t take
          progress back.
        </small>
        <label>
          Rest days each week
          <select value={rest} onChange={(e) => setRest(e.target.value)}>
            {[0, 1, 2, 3].map((n) => (
              <option key={n} value={n}>
                {n === 0 ? "None" : n}
              </option>
            ))}
          </select>
        </label>
        <small>
          Your streak counts days in a row that meet the goal. Each week, Monday
          to Sunday, that many missed days are forgiven. Days follow this
          device’s clock. A change applies from today; earlier days keep the
          goal they had.
        </small>
        {project && (
          <>
            <h3>{project.meta.name}</h3>
            <label>
              Target length in words
              <input
                inputMode="numeric"
                placeholder="No target"
                value={targetWords}
                onChange={(e) => setTargetWords(digits(e.target.value))}
              />
            </label>
            <label>
              Deadline
              <input
                type="date"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
              />
            </label>
            <small>
              Pace spreads the words left over the days left, counting today and
              the deadline.
            </small>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <SheetFooter>
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button className="primary">Save goals</button>
        </SheetFooter>
      </form>
    </Sheet>
  );
}

export function paceText(target: Target, current: number, today: string) {
  const p = pace(target, current, today);
  const head =
    number(current) +
    " of " +
    number(target.words) +
    " words (" +
    Math.floor(p.fraction * 100) +
    "%)";
  if (!p.remaining) return head + " · target reached";
  if (!target.deadline) return head;
  if (p.overdue)
    return head + " · deadline " + longDate(target.deadline) + " has passed";
  return (
    head +
    " · " +
    number(p.perDay!) +
    " words a day, including today, to finish by " +
    longDate(target.deadline)
  );
}

// Goal history in Stats: daily progress against the goal line and project pace.
export function GoalsSection({
  goals,
  projects,
  counts,
  open,
}: {
  goals: Goals;
  projects: Project[];
  counts: Record<string, number>;
  open: () => void;
}) {
  const { entries, rows, today, streak, goal } = goals;
  const days = Array.from({ length: 28 }, (_, i) => addDays(today, i - 27));
  const byMetric = {
    net: dailyValues(rows, "net"),
    typed: dailyValues(rows, "typed"),
  };
  const bars = days.map((day) => {
    const g = goalOn(entries, day);
    const metric = g?.metric ?? goal?.metric ?? "net";
    const value = byMetric[metric].get(day) ?? 0;
    const state = streak.results.find((r) => r.day === day)?.state ?? "none";
    return { day, g, value, metric, state };
  });
  const met = bars.filter((b) => b.state === "met").length;
  const max = Math.max(
    1,
    ...bars.map((b) => Math.max(b.value, b.g?.words ?? 0)),
  );
  const targeted = projects.filter((p) => p.meta.target);
  const W = 560,
    H = 156,
    base = 120,
    step = W / bars.length;
  const y = (v: number) => base - (Math.max(0, v) / max) * 104;
  return (
    <section className="goals-section" aria-label="Goals">
      <div className="goals-heading">
        <h2>Goals</h2>
        <button onClick={open}>Edit goals</button>
      </div>
      {!goal && !entries.length && (
        <p className="metric-help">
          Set a daily goal to track streaks. A project target shows the pace you
          need to finish.
        </p>
      )}
      {entries.length > 0 && (
        <>
          <div className="metrics secondary">
            <div>
              <small>Today</small>
              <strong>
                {goal
                  ? number(Math.max(0, goals.value)) +
                    " / " +
                    number(goal.words)
                  : "Off"}
              </strong>
            </div>
            <div>
              <small>Current streak</small>
              <strong>
                {streak.current} {streak.current === 1 ? "day" : "days"}
              </strong>
            </div>
            <div>
              <small>Longest streak</small>
              <strong>
                {streak.longest} {streak.longest === 1 ? "day" : "days"}
              </strong>
            </div>
            <div>
              <small>Goal met, last 28 days</small>
              <strong>
                {met} {met === 1 ? "day" : "days"}
              </strong>
            </div>
          </div>
          <div className="charts">
            <article>
              <h2>Daily goal</h2>
              <svg
                viewBox={"0 0 " + W + " " + H}
                role="img"
                aria-label={
                  met +
                  " of the last 28 days met the goal. " +
                  bars
                    .filter((b) => b.value || b.g)
                    .map(
                      (b) =>
                        b.day +
                        ": " +
                        number(b.value) +
                        (b.g ? " of " + number(b.g.words) : "") +
                        " " +
                        metricLabel[b.metric],
                    )
                    .join(", ")
                }
              >
                <path d={"M0 " + base + " H" + W} stroke="var(--line)" />
                <text className="axis" x="0" y={H - 2}>
                  {shortDate(days[0])}
                </text>
                <text className="axis" x={W} y={H - 2} textAnchor="end">
                  Today
                </text>
                {bars.map((b, i) => (
                  <g key={b.day}>
                    <title>
                      {longDate(b.day)}: {number(b.value)}{" "}
                      {metricLabel[b.metric]}
                      {b.g ? " of " + number(b.g.words) : ""}
                      {b.state === "rest" ? " (rest day)" : ""}
                    </title>
                    <rect
                      x={i * step + 2}
                      y={0}
                      width={step - 4}
                      height={H}
                      fill="transparent"
                    />
                    {b.value > 0 && (
                      <rect
                        x={i * step + 2}
                        y={y(b.value)}
                        width={step - 4}
                        height={base - y(b.value)}
                        rx="3"
                        fill="var(--viz-1)"
                        opacity={b.state === "met" ? 1 : 0.4}
                      />
                    )}
                    {b.g && (
                      <path
                        d={"M" + i * step + " " + y(b.g.words) + " h" + step}
                        stroke="var(--fg)"
                        strokeWidth="2"
                        strokeDasharray="4 3"
                      />
                    )}
                    {b.state === "met" && (
                      <circle
                        cx={i * step + step / 2}
                        cy={base + 10}
                        r="3"
                        fill="var(--viz-3)"
                      />
                    )}
                  </g>
                ))}
              </svg>
              <small>
                Bars are {goal ? metricLabel[goal.metric] : "words"} per day;
                the dashed line is the goal, and a dot marks a day it was met.
              </small>
              <details>
                <summary>Show values</summary>
                <table>
                  <tbody>
                    {bars
                      .filter((b) => b.value || b.g)
                      .reverse()
                      .map((b) => (
                        <tr key={b.day}>
                          <th scope="row">{b.day}</th>
                          <td>{number(b.value)}</td>
                          <td>{b.g ? "goal " + number(b.g.words) : ""}</td>
                          <td>{b.state === "none" ? "" : b.state}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </details>
            </article>
            {targeted.map((p) => (
              <PaceChart
                key={p.root}
                project={p}
                rows={rows.filter((r) =>
                  Object.values(p.meta.files).includes(r.doc),
                )}
                current={counts[p.root]}
                today={today}
              />
            ))}
          </div>
        </>
      )}
      {!entries.length &&
        targeted.map((p) => (
          <div className="charts" key={p.root}>
            <PaceChart
              project={p}
              rows={rows.filter((r) =>
                Object.values(p.meta.files).includes(r.doc),
              )}
              current={counts[p.root]}
              today={today}
            />
          </div>
        ))}
    </section>
  );
}

function PaceChart({
  project,
  rows,
  current,
  today,
}: {
  project: Project;
  rows: Activity[];
  current?: number;
  today: string;
}) {
  const target = project.meta.target!;
  if (current === undefined)
    return (
      <article>
        <h2>{project.meta.name}</h2>
        <small>Counting words…</small>
      </article>
    );
  const end =
    target.deadline && target.deadline > today ? target.deadline : today;
  const start = target.since < today ? target.since : addDays(today, -1);
  const points = wordsByDay(rows, current, start, today);
  const span = Math.max(1, daysBetween(start, end));
  const W = 560,
    H = 166,
    max = Math.max(target.words, ...points.map(([, v]) => v)) * 1.05;
  const x = (day: string) => (daysBetween(start, day) / span) * W;
  const y = (v: number) => H - 28 - (v / max) * (H - 40);
  const ideal = target.deadline
    ? "M" +
      x(target.since < start ? start : target.since) +
      " " +
      y(target.startWords) +
      " L" +
      x(target.deadline) +
      " " +
      y(target.words)
    : "M0 " + y(target.words) + " H" + W;
  return (
    <article>
      <h2>{project.meta.name}</h2>
      <p className="pace-line">{paceText(target, current, today)}</p>
      <svg
        viewBox={"0 0 " + W + " " + H}
        role="img"
        aria-label={
          "Words in " +
          project.meta.name +
          " by day: " +
          points.map(([d, v]) => d + " " + number(v)).join(", ") +
          ". Target " +
          number(target.words) +
          (target.deadline ? " by " + target.deadline : "")
        }
      >
        <path d={"M0 " + (H - 28) + " H" + W} stroke="var(--line)" />
        <text className="axis" x="0" y={H - 2}>
          {shortDate(start)}
        </text>
        <text className="axis" x={W} y={H - 2} textAnchor="end">
          {end === today ? "Today" : shortDate(end)}
        </text>
        <path
          d={ideal}
          stroke="var(--fg)"
          strokeWidth="2"
          strokeDasharray="4 3"
          fill="none"
        />
        <polyline
          points={points.map(([d, v]) => x(d) + "," + y(v)).join(" ")}
          fill="none"
          stroke="var(--viz-1)"
          strokeWidth="2"
        />
        {points.slice(-1).map(([d, v]) => (
          <circle key={d} cx={x(d)} cy={y(v)} r="4" fill="var(--viz-1)">
            <title>
              {longDate(d)}: {number(v)} words
            </title>
          </circle>
        ))}
      </svg>
      <small>
        The line is the project’s word count; the dashed line is the pace to
        reach the target{target.deadline ? " by the deadline" : ""}.
      </small>
    </article>
  );
}
