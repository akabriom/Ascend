export type SetEntry = {
  id: string;
  exerciseId: string;
  muscleId: string;
  weight: number;
  reps: number;
  ts: number; // epoch ms
  /** True when this entry is a drop continuation of the set logged before it. */
  drop?: boolean;
};

export type Exercise = {
  id: string;
  name: string;
  muscleId: string;
  custom?: boolean;
  /** Bodyweight movements log reps only, no load. */
  bodyweight?: boolean;
  /** Timed holds (plank, dead hang) log duration in seconds instead of reps. */
  timed?: boolean;
};

export type Muscle = { id: string; name: string };

export const MUSCLES: Muscle[] = [
  { id: "chest", name: "Chest" },
  { id: "back", name: "Back" },
  { id: "shoulders", name: "Shoulders" },
  { id: "biceps", name: "Biceps" },
  { id: "triceps", name: "Triceps" },
  { id: "forearms", name: "Forearms" },
  { id: "abs", name: "Abs" },
  { id: "quads", name: "Quads" },
  { id: "hamstrings", name: "Hamstrings" },
  { id: "calves", name: "Calves" },
];

const BODYWEIGHT_DEFAULTS = new Set([
  "Pushups",
  "Dips",
  "Pull Ups",
  "Bench Dips",
  "Hanging Leg Raise",
  "Plank",
  "Ab Wheel",
  "Crunches",
  "Russian Twist",
  "Nordic Curl",
]);

/** Movements measured by time under tension rather than rep count. */
const TIMED_DEFAULTS = new Set(["Plank", "Farmer Carry"]);

