import { createFileRoute, Link } from "@tanstack/react-router";
import { CalendarDays, CheckCircle2, ChevronRight, Copy, Download, LogOut, RefreshCw } from "lucide-react";
import { useState } from "react";
import { Screen } from "@/components/Screen";
import { useAccount } from "@/components/AuthGate";
import { useGym } from "@/lib/gym-store";
import { DAYS, groupedMuscleNames, haptic } from "@/lib/gym";
import { formatCode } from "@/lib/account";

export const Route = createFileRoute("/settings/")({
  head: () => ({
    meta: [
      { title: "Settings — Ascend" },
      {
        name: "description",
        content: "Manage your weekly split, account code, and cloud sync for Ascend.",
      },
      { property: "og:title", content: "Settings — Ascend" },
      { property: "og:description", content: "Weekly split, account code, and sync status." },
    ],
  }),
  component: SettingsScreen,
});

function SettingsScreen() {
  const { code, signOut } = useAccount();
  const { state, sync, syncError, syncNow } = useGym();
  const [copied, setCopied] = useState(false);
  const today = new Date().getDay();
  const todayMuscles = state.schedule[today] ?? [];

  return (
    <Screen title="Settings" subtitle="Account, sync and your split">
      {/* Account Section */}
      <section 
        className="rise fluid glass rounded-[26px] p-5"
        style={{ animationDelay: "0ms" }}
      >
        <h2 className="text-[10px] uppercase tracking-[0.28em] text-muted-foreground">Account code</h2>
        <div className="tabnum mt-3 text-[22px] font-semibold tracking-[0.14em]">
          {code ? formatCode(code) : "Hidden on this device"}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Enter this code on another device to sync the same training history.
        </p>
        {code && (
          <button
            type="button"
            onClick={async () => {
              haptic();
              await navigator.clipboard?.writeText(code);
              setCopied(true);
            }}
            className="press glass-soft mt-4 flex w-full items-center justify-center gap-2 rounded-full py-3 text-sm font-medium active:scale-[0.98]"
          >
            <Copy className="size-4" strokeWidth={1.75} />
            {copied ? "Copied" : "Copy code"}
          </button>
        )}
      </section>

      {/* Cloud Sync Section */}
      <section 
        className="rise fluid glass mt-3 rounded-[26px] p-5"
        style={{ animationDelay: "60ms" }}
      >
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-[15px] font-medium">Cloud sync</div>
            <p className="text-xs text-muted-foreground">
              {sync === "error"
                ? "Offline — changes stay on this device"
                : sync === "syncing"
                  ? "Syncing to your account…"
                  : "Synced to your account"}
            </p>
          </div>
          {sync === "syncing" ? (
            <RefreshCw className="size-4 animate-spin text-muted-foreground" strokeWidth={1.75} />
          ) : (
            <CheckCircle2
              className={`size-5 ${sync === "error" ? "text-destructive" : "text-muted-foreground"}`}
              strokeWidth={1.75}
            />
          )}
        </div>
        {syncError && <p className="mt-3 break-words text-xs text-destructive">Sync error: {syncError}</p>}
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              haptic();
              const backup = { version: 1, exportedAt: new Date().toISOString(), gymState: state };
              const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
              const url = URL.createObjectURL(blob);
              const link = document.createElement("a");
              link.href = url;
              link.download = `ascend-backup-${new Date().toISOString().slice(0, 10)}.json`;
              document.body.appendChild(link);
              link.click();
              link.remove();
              window.setTimeout(() => URL.revokeObjectURL(url), 1000);
            }}
            className="press glass-soft flex items-center justify-center gap-2 rounded-full py-3 text-xs font-medium active:scale-[0.98]"
          >
            <Download className="size-4" strokeWidth={1.75} />
            Download backup
          </button>
          <button
            type="button"
            disabled={sync === "syncing"}
            onClick={async () => {
              haptic();
              await syncNow();
            }}
            className="press flex items-center justify-center gap-2 rounded-full bg-primary py-3 text-xs font-semibold text-primary-foreground active:scale-[0.98] disabled:opacity-60"
          >
            {sync === "syncing" ? <RefreshCw className="size-4 animate-spin" /> : null}
            Sync laptop data
          </button>
        </div>
      </section>

      <h2 className="mb-3 mt-8 px-1 text-[10px] uppercase tracking-[0.28em] text-muted-foreground">
        Training
      </h2>

      {/* Weekly Split Section */}
      <Link
        to="/settings/split"
        onClick={() => haptic()}
        className="rise press fluid glass glow-ring flex items-center justify-between gap-3 rounded-[26px] px-5 py-4 active:scale-[0.985]"
        style={{ animationDelay: "120ms" }}
      >
        <div className="flex min-w-0 items-center gap-3">
          <CalendarDays className="size-5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
          <div className="min-w-0">
            <div className="text-[15px] font-medium">Weekly split</div>
            <div className="truncate text-xs text-muted-foreground">
              {DAYS[today]}: {todayMuscles.length ? groupedMuscleNames(todayMuscles).join(" · ") : "Rest day"}
            </div>
          </div>
        </div>
        <ChevronRight className="size-5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
      </Link>

      {/* Sign Out Button */}
      <button
        type="button"
        onClick={async () => {
          haptic();
          await signOut();
        }}
        className="rise press fluid glass-soft mt-8 flex w-full items-center justify-center gap-2 rounded-full py-3.5 text-sm font-medium text-destructive active:scale-[0.98]"
        style={{ animationDelay: "180ms" }}
      >
        <LogOut className="size-4" strokeWidth={1.75} />
        Sign out
      </button>
      <p className="mt-3 px-1 text-center text-xs text-muted-foreground">
        Make sure your code is saved before signing out.
      </p>
    </Screen>
  );
}
