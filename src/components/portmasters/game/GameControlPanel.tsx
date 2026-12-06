"use client";

import { Button } from "@/components/ui/button";
import type { GameState } from "@/lib/game/types";
import { phaseLabel } from "@/lib/game/engine";
import { cn } from "@/lib/utils";
import {
  BookOpen,
  Save,
  RotateCcw,
  Play,
  ChevronRight,
  Loader2,
  Cloud,
} from "lucide-react";

export function GameControlPanel({
  game,
  saving,
  saveFailed = false,
  isHost,
  onSetSail,
  onNextPhase,
  onGuide,
  onSave,
  onRestart,
  waiting,
  readyCount,
  requiredCount,
  onCancelReady,
}: {
  game: GameState;
  saving: boolean;
  saveFailed?: boolean;
  isHost: boolean;
  onSetSail: () => void;
  onNextPhase: () => void;
  onGuide: () => void;
  onSave: () => void;
  onRestart: () => void;
  waiting: boolean;
  readyCount: number;
  requiredCount: number;
  onCancelReady: () => void;
}) {
  let startText = "🚢 Set Sail";
  let startDisabled = true;
  let nextText = "⏭️ Continue";
  let nextDisabled = true;

  if (game.gameOver) {
    startText = "⚠️ Voyage Complete";
    startDisabled = true;
    nextDisabled = true;
  } else if (game.phase === 0) {
    // Starting the voyage is a one shot host action, not a per player
    // ready vote, so there's no "waiting" state for this button. It's
    // either disabled (not host, or not enough captains yet) or armed.
    if (!isHost) {
      startText = "⏳ Waiting for host…";
      startDisabled = true;
    } else if (requiredCount < 2) {
      startText = `Need 2 captains (${requiredCount}/2)`;
      startDisabled = true;
    } else {
      startText = "Start the Voyage";
      startDisabled = false;
    }
    nextDisabled = true;
  } else if (game.phase === 5) {
    startText = "🧭 Drafting Boon...";
    startDisabled = true;
    nextDisabled = true;
  } else if ([1, 2, 3, 4, "barter", "worker_mgmt"].includes(game.phase)) {
    startText = "🚢 On Voyage...";
    startDisabled = true;
    nextText = "⏭️ Next Phase";
    nextDisabled = false;
  } else {
    startText = "🚢 On Voyage...";
    startDisabled = true;
    nextDisabled = true;
  }

  // The ready vote "waiting" state only ever applies to the recurring
  // Next Phase transitions (phase 0's Start Game is handled above on its
  // own terms), so it always routes to that button.
  if (waiting) {
    nextText = `⏳ Waiting… (${readyCount}/${requiredCount} ready)`;
    nextDisabled = false;
  }

  return (
    <div className="pm-glass flex flex-wrap items-center gap-2 rounded-2xl px-3 py-2.5">
      <Button
        className={cn(
          "min-w-[124px] rounded-lg",
          !startDisabled && "pm-grad-primary text-white",
        )}
        variant={startDisabled ? "secondary" : "default"}
        disabled={startDisabled}
        onClick={onSetSail}
      >
        <Play className="mr-1.5 h-4 w-4" /> {startText}
      </Button>
      <Button
        className={cn(
          "min-w-[116px] rounded-lg",
          !nextDisabled && !waiting && "pm-grad-emerald text-white",
        )}
        variant={nextDisabled ? "secondary" : waiting ? "secondary" : "default"}
        disabled={nextDisabled}
        onClick={waiting ? onCancelReady : onNextPhase}
      >
        {nextText} <ChevronRight className="ml-1 h-4 w-4" />
      </Button>

      <div className="flex-1" />

      <div className="flex items-center gap-2">
        <span
          className="hidden items-center gap-1.5 px-2 text-[11px] text-muted-foreground md:inline-flex"
          aria-live="polite"
        >
          {saving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Cloud
              className={cn(
                "h-3.5 w-3.5",
                saveFailed ? "text-rose-500" : "text-emerald-500",
              )}
            />
          )}
          {saving ? "Saving…" : saveFailed ? "Not saved" : "Saved"}
          <span className="text-muted-foreground/60">· {phaseLabel(game)}</span>
        </span>
        <Button
          variant="ghost"
          size="sm"
          className="rounded-lg"
          onClick={onGuide}
          title="Navigation guide"
        >
          <BookOpen className="mr-1.5 h-4 w-4" /> Guide
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="rounded-lg"
          onClick={onSave}
          title="Save voyage"
        >
          <Save className="mr-1.5 h-4 w-4" /> Save
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="rounded-lg"
          disabled={!isHost}
          title={
            isHost
              ? "Restart the voyage for everyone in the harbor"
              : "Only the host can restart the voyage"
          }
          onClick={onRestart}
        >
          <RotateCcw className="mr-1.5 h-4 w-4" /> Restart
        </Button>
      </div>
    </div>
  );
}
