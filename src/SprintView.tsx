import { useEffect, useRef, useState } from "react";
import { Pause, Play, Timer } from "lucide-react";
import { Sheet } from "./Dialog";
import { SheetFooter } from "./ScrollMaterial";
import { cancelNotice, haptic, notifyLater } from "./native";
import {
  average,
  finishedAt,
  pause,
  presets,
  remaining,
  resume,
  running,
  sprintState,
  start,
  summarize,
  wpm,
  type SprintRecord,
  type SprintState,
} from "./sprints";
import { loadSprints, saveSprint, type Project } from "./projects";
import type { Goals } from "./GoalsView";

const number = (n: number) =>
  Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(n);
export function clock(ms: number) {
  const s = Math.ceil(ms / 1000);
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}
function minutes(ms: number) {
  const m = Math.round(ms / 60000);
  return m < 1 ? "<1 min" : m + " min";
}
function stored(): SprintState | undefined {
  try {
    const raw = localStorage.getItem("sprint");
    return raw ? sprintState.parse(JSON.parse(raw)) : undefined;
  } catch {
    return undefined;
  }
}

// The running sprint lives in device storage so it survives a relaunch with its real clock.
export function useSprint(
  goals: Goals,
  projects: Project[],
  current?: Project,
) {
  const [state, setState] = useState(stored);
  const [now, setNow] = useState(Date.now);
  const [records, setRecords] = useState<SprintRecord[]>([]);
  const [summary, setSummary] = useState<SprintRecord>();
  const finishing = useRef("");
  function keep(next: SprintState | undefined) {
    setState(next);
    if (next) localStorage.setItem("sprint", JSON.stringify(next));
    else localStorage.removeItem("sprint");
  }
  useEffect(() => {
    let live = true;
    void Promise.all(projects.map(loadSprints))
      .then((parts) => {
        if (!live) return;
        const byId = new Map(parts.flat().map((r) => [r.id, r]));
        setRecords([...byId.values()].sort((a, b) => a.start - b.start));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [projects]);
  useEffect(() => {
    if (!state || !running(state)) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [state]);
  // Finish once the planned time has run out and every project's saved activity is loaded.
  useEffect(() => {
    if (!state || !goals.loaded) return;
    const end = finishedAt(state, Date.now());
    if (end === undefined || finishing.current === state.id) return;
    finishing.current = state.id;
    void finish(state, end);
  }, [state, now, goals.loaded]);
  async function finish(s: SprintState, end: number) {
    const record = summarize(s, goals.rows, end);
    const docs = new Set(
      goals.rows
        .filter((r) => r.time >= record.start && r.time <= end)
        .map((r) => r.doc),
    );
    const targets = projects.filter(
      (p) =>
        p.root === s.root ||
        Object.values(p.meta.files).some((id) => docs.has(id)),
    );
    for (const p of targets) await saveSprint(p, record);
    setRecords((list) => [...list.filter((r) => r.id !== record.id), record]);
    keep(undefined);
    cancelNotice(s.id);
    haptic();
    setSummary(record);
  }
  return {
    state,
    records,
    summary,
    closeSummary: () => setSummary(undefined),
    left: state ? remaining(state, now) : 0,
    running: !!state && running(state),
    start(minutesLong: number) {
      const next = start(minutesLong, Date.now(), current?.root);
      keep(next);
      setNow(Date.now());
      notifyLater(next.id, next.planned / 1000, "Time to see what you wrote.");
    },
    pause() {
      if (!state) return;
      keep(pause(state, Date.now()));
      cancelNotice(state.id);
    },
    resume() {
      if (!state) return;
      const next = resume(state, Date.now());
      keep(next);
      setNow(Date.now());
      notifyLater(
        next.id,
        remaining(next, Date.now()) / 1000,
        "Time to see what you wrote.",
      );
    },
    endNow() {
      if (!state) return;
      const stopped = pause(state, Date.now());
      finishing.current = state.id;
      void finish(stopped, stopped.segments[stopped.segments.length - 1].to!);
    },
    cancel() {
      if (state) cancelNotice(state.id);
      keep(undefined);
    },
  };
}
export type Sprint = ReturnType<typeof useSprint>;

export function SprintTimer({
  sprint,
  open,
}: {
  sprint: Sprint;
  open: () => void;
}) {
  if (!sprint.state) return null;
  return (
    <button
      className="sprint-timer"
      onClick={open}
      aria-label={
        (sprint.running ? "Sprint, " : "Sprint paused, ") +
        clock(sprint.left) +
        " left"
      }
    >
      {sprint.running ? <Timer /> : <Pause />}
      <span>{clock(sprint.left)}</span>
    </button>
  );
}

export function SprintSheet({
  sprint,
  close,
}: {
  sprint: Sprint;
  close: () => void;
}) {
  const [custom, setCustom] = useState("");
  const { state } = sprint;
  if (state)
    return (
      <Sheet title="Writing sprint" close={close}>
        <p className="sprint-clock" aria-live="off">
          {clock(sprint.left)}
        </p>
        <p className="sprint-note">
          {sprint.running
            ? "Writing in any chapter counts toward this sprint."
            : "Paused. Writing while paused doesn’t count."}
        </p>
        <SheetFooter>
          <button
            onClick={() => {
              sprint.cancel();
              close();
            }}
          >
            Discard
          </button>
          <button
            onClick={() => {
              sprint.endNow();
              close();
            }}
          >
            End now
          </button>
          <button
            className="primary"
            onClick={() => {
              if (sprint.running) sprint.pause();
              else sprint.resume();
              close();
            }}
          >
            {sprint.running ? <Pause /> : <Play />}
            {sprint.running ? "Pause" : "Resume"}
          </button>
        </SheetFooter>
      </Sheet>
    );
  const minutesValue = Math.min(180, Number(custom) || 0);
  return (
    <Sheet title="Writing sprint" close={close}>
      <p className="sprint-note">
        Pick a length. A quiet timer sits at the top of the window while you
        write.
      </p>
      <div className="sprint-presets">
        {presets.map((m) => (
          <button
            key={m}
            onClick={() => {
              sprint.start(m);
              close();
            }}
          >
            <strong>{m}</strong>
            <small>minutes</small>
          </button>
        ))}
      </div>
      <form
        className="sprint-custom"
        onSubmit={(e) => {
          e.preventDefault();
          if (!minutesValue) return;
          sprint.start(minutesValue);
          close();
        }}
      >
        <label>
          Other length in minutes
          <input
            inputMode="numeric"
            value={custom}
            onChange={(e) =>
              setCustom(e.target.value.replace(/\D/g, "").slice(0, 3))
            }
          />
        </label>
        <button className="primary" disabled={!minutesValue}>
          Start
        </button>
      </form>
    </Sheet>
  );
}

export function SprintSummary({
  sprint,
  again,
}: {
  sprint: Sprint;
  again: (minutes: number) => void;
}) {
  const r = sprint.summary;
  if (!r) return null;
  const avg = average(sprint.records, r.id);
  const diff = avg ? r.net - avg.net : 0;
  const length = Math.max(1, Math.round(r.planned / 60000));
  return (
    <Sheet title="Sprint complete" close={sprint.closeSummary}>
      <div className="metrics secondary sprint-metrics">
        <div>
          <small>Net words</small>
          <strong>{(r.net > 0 ? "+" : "") + number(r.net)}</strong>
        </div>
        <div>
          <small>Characters typed</small>
          <strong>{number(r.typed)}</strong>
        </div>
        <div>
          <small>Active writing</small>
          <strong>{minutes(r.active)}</strong>
        </div>
        <div>
          <small>Words per minute</small>
          <strong>{r.active >= 60000 ? number(wpm(r)) : "–"}</strong>
        </div>
      </div>
      <p className="sprint-compare">
        {avg
          ? (diff === 0
              ? "Right on your average"
              : number(Math.abs(diff)) +
                (Math.round(Math.abs(diff)) === 1 ? " word" : " words") +
                (diff > 0 ? " above" : " below") +
                " your average") +
            " of " +
            number(avg.net) +
            " net words across " +
            avg.count +
            (avg.count === 1 ? " earlier sprint." : " earlier sprints.")
          : "Your first sprint. The next one will compare against it."}
      </p>
      <small className="sprint-note">
        {minutes(r.worked)} of a {minutes(r.planned)} sprint. Active writing
        counts the time between edits, up to a minute per pause.
        {r.active < 60000 && " Words per minute needs at least a minute of it."}
      </small>
      <SheetFooter>
        <button onClick={sprint.closeSummary}>Done</button>
        <button
          className="primary"
          onClick={() => {
            sprint.closeSummary();
            again(length);
          }}
        >
          Another {length}-minute sprint
        </button>
      </SheetFooter>
    </Sheet>
  );
}

export function SprintsSection({ records }: { records: SprintRecord[] }) {
  if (!records.length) return null;
  const recent = records.slice(-20);
  const avg = average(records)!;
  const W = 560,
    H = 156,
    base = 120,
    step = W / Math.max(recent.length, 8);
  const max = Math.max(1, avg.net, ...recent.map((r) => r.net));
  const y = (v: number) => base - (Math.max(0, v) / max) * 104;
  const when = (r: SprintRecord) =>
    new Date(r.start).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  return (
    <section className="sprints-section">
      <h2>Sprints</h2>
      <div className="charts">
        <article>
          <h2>Net words per sprint</h2>
          <svg
            viewBox={"0 0 " + W + " " + H}
            role="img"
            aria-label={
              "Average " +
              number(avg.net) +
              " net words over " +
              avg.count +
              " sprints. " +
              recent.map((r) => when(r) + ": " + number(r.net)).join(", ")
            }
          >
            <path d={"M0 " + base + " H" + W} stroke="var(--line)" />
            {recent.map((r, i) => (
              <g key={r.id}>
                <title>
                  {when(r)}: {number(r.net)} net words in {minutes(r.worked)}
                </title>
                <rect
                  x={i * step + 2}
                  y={0}
                  width={step - 4}
                  height={H}
                  fill="transparent"
                />
                {r.net <= 0 && (
                  <rect
                    x={i * step + 2}
                    y={base - 3}
                    width={step - 4}
                    height="3"
                    rx="1.5"
                    fill="var(--viz-idle)"
                  />
                )}
                {r.net > 0 && (
                  <rect
                    x={i * step + 2}
                    y={y(r.net)}
                    width={step - 4}
                    height={base - y(r.net)}
                    rx="3"
                    fill="var(--viz-2)"
                  />
                )}
              </g>
            ))}
            <path
              d={"M0 " + y(avg.net) + " H" + W}
              stroke="var(--fg)"
              strokeWidth="2"
              strokeDasharray="4 3"
            />
            <text className="axis" x="0" y={H - 2}>
              {recent.length > 1 ? "Earlier" : ""}
            </text>
            <text className="axis" x={W} y={H - 2} textAnchor="end">
              Latest
            </text>
          </svg>
          <small>
            Each bar is one sprint, oldest first; a gray mark is a sprint with
            no net words. The dashed line is your average of {number(avg.net)}{" "}
            net words.
          </small>
        </article>
        <article>
          <h2>Recent sprints</h2>
          <div className="activity-list">
            {[...records]
              .reverse()
              .slice(0, 8)
              .map((r) => (
                <div className="sprint-row" key={r.id}>
                  <span>{when(r)}</span>
                  <span>
                    {(r.net > 0 ? "+" : "") + number(r.net)} words ·{" "}
                    {minutes(r.worked)}
                    {r.active >= 60000 && " · " + number(wpm(r)) + " WPM"}
                  </span>
                </div>
              ))}
          </div>
        </article>
      </div>
    </section>
  );
}