const ex = (muscleId: string, names: string[]): Exercise[] =>
  names.map((name) => ({
    id: `${muscleId}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
    name,
    muscleId,
    ...(BODYWEIGHT_DEFAULTS.has(name) ? { bodyweight: true } : {}),
    ...(TIMED_DEFAULTS.has(name) ? { timed: true } : {}),
  }));

export const DEFAULT_EXERCISES: Exercise[] = [
  ...ex("chest", ["Flat Bench Press", "Incline Bench Press", "Dumbbell Press", "Chest Fly", "Cable Crossover", "Pushups", "Dips"]),
  ...ex("back", ["Lat Pulldown", "Pull Ups", "Barbell Row", "Seated Cable Row", "Dumbbell Row", "Deadlift", "Straight Arm Pulldown"]),
  ...ex("shoulders", ["Overhead Press", "Dumbbell Shoulder Press", "Lateral Raise", "Rear Delt Fly", "Front Raise", "Upright Row", "Face Pull"]),
  ...ex("biceps", ["Barbell Curl", "Dumbbell Curl", "Hammer Curl", "Preacher Curl", "Incline Curl", "Cable Curl"]),
  ...ex("triceps", ["Triceps Pushdown", "Overhead Extension", "Skullcrusher", "Close Grip Bench", "Bench Dips", "Rope Kickback"]),
  ...ex("forearms", ["Wrist Curl", "Reverse Wrist Curl", "Reverse Curl", "Farmer Carry"]),
  ...ex("abs", ["Hanging Leg Raise", "Cable Crunch", "Plank", "Russian Twist", "Ab Wheel", "Crunches"]),
  ...ex("quads", ["Back Squat", "Front Squat", "Leg Press", "Leg Extension", "Bulgarian Split Squat", "Walking Lunge"]),
  ...ex("hamstrings", ["Romanian Deadlift", "Leg Curl", "Good Morning", "Nordic Curl", "Hip Thrust"]),
  ...ex("calves", ["Standing Calf Raise", "Seated Calf Raise", "Leg Press Calf Raise"]),
];

export const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export type Schedule = Record<number, string[]>; // 0-6 -> muscle ids

export const DEFAULT_SCHEDULE: Schedule = {
  0: [],
  1: ["chest", "triceps", "abs"],
  2: ["back", "biceps"],
  3: ["quads", "hamstrings", "calves"],
  4: ["shoulders", "forearms", "abs"],
  5: ["chest", "back"],
  6: [],
};

/** Brand-new accounts start with no split at all — the user picks it on first open. */
export const EMPTY_SCHEDULE: Schedule = { 0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };

export type GymState = {
  sets: SetEntry[];
  exercises: Exercise[];
  schedule: Schedule;
  splitChosen?: boolean;
};

const KEY = "gym-memory-v2";

export const emptyState = (): GymState => ({
  sets: [],
  exercises: DEFAULT_EXERCISES,
  schedule: EMPTY_SCHEDULE,
  splitChosen: false,
});

/** Drop legacy demo rows and sets pointing at exercises that no longer exist. */
export function sanitizeState(state: GymState): GymState {
  const ids = new Set(state.exercises.map((e) => e.id));
  return {
    ...state,
    sets: state.sets.filter((s) => !s.id.startsWith("demo-") && ids.has(s.exerciseId)),
  };
}

const keyFor = (userId: string) => `${KEY}:${userId}`;

/**
 * On-device snapshot, keyed per account so two codes on one phone never mix.
 * The pre-existing unscoped blob (one-account devices) migrates to the first
 * account that asks for it.
 */
export function loadState(userId: string): GymState {
  if (typeof window === "undefined") return emptyState();
  const parse = (raw: string | null): GymState | null => {
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as Partial<GymState>;
      return sanitizeState({
        sets: parsed.sets ?? [],
        exercises: parsed.exercises?.length ? parsed.exercises : DEFAULT_EXERCISES,
        schedule: { ...EMPTY_SCHEDULE, ...(parsed.schedule ?? {}) },
        splitChosen: parsed.splitChosen ?? true,
      });
    } catch {
      return null;
    }
  };
  try {
    // Legacy single-key snapshot from before accounts were scoped.
    const legacy = parse(window.localStorage.getItem(KEY));
    if (legacy) {
      window.localStorage.removeItem(KEY);
      window.localStorage.setItem(keyFor(userId), JSON.stringify(legacy));
      return legacy;
    }
    return parse(window.localStorage.getItem(keyFor(userId))) ?? emptyState();
  } catch {
    return emptyState();
  }
}

export function saveState(state: GymState, userId: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(keyFor(userId), JSON.stringify(state));
  } catch {
    // Storage may be full or blocked — cloud sync still holds the data.
  }
}

export const muscleName = (id: string) => MUSCLES.find((m) => m.id === id)?.name ?? id;

export function dayKey(ts: number) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

export function formatDay(ts: number) {
  return new Date(ts).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

export function daysAgoLabel(ts: number) {
  const days = Math.floor((Date.now() - ts) / 86400000);
  const startDiff = Math.round(
    (new Date().setHours(0, 0, 0, 0) - new Date(ts).setHours(0, 0, 0, 0)) / 86400000,
  );
  if (startDiff <= 0) return "Today";
  if (startDiff === 1) return "Yesterday";
  return `${Math.max(days, startDiff)} days ago`;
}

export function haptic(ms: number | number[] = 8) {
  if (typeof navigator !== "undefined" && "vibrate" in navigator)
    navigator.vibrate?.(ms as number);
}

/** Light tick for taps, toggles and selections. */
export const hapticTap = () => haptic(8);
/** Firmer double tick when something was committed (a set, a copy). */
export const hapticSuccess = () => haptic([12, 26, 16]);
/** Short warn buzz for destructive actions. */
export const hapticWarn = () => haptic([18, 40]);

export function lastTrained(sets: SetEntry[], muscleId: string): number | null {
  let last: number | null = null;
  for (const s of sets) if (s.muscleId === muscleId && (last === null || s.ts > last)) last = s.ts;
  return last;
}

/** Exercises for a muscle group, alphabetical, with their last-used timestamp. */
export function exercisesFor(state: GymState, muscleId: string) {
  const lastUse = new Map<string, number>();
  for (const s of state.sets) {
    const prev = lastUse.get(s.exerciseId) ?? 0;
    if (s.ts > prev) lastUse.set(s.exerciseId, s.ts);
  }
  return state.exercises
    .filter((e) => e.muscleId === muscleId)
    .map((e) => ({ exercise: e, lastTs: lastUse.get(e.id) ?? 0 }))
    .sort((a, b) =>
      b.lastTs - a.lastTs || a.exercise.name.localeCompare(b.exercise.name),
    );
}

export function exerciseHistory(sets: SetEntry[], exerciseId: string) {
  const rows = sets.filter((s) => s.exerciseId === exerciseId).sort((a, b) => b.ts - a.ts);
  const groups: { key: string; ts: number; sets: SetEntry[] }[] = [];
  for (const s of rows) {
    const k = dayKey(s.ts);
    let g = groups.find((x) => x.key === k);
    if (!g) {
      g = { key: k, ts: s.ts, sets: [] };
      groups.push(g);
    }
    g.sets.push(s);
  }
  for (const g of groups) g.sets.sort((a, b) => a.ts - b.ts);
  return groups;
}

export type PR = {
  exerciseId: string;
  name: string;
  muscleId: string;
  bodyweight: boolean;
  timed: boolean;
  bestWeight: SetEntry;
  bestReps: SetEntry;
};

export function personalRecords(state: GymState): PR[] {
  const byEx = new Map<string, SetEntry[]>();
  const exerciseById = new Map(state.exercises.map((exercise) => [exercise.id, exercise] as const));
  for (const s of state.sets) {
    const arr = byEx.get(s.exerciseId) ?? [];
    arr.push(s);
    byEx.set(s.exerciseId, arr);
  }
  const prs: PR[] = [];
  for (const [exerciseId, arr] of byEx) {
    const meta = exerciseById.get(exerciseId);
    if (!meta) continue;
    // Ties are NOT a new record: the earliest set that reached the number keeps it.
    const bestWeight = arr.reduce((a, b) =>
      b.weight > a.weight || (b.weight === a.weight && b.reps > a.reps) ? b : a,
    );
    const bestReps = arr.reduce((a, b) => (b.reps > a.reps ? b : a));
    prs.push({ exerciseId, name: meta.name, muscleId: meta.muscleId, bodyweight: !!meta.bodyweight, timed: !!meta.timed, bestWeight, bestReps });
  }
  return prs.sort((a, b) => b.bestWeight.ts - a.bestWeight.ts);
}

/** mm:ss for held sets, plain seconds under a minute. */
export const formatDuration = (secs: number) => {
  const t = Math.max(0, Math.round(secs));
  const m = Math.floor(t / 60);
  return m ? `${m}:${String(t % 60).padStart(2, "0")}` : `${t}s`;
};

/** One line of set text, aware of bodyweight and timed movements. */
export const setLabel = (
  bodyweight: boolean | undefined,
  s: SetEntry,
  timed?: boolean,
) => {
  if (timed) {
    const d = formatDuration(s.reps);
    return !bodyweight && s.weight > 0 ? `${s.weight}kg × ${d}` : d;
  }
  return bodyweight ? `${s.reps} reps` : `${s.weight}kg × ${s.reps}`;
};

export type ExerciseMode = "weighted" | "bodyweight" | "timed";

export const exerciseMode = (e: { bodyweight?: boolean; timed?: boolean }): ExerciseMode =>
  e.timed ? "timed" : e.bodyweight ? "bodyweight" : "weighted";

export const modeFlags = (mode: ExerciseMode) => ({
  bodyweight: mode !== "weighted",
  timed: mode === "timed",
});

export const MODE_LABEL: Record<ExerciseMode, string> = {
  weighted: "Weighted",
  bodyweight: "Bodyweight",
  timed: "Timed",
};

export function timeline(state: GymState) {
  const exerciseById = new Map(state.exercises.map((exercise) => [exercise.id, exercise] as const));
  const days = new Map<
    string,
    {
      key: string;
      ts: number;
      muscles: Set<string>;
      exercises: Map<string, { muscleId: string; sets: SetEntry[] }>;
    }
  >();

  for (const s of state.sets) {
    const k = dayKey(s.ts);
    let day = days.get(k);
    if (!day) {
      day = { key: k, ts: s.ts, muscles: new Set(), exercises: new Map() };
      days.set(k, day);
    }
    day.ts = Math.max(day.ts, s.ts);
    day.muscles.add(s.muscleId);

    let exercise = day.exercises.get(s.exerciseId);
    if (!exercise) {
      exercise = { muscleId: s.muscleId, sets: [] };
      day.exercises.set(s.exerciseId, exercise);
    }
    exercise.sets.push(s);
  }

  return [...days.values()]
    .map((day) => ({
      key: day.key,
      ts: day.ts,
      muscles: [...day.muscles],
      exercises: [...day.exercises].map(([id, exercise]) => {
        const meta = exerciseById.get(id);
        exercise.sets.sort((a, b) => a.ts - b.ts);
        return {
          id,
          name: meta?.name ?? id,
          muscleId: meta?.muscleId ?? exercise.muscleId,
          bodyweight: !!meta?.bodyweight,
          timed: !!meta?.timed,
          sets: exercise.sets,
        };
      }),
    }))
    .sort((a, b) => b.ts - a.ts);
}

export type TimelineDay = ReturnType<typeof timeline>[number];

export function sessionSummary(day: TimelineDay) {
  const sets = day.exercises.reduce((n, e) => n + e.sets.length, 0);
  const volume = day.exercises.reduce(
    (v, e) => v + e.sets.reduce((x, s) => x + s.weight * s.reps, 0),
    0,
  );
  const top = day.exercises
    .map((e) => ({ name: e.name, best: e.sets.reduce((best, s) => Math.max(best, s.weight), 0) }))
    .sort((a, b) => b.best - a.best)[0];
  return { sets, volume, exercises: day.exercises.length, top };
}

export function sessionByKey(state: GymState, key: string) {
  return timeline(state).find((d) => d.key === key) ?? null;
}

/** Sub-groups that are logged separately but read as one group in the timeline. */
const GROUP_ALIAS: Record<string, string> = {
  quads: "Legs",
  hamstrings: "Legs",
  calves: "Legs",
};

/** Muscle labels for timeline display: leg sub-groups collapse into "Legs". */
export function groupedMuscleNames(ids: string[]): string[] {
  const out: string[] = [];
  for (const id of ids) {
    const label = GROUP_ALIAS[id] ?? muscleName(id);
    if (!out.includes(label)) out.push(label);
  }
  return out;
}

/** Display label for one muscle id, with leg sub-groups collapsed. */
export const groupLabel = (id: string) => GROUP_ALIAS[id] ?? muscleName(id);

/** Group any muscle-tagged items under their display group, preserving order. */
export function groupByMuscle<T extends { muscleId: string }>(items: T[]) {
  const groups: { label: string; items: T[] }[] = [];
  for (const item of items) {
    const label = groupLabel(item.muscleId);
    let g = groups.find((x) => x.label === label);
    if (!g) {
      g = { label, items: [] };
      groups.push(g);
    }
    g.items.push(item);
  }
  return groups;
}


/** A logged set plus its drop continuations, so they render as one stacked unit. */
export type SetStack = { main: SetEntry; drops: SetEntry[] };

export function stackSets(sets: SetEntry[]): SetStack[] {
  const out: SetStack[] = [];
  for (const s of sets) {
    const last = out[out.length - 1];
    if (s.drop && last) last.drops.push(s);
    else out.push({ main: s, drops: [] });
  }
  return out;
}

const isToday = (ts: number) =>
  new Date(ts).setHours(0, 0, 0, 0) === new Date().setHours(0, 0, 0, 0);

/** True when this exercise's best number was set today. */
export const prHitToday = (pr: PR) =>
  isToday(pr.bodyweight || pr.timed ? pr.bestReps.ts : pr.bestWeight.ts);

/** Put the muscle groups trained today (per schedule) first, keeping the rest in order. */
export function orderGroupsForToday<T>(
  groups: { label: string; items: T[] }[],
  todayMuscleIds: string[],
) {
  const first = todayMuscleIds.map(groupLabel);
  return [...groups].sort(
    (a, b) =>
      (first.includes(a.label) ? first.indexOf(a.label) : 999) -
      (first.includes(b.label) ? first.indexOf(b.label) : 999),
  );
}

export const weekdayName = (ts: number) => DAYS[new Date(ts).getDay()]!;
