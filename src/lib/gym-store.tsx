import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAccount } from "@/components/AuthGate";
import {
  DEFAULT_EXERCISES,
  EMPTY_SCHEDULE,
  emptyState,
  loadState,
  sanitizeState,
  saveState,
  type GymState,
  modeFlags,
  type ExerciseMode,
  type Schedule,
  type SetEntry,
} from "./gym";

type SyncStatus = "idle" | "syncing" | "synced" | "error";

type Ctx = {
  state: GymState;
  ready: boolean;
  /** True once the first cloud check for this account has finished. */
  bootstrapped: boolean;
  sync: SyncStatus;
  syncError: string | null;
  syncNow: () => Promise<void>;
  addSet: (input: { exerciseId: string; muscleId: string; weight: number; reps: number; ts?: number; drop?: boolean }) => void;
  removeSet: (id: string) => void;
  setSetDate: (id: string, ts: number) => void;
  addExercise: (muscleId: string, name: string, mode?: ExerciseMode) => void;
  removeExercise: (id: string) => void;
  setExerciseMode: (id: string, mode: ExerciseMode) => void;
  setSchedule: (schedule: Schedule) => void;
  confirmSplit: () => void;
};

const GymContext = createContext<Ctx | null>(null);

function normalize(raw: unknown): GymState | null {
  if (!raw || typeof raw !== "object") return null;
  const parsed = raw as Partial<GymState>;
  if (!Array.isArray(parsed.sets)) return null;
  return sanitizeState({
    sets: parsed.sets,
    exercises: parsed.exercises?.length ? parsed.exercises : DEFAULT_EXERCISES,
    schedule: { ...EMPTY_SCHEDULE, ...(parsed.schedule ?? {}) },
    splitChosen: parsed.splitChosen ?? true,
  });
}

function formatSyncError(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object") {
    const value = error as Record<string, unknown>;
    const details = [
      typeof value.message === "string" ? value.message : null,
      typeof value.code === "string" ? `Code: ${value.code}` : null,
      typeof value.details === "string" ? value.details : null,
      typeof value.hint === "string" ? `Hint: ${value.hint}` : null,
    ].filter(Boolean);
    if (details.length) return details.join(" — ");
    try {
      return JSON.stringify(error);
    } catch {
      return "Unknown sync error";
    }
  }
  return String(error);
}

/** Cloud copy wins, but keep sets/exercises logged locally while the fetch was in flight. */
function mergeStates(remote: GymState, local: GymState): GymState {
  const remoteExerciseIds = new Set(remote.exercises.map((e) => e.id));
  const remoteSetIds = new Set(remote.sets.map((s) => s.id));
  return sanitizeState({
    ...remote,
    sets: [...remote.sets, ...local.sets.filter((s) => !remoteSetIds.has(s.id))],
    exercises: [
      ...remote.exercises,
      ...local.exercises.filter((e) => !remoteExerciseIds.has(e.id)),
    ],
  });
}

export function GymProvider({ children }: { children: ReactNode }) {
  const { userId } = useAccount();
  // Local-first: paint the on-device snapshot synchronously, sync the cloud quietly.
  const [state, setState] = useState<GymState>(() => loadState(userId));
  const [ready] = useState(true);
  const [sync, setSync] = useState<SyncStatus>("syncing");
  const [syncError, setSyncError] = useState<string | null>(null);
  const pushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const dirtyRef = useRef(false);
  const pulledRef = useRef(false);
  const [bootstrapped, setBootstrapped] = useState(false);
  const updateLocalState = useCallback((update: (current: GymState) => GymState) => {
    dirtyRef.current = true;
    setState(update);
  }, []);

  // First cloud check per account: its result is the source of truth. Runs in
  // the background — the screen is already showing the local snapshot.
  useEffect(() => {
    let cancelled = false;
    pulledRef.current = false;
    dirtyRef.current = false;
    setSync("syncing");
    setSyncError(null);

    (async () => {
      try {
        const { data, error } = await supabase
          .from("gym_state")
          .select("data")
          .eq("user_id", userId)
          .maybeSingle();

        if (cancelled) return;
        pulledRef.current = true;
        setBootstrapped(true);
        const remote = error ? null : normalize(data?.data);

        if (remote) {
          const merged = dirtyRef.current ? mergeStates(remote, stateRef.current) : remote;
          dirtyRef.current = false;
          setState(merged);
          saveState(merged, userId);
          setSyncError(null);
          setSync("synced");
        } else if (!error) {
          const { error: seedError } = await supabase.from("gym_state").upsert({
            user_id: userId,
            data: stateRef.current as never,
            updated_at: new Date().toISOString(),
          });
          dirtyRef.current = Boolean(seedError);
          setSyncError(seedError?.message ?? null);
          setSync(seedError ? "error" : "synced");
        } else {
          // Keep this device's snapshot for a later upload retry.
          dirtyRef.current = true;
          setSyncError(error.message);
          setSync("error");
        }
      } catch (error) {
        if (cancelled) return;
        pulledRef.current = true;
        setBootstrapped(true);
        dirtyRef.current = true;
        setSyncError(formatSyncError(error));
        setSync("error");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [userId]);

  // Push local changes (debounced) once the first cloud check has landed, so a
  // slow network can't clobber the cloud copy with a stale snapshot.
  useEffect(() => {
    if (!pulledRef.current) {
      dirtyRef.current = true;
      return;
    }
    saveState(state, userId);
    setSync("syncing");
    if (pushTimer.current) clearTimeout(pushTimer.current);
    pushTimer.current = setTimeout(async () => {
      try {
        const { error } = await supabase
          .from("gym_state")
          .upsert({ user_id: userId, data: state as never, updated_at: new Date().toISOString() });
        setSyncError(error?.message ?? null);
        setSync(error ? "error" : "synced");
        if (!error && stateRef.current === state) dirtyRef.current = false;
      } catch (error) {
        setSyncError(formatSyncError(error));
        setSync("error");
      }
    }, 700);
    return () => {
      if (pushTimer.current) clearTimeout(pushTimer.current);
    };
  }, [state, userId]);

  // Push updates to every open device, then refetch when a backgrounded device
  // becomes active in case its realtime connection was paused.
  useEffect(() => {
    if (!bootstrapped) return;

    const applyRemote = (raw: unknown) => {
      const remote = normalize(raw);
      if (!remote) return;
      const local = stateRef.current;
      const next = dirtyRef.current ? mergeStates(remote, local) : remote;
      if (JSON.stringify(next) === JSON.stringify(local)) return;
      stateRef.current = next;
      saveState(next, userId);
      setState(next);
      if (!dirtyRef.current) {
        setSyncError(null);
        setSync("synced");
      }
    };

    const channel = supabase
      .channel(`gym-state-${userId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "gym_state", filter: `user_id=eq.${userId}` },
        (payload) => applyRemote((payload.new as { data?: unknown }).data),
      )
      .subscribe((status) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          setSyncError("Live updates unavailable; reconnect or reopen the app to refresh.");
        }
      });

    const refreshFromCloud = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const { data, error } = await supabase
          .from("gym_state")
          .select("data")
          .eq("user_id", userId)
          .maybeSingle();
        if (error) throw error;
        if (data?.data) applyRemote(data.data);
      } catch (error) {
        setSyncError(formatSyncError(error));
        setSync("error");
      }
    };

    window.addEventListener("focus", refreshFromCloud);
    document.addEventListener("visibilitychange", refreshFromCloud);
    return () => {
      window.removeEventListener("focus", refreshFromCloud);
      document.removeEventListener("visibilitychange", refreshFromCloud);
      void supabase.removeChannel(channel);
    };
  }, [bootstrapped, userId]);

  const syncNow = useCallback(async () => {
    setSync("syncing");
    setSyncError(null);
    if (pushTimer.current) clearTimeout(pushTimer.current);
    try {
      const { data, error: readError } = await supabase
        .from("gym_state")
        .select("data")
        .eq("user_id", userId)
        .maybeSingle();
      if (readError) throw readError;

      const remote = normalize(data?.data);
      const merged = remote ? mergeStates(remote, stateRef.current) : stateRef.current;
      const { error: writeError } = await supabase.from("gym_state").upsert({
        user_id: userId,
        data: merged as never,
        updated_at: new Date().toISOString(),
      });
      if (writeError) throw writeError;

      dirtyRef.current = false;
      pulledRef.current = true;
      stateRef.current = merged;
      saveState(merged, userId);
      setState(merged);
      setSyncError(null);
      setSync("synced");
    } catch (error) {
      setSyncError(formatSyncError(error));
      setSync("error");
    }
  }, [userId]);

  const value = useMemo<Ctx>(
    () => ({
      state,
      ready,
      bootstrapped,
      sync,
      syncError,
      syncNow,
      addSet: ({ exerciseId, muscleId, weight, reps, ts, drop }) => {
        const entry: SetEntry = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          exerciseId,
          muscleId,
          weight,
          reps,
          ts: ts ?? Date.now(),
          ...(drop ? { drop: true } : {}),
        };
        updateLocalState((s) => ({ ...s, sets: [...s.sets, entry] }));
      },
      removeSet: (id) => updateLocalState((s) => ({ ...s, sets: s.sets.filter((x) => x.id !== id) })),
      setSetDate: (id, ts) =>
        updateLocalState((s) => ({ ...s, sets: s.sets.map((x) => (x.id === id ? { ...x, ts } : x)) })),
      removeExercise: (id) =>
        updateLocalState((s) => ({
          ...s,
          exercises: s.exercises.filter((e) => e.id !== id),
          sets: s.sets.filter((x) => x.exerciseId !== id),
        })),
      setExerciseMode: (id, mode) =>
        updateLocalState((s) => ({
          ...s,
          exercises: s.exercises.map((e) => (e.id === id ? { ...e, ...modeFlags(mode) } : e)),
        })),
      addExercise: (muscleId, name, mode) =>
        updateLocalState((s) => ({
          ...s,
          exercises: [
            ...s.exercises,
            {
              id: `${muscleId}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Math.random()
                .toString(36)
                .slice(2, 5)}`,
              name,
              muscleId,
              custom: true,
              ...modeFlags(mode ?? "weighted"),
            },
          ],
        })),
      setSchedule: (schedule) => updateLocalState((s) => ({ ...s, schedule })),
      confirmSplit: () => updateLocalState((s) => ({ ...s, splitChosen: true })),
    }),
    [state, ready, bootstrapped, sync, syncError, syncNow, updateLocalState],
  );

  return <GymContext.Provider value={value}>{children}</GymContext.Provider>;
}

export function useGym() {
  const ctx = useContext(GymContext);
  if (!ctx) throw new Error("useGym must be used inside GymProvider");
  return ctx;
}
