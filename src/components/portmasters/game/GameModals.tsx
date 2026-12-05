"use client";

import { useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scrollArea";
import {
  tutorialSteps,
  type GuideTone,
  type TutorialCallout,
} from "@/lib/game/constants";
import type { Difficulty } from "@/lib/game/difficulty";
import {
  unlockedProducts,
  unlockedResources,
  unlockedWorkerTypes,
} from "@/lib/game/pools";
import type { GameState } from "@/lib/game/types";
import { phaseLabel } from "@/lib/game/engine";
import type { PlayerDetailData } from "@/lib/usePlayerDetail";
import type { PublicUser } from "@/lib/api";
import type { CaptainLegacySummary } from "@/lib/game/legacy";
import { clockTime, cn } from "@/lib/utils";
import { itemColorResolver } from "@/lib/useColorPreference";
import { Avatar, Pill, ItemIcon } from "../shared";
import { CaptainLegacyCard } from "../CaptainLegacyCard";
import {
  Sparkles,
  ChevronLeft,
  ChevronRight,
  Coins,
  Trophy,
  Ship,
  Loader2,
  Eye,
  RotateCcw,
  Bell,
  BellOff,
} from "lucide-react";
import type { NotificationItem } from "@/lib/useNotifications";

const GUIDE_MODAL_CLASS = "max-h-[86dvh] p-4 sm:p-5 sm:max-w-[min(44rem,86vw)]";

const TUTORIAL_MODAL_CLASS =
  "max-h-[86dvh] p-4 sm:p-5 sm:max-w-[min(38rem,84vw)]";

const TUTORIAL_PHASE_CARD: Record<GuideTone, string> = {
  sea: "bg-[#E0F2F1] border-l-[3px] border-[#009688] dark:bg-teal-950/45 dark:border-teal-400",
  emerald:
    "bg-[#E8F5E9] border-l-[3px] border-[#4CAF50] dark:bg-emerald-950/45 dark:border-emerald-400",
  amber:
    "bg-[#FFF8E1] border-l-[3px] border-[#FFA000] dark:bg-amber-950/45 dark:border-amber-400",
  rose: "bg-[#FCE4EC] border-l-[3px] border-[#E91E63] dark:bg-rose-950/45 dark:border-rose-400",
  violet:
    "bg-[#F3E5F5] border-l-[3px] border-[#9C27B0] dark:bg-violet-950/45 dark:border-violet-400",
  sky: "bg-[#E3F2FD] border-l-[3px] border-[#2196F3] dark:bg-sky-950/45 dark:border-sky-400",
};

const TUTORIAL_CENTER_CARD: Record<GuideTone, string> = {
  sea: "bg-[#E0F2F1] dark:bg-teal-950/45",
  emerald: "bg-[#E8F5E9] dark:bg-emerald-950/45",
  amber: "bg-[#FFF8E1] dark:bg-amber-950/45",
  rose: "bg-[#FCE4EC] dark:bg-rose-950/45",
  violet: "bg-[#F3E5F5] dark:bg-violet-950/45",
  sky: "bg-[#E3F2FD] dark:bg-sky-950/45",
};

const CALLOUT_STYLES: Record<TutorialCallout["tone"], string> = {
  sea: "rounded-[6px] border border-[#009688] bg-[#E0F2F1] p-[9px] text-[13px] leading-normal text-neutral-900 dark:bg-teal-950/40 dark:border-teal-500/70 dark:text-foreground/95",
  emerald:
    "rounded-[8px] border-2 border-[#4CAF50] bg-[#E8F5E9] p-3 text-center text-[15px] text-neutral-900 dark:bg-emerald-950/45 dark:border-emerald-500 dark:text-foreground",
  amber:
    "rounded-[6px] border border-[#FFA000] bg-[#FFF8DC] p-[9px] text-[13px] leading-normal text-neutral-900 dark:bg-amber-950/40 dark:border-amber-500/70 dark:text-foreground/95",
  rose: "rounded-[6px] border border-[#E91E63] bg-[#FCE4EC] p-[9px] text-[13px] leading-normal text-neutral-900 dark:bg-rose-950/40 dark:border-rose-500/70 dark:text-foreground/95",
  violet:
    "rounded-[6px] border border-[#9C27B0] bg-[#F3E5F5] p-[9px] text-[13px] leading-normal text-neutral-900 dark:bg-violet-950/40 dark:border-violet-500/70 dark:text-foreground/95",
  sky: "rounded-[6px] border border-[#2196F3] bg-[#E3F2FD] p-[9px] text-[13px] leading-normal text-neutral-900 dark:bg-sky-950/40 dark:border-sky-500/70 dark:text-foreground/95",
  danger:
    "rounded-[6px] bg-[#C62828] p-3 text-center text-[14px] font-bold leading-[1.7] text-white dark:bg-[#B71C1C]",
};

const CARD_GRID_CLASSES: Record<2 | 3, string> = {
  2: "grid-cols-1 min-[360px]:grid-cols-2",
  3: "grid-cols-2 sm:grid-cols-3",
};

function RichText({ text }: { text: string }) {
  const tokens = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return (
    <>
      {tokens.map((tok, i) => {
        if (tok.startsWith("**") && tok.endsWith("**") && tok.length > 4) {
          return (
            <strong key={i} className="font-semibold text-foreground">
              {tok.slice(2, -2)}
            </strong>
          );
        }
        if (tok.startsWith("*") && tok.endsWith("*") && tok.length > 2) {
          return <em key={i}>{tok.slice(1, -1)}</em>;
        }
        return <span key={i}>{tok}</span>;
      })}
    </>
  );
}

function KbdBadge({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="rounded-[3px] border border-[#ccc] bg-[#eee] px-1.5 py-0.5 font-mono text-[11px] font-medium text-neutral-900 dark:border-white/20 dark:bg-white/10 dark:text-foreground">
      {children}
    </kbd>
  );
}

function KbdText({ text, keys }: { text: string; keys: string[] }) {
  if (keys.length === 0) return <>{text}</>;
  const escaped = keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = new RegExp(`(${escaped.join("|")})`, "g");
  const keySet = new Set(keys);
  return (
    <>
      {text
        .split(pattern)
        .map((part, i) =>
          keySet.has(part) ? (
            <KbdBadge key={i}>{part}</KbdBadge>
          ) : (
            <span key={i}>{part}</span>
          ),
        )}
    </>
  );
}

// The Navigation Guide and the Trade Strategy Advice are the same modal
// around different text: a title, an icon, and a block of tier aware copy
// from src/lib/game/constants.ts. One component, two call sites.
export function TextModal({
  open,
  onOpenChange,
  title,
  description,
  icon,
  text,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: string;
  // Read by screen readers only; the visible content is the text itself.
  description: string;
  icon: React.ReactNode;
  text: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={GUIDE_MODAL_CLASS}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 pr-8">
            {icon}
            {title}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {description}
          </DialogDescription>
        </DialogHeader>
        <pre className="whitespace-pre-wrap font-sans text-[12.5px] sm:text-[13px] leading-relaxed bg-muted/40 rounded-lg p-3.5 sm:p-4 max-h-[min(60dvh,calc(86dvh-8.5rem))] overflow-y-auto pm-scroll">
          {text}
        </pre>
        <div className="flex justify-end">
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The notification button's "expand" target: every ledger digest, harbor
 * chat message, and direct message that's arrived this session, newest
 * first. Only one ever shows as a floating bubble at a time (see
 * NotificationCenter.tsx); this is where the rest still are. A Dialog
 * here instead of a dropdown anchored to the button reuses the same
 * open/close pattern every other modal in this file already has, rather
 * than inventing click outside/positioning logic from scratch.
 */
export function NotificationHistoryModal({
  open,
  onOpenChange,
  items,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  items: NotificationItem[];
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Bell className="h-5 w-5 text-teal-600 dark:text-teal-400" />
            Notifications
          </DialogTitle>
          <DialogDescription className="sr-only">
            Every ledger update, harbor message, and direct message this session
          </DialogDescription>
        </DialogHeader>
        <ScrollArea className="max-h-[60vh]">
          {items.length === 0 ? (
            <div className="flex flex-col items-center gap-2 text-muted-foreground text-sm py-10">
              <BellOff className="h-6 w-6" /> Nothing yet this voyage.
            </div>
          ) : (
            <div className="space-y-2 pr-2">
              {items.map((n) => (
                <button
                  key={n.id}
                  onClick={() => {
                    n.onActivate?.();
                    onOpenChange(false);
                  }}
                  className={cn(
                    "w-full text-left rounded-xl px-3.5 py-2.5 border border-black/5 dark:border-white/10 bg-background/50 transition-colors",
                    n.onActivate && "hover:border-teal-500/40 cursor-pointer",
                  )}
                >
                  <div className="text-sm font-semibold mb-1 flex items-center gap-1.5">
                    <span className="text-base">{n.icon}</span> {n.title}
                    <span className="ml-auto text-[10px] text-muted-foreground font-normal">
                      {clockTime(n.at)}
                    </span>
                  </div>
                  <div className="space-y-0.5">
                    {n.lines.map((line, i) => (
                      <div
                        key={i}
                        className="text-[12.5px] text-foreground/80 leading-snug break-words"
                      >
                        {line}
                      </div>
                    ))}
                  </div>
                </button>
              ))}
            </div>
          )}
        </ScrollArea>
        <div className="flex justify-end">
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function RumorBoardModal({
  open,
  onOpenChange,
  game,
  onBuy,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  game: GameState;
  onBuy: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-amber-600 dark:text-amber-400" />
            Broker's Rumor Board
          </DialogTitle>
          <DialogDescription>
            Spend Gold to reveal Phase 2 demand rumors!
          </DialogDescription>
        </DialogHeader>
        <div className="flex justify-center my-2">
          <Button
            className="pm-grad-gold text-amber-950 rounded-xl"
            onClick={onBuy}
          >
            🔮 Buy Rumor ({game.intelCost}💰)
          </Button>
        </div>
        <div className="rounded-lg border border-teal-500/15 bg-teal-500/[0.04] p-3.5 min-h-[110px]">
          {game.revealedIntel.length ? (
            <>
              <div className="font-semibold text-teal-700 dark:text-teal-300 text-sm mb-1.5">
                📜 Revealed Intel:
              </div>
              {game.revealedIntel.map((i, idx) => (
                <div key={idx} className="text-[13px] py-0.5">
                  • 🗣️ '{i.port} wants {i.item}'
                </div>
              ))}
            </>
          ) : (
            <div className="text-muted-foreground text-center py-5 text-sm">
              ✨ No rumors revealed yet... Spend Gold to listen to the Broker's
              whispers.
            </div>
          )}
        </div>
        <div className="flex justify-end mt-2">
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Close Board
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Host only confirmation before a restart goes out over the wire. A
 * restart resets every captain currently in the harbor back to round one,
 * not just whoever clicks the button, and reopens the room to new joins,
 * so it's worth one extra click to make sure that's actually intended.
 */
export function RestartConfirmModal({
  open,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <RotateCcw className="h-5 w-5 text-rose-600 dark:text-rose-400" />{" "}
            Restart the voyage?
          </DialogTitle>
          <DialogDescription>
            Every captain currently in this harbor goes back to round one: Gold,
            cargo, artisans, and ship upgrades all reset. The harbor also
            reopens, so new captains can join again. This can't be undone.
          </DialogDescription>
        </DialogHeader>
        <div className="flex justify-end gap-2 mt-2">
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={() => {
              onOpenChange(false);
              onConfirm();
            }}
          >
            Restart for Everyone
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function TutorialModal({
  open,
  onOpenChange,
  difficulty,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  difficulty: Difficulty;
}) {
  const [step, setStep] = useState(0);
  const steps = useMemo(() => tutorialSteps(difficulty), [difficulty]);
  const total = steps.length;
  const s = steps[step];
  const pct = Math.round(((step + 1) / total) * 100);
  const isLast = step === total - 1;

  function close() {
    setStep(0);
    onOpenChange(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) setStep(0);
        onOpenChange(v);
      }}
    >
      <DialogContent className={TUTORIAL_MODAL_CLASS}>
        <div className="flex min-h-0 flex-col gap-2.5">
          <DialogHeader className="gap-2">
            <DialogTitle className="text-base leading-tight pr-8">
              {s.title}
            </DialogTitle>
            <DialogDescription className="sr-only">
              Tutorial step {step + 1} of {total}: {s.title}
            </DialogDescription>
            <Progress value={pct} className="h-1.5" />
          </DialogHeader>

          <div className="min-h-0 max-h-[calc(86dvh-10rem)] overflow-y-auto overscroll-contain pm-scroll pr-1 text-[13.5px] leading-relaxed text-foreground/90">
            <div className="space-y-2">
              {s.paragraphs.map((p, i) => (
                <p key={i}>
                  <RichText text={p} />
                </p>
              ))}
            </div>

            {s.subnote && (
              <p className="mt-2 text-[13px] text-muted-foreground">
                {s.subnote}
              </p>
            )}

            {s.cards && s.cards.length > 0 && (
              <div
                className={cn(
                  "my-3 grid gap-2",
                  CARD_GRID_CLASSES[s.cardColumns ?? 2],
                )}
              >
                {s.cards.map((card, i) =>
                  card.icon ? (
                    <div
                      key={i}
                      className={cn(
                        "rounded-[6px] p-2.5 text-center text-neutral-900 dark:text-foreground",
                        TUTORIAL_CENTER_CARD[card.tone],
                      )}
                    >
                      <div className="mb-1 text-[22px] leading-none">
                        {card.icon}
                      </div>
                      <div className="text-[13.5px] font-bold">
                        {card.title}
                      </div>
                      <div className="mt-0.5 text-[12px] text-[#444] dark:text-foreground/75">
                        {card.body}
                      </div>
                    </div>
                  ) : (
                    <div
                      key={i}
                      className={cn(
                        "rounded-[6px] p-2.5 text-neutral-900 dark:text-foreground",
                        TUTORIAL_PHASE_CARD[card.tone],
                      )}
                    >
                      <div className="text-[13px] font-bold leading-snug">
                        {card.title}
                      </div>
                      <div className="mt-0.5 text-[12px] leading-snug text-[#444] dark:text-foreground/75">
                        {card.body}
                      </div>
                    </div>
                  ),
                )}
              </div>
            )}

            {s.bullets && s.bullets.length > 0 && (
              <ul className="mt-2 list-disc pl-[18px] text-[13.5px] leading-[1.85] space-y-0.5">
                {s.bullets.map((b, i) => (
                  <li key={i}>
                    <RichText text={b} />
                  </li>
                ))}
                {s.kbdHint && (
                  <li>
                    <KbdText text={s.kbdHint.text} keys={s.kbdHint.keys} />
                  </li>
                )}
              </ul>
            )}

            {s.callout && (
              <div
                className={cn(
                  s.callout.tone === "emerald" ? "mt-3.5" : "my-2.5",
                  CALLOUT_STYLES[s.callout.tone],
                )}
              >
                {s.callout.body.split("\n").map((line, i) => (
                  <div key={i}>
                    <RichText text={line} />
                  </div>
                ))}
              </div>
            )}

            {s.closingParagraphs && s.closingParagraphs.length > 0 && (
              <div className="mt-2.5 space-y-2 text-[13px] leading-relaxed text-foreground/90">
                {s.closingParagraphs.map((p, i) => (
                  <p key={i}>
                    <RichText text={p} />
                  </p>
                ))}
              </div>
            )}

            {!s.bullets && s.kbdHint && (
              <p className="mt-1.5 text-[12px] text-muted-foreground">
                <KbdText text={s.kbdHint.text} keys={s.kbdHint.keys} />
              </p>
            )}
          </div>

          <div>
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 pt-2.5 border-t">
              <Button
                variant="outline"
                size="sm"
                className="justify-self-start"
                disabled={step === 0}
                onClick={() => setStep((cur) => Math.max(0, cur - 1))}
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Back
              </Button>
              <span className="justify-self-center whitespace-nowrap text-[11px] text-muted-foreground">
                {step + 1} of {total}
              </span>
              {isLast ? (
                <Button
                  size="sm"
                  className="justify-self-end pm-grad-primary text-white"
                  onClick={close}
                >
                  🚢 Set Sail!
                </Button>
              ) : (
                <Button
                  size="sm"
                  className="justify-self-end pm-grad-primary text-white"
                  onClick={() => setStep((cur) => cur + 1)}
                >
                  Continue <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>

            <div className="text-center mt-1.5">
              <button
                type="button"
                onClick={close}
                className="text-[11px] text-muted-foreground/70 hover:text-muted-foreground underline underline-offset-2 cursor-pointer"
              >
                Skip tutorial
              </button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// One stat, its own tile instead of a pill sharing a row with three
// others. Reused for every number the profile leads with (Gold,
// Reputation, Ship Level), so a future stat is one more tile, not a
// rework of a cramped row.
function ProfileStatTile({
  icon,
  value,
  label,
  toneClassName,
}: {
  icon: React.ReactNode;
  value: string | number;
  label: string;
  toneClassName: string;
}) {
  return (
    <div className="rounded-lg bg-black/[0.03] dark:bg-white/[0.05] py-2 text-center">
      <div
        className={cn(
          "text-sm font-semibold flex items-center justify-center gap-1",
          toneClassName,
        )}
      >
        {icon} {value}
      </div>
      <div className="text-[10px] text-muted-foreground mt-0.5">{label}</div>
    </div>
  );
}

function CargoColumn({
  title,
  items,
  inventory,
  colorFor,
}: {
  title: string;
  items: string[];
  inventory: Record<string, number>;
  colorFor: (item: string) => string | undefined;
}) {
  return (
    <div>
      <div className="text-[10px] font-medium text-muted-foreground mb-1">
        {title}
      </div>
      {items.map((item) => (
        <div key={item} className="flex items-center text-[12px] py-0.5">
          <ItemIcon item={item} className="mr-1.5 h-3.5 w-3.5" />
          <span className="flex-1" style={{ color: colorFor(item) }}>
            {item}
          </span>
          <b style={{ color: colorFor(item) }}>{inventory[item] || 0}</b>
        </div>
      ))}
    </div>
  );
}

/**
 * The "click a collapsed roster bar, see everything" popup. Doubles as a
 * bankrupt captain's spectator window. There's no separate read only
 * board, watching the rest of the room just means opening their popups.
 *
 * Laid out as a profile: an identity header, a headline stat row, Renown
 * underneath it, then cargo/workers and modules/log side by side. The
 * previous version stacked seven separate boxes in one narrow column
 * inside a wide dialog, tightly packed text top to bottom while using
 * barely half the available width; this uses the width instead.
 */
export function PlayerDetailModal({
  open,
  onOpenChange,
  player,
  isMe,
  detail,
  loading,
  legacy,
  difficulty,
  colorFor,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  player: PublicUser | null;
  isMe: boolean;
  detail: PlayerDetailData | null | undefined;
  loading: boolean;
  legacy: CaptainLegacySummary | null | undefined;
  // The viewer's own tier. Difficulty is room wide, so this correctly
  // describes any captain in the harbor without adding it to the payload.
  difficulty: Difficulty;
  // [MANIFEST 16: Colorblind Safe Palette] Optional, falls back to the
  // plain COLORS lookup when a caller hasn't wired useColorPreference in.
  colorFor?: (item: string) => string | undefined;
}) {
  const resolveColor = itemColorResolver(colorFor);
  // Only artisans this voyage has actually unlocked, and each group reports
  // how many are trained. Difficulty is a room property so the viewer's own
  // tier is authoritative for everyone; the round comes from the subject's own
  // payload, so a captain a checkpoint behind is still described correctly.
  const workerGroups = detail
    ? unlockedWorkerTypes(difficulty, detail.round).map((w) => {
        const list = detail.workers?.[w.id] ?? [];
        return {
          icon: w.icon,
          name: w.plural,
          list,
          skilled: list.filter((x) => x.isSkilled).length,
        };
      })
    : [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-5xl">
        <DialogHeader>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              {player && (
                <Avatar
                  hue={player.avatarHue}
                  name={player.displayName}
                  size={44}
                />
              )}
              <div>
                <DialogTitle className="flex items-center gap-2 text-base">
                  {player?.displayName ?? "Captain"}
                  {isMe && (
                    <span className="text-xs text-muted-foreground font-normal">
                      (you)
                    </span>
                  )}
                </DialogTitle>
                <div className="text-xs text-muted-foreground mt-0.5">
                  {detail
                    ? phaseLabel({
                        phase: detail.phase,
                        currentRound: detail.round,
                      })
                    : loading
                      ? "Loading…"
                      : "Unavailable"}
                </div>
              </div>
            </div>
            {detail?.phase === "bankruptcy" && (
              <Pill tone="rose" className="shrink-0">
                💥 Bankrupt, spectating
              </Pill>
            )}
            {detail?.phase === "endgame" && (
              <Pill tone="amber" className="shrink-0">
                🏁 Voyage complete
              </Pill>
            )}
          </div>
          <DialogDescription className="sr-only">
            Detailed voyage status
          </DialogDescription>
        </DialogHeader>

        {!detail ? (
          <div className="flex items-center justify-center gap-2 text-muted-foreground text-sm py-10">
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Asking the harbor
                master…
              </>
            ) : (
              "Not available right now, they may have stepped away."
            )}
          </div>
        ) : (
          <div className="space-y-3.5">
            {/* Headline: this voyage's numbers, each in its own tile
                instead of a row of pills competing for space. */}
            <div className="grid grid-cols-3 gap-2">
              <ProfileStatTile
                icon={<Coins className="h-3.5 w-3.5" />}
                value={detail.money}
                label="Gold"
                toneClassName="text-emerald-600 dark:text-emerald-400"
              />
              <ProfileStatTile
                icon={<Trophy className="h-3.5 w-3.5" />}
                value={detail.score}
                label="Reputation"
                toneClassName="text-amber-600 dark:text-amber-400"
              />
              <ProfileStatTile
                icon={<Ship className="h-3.5 w-3.5" />}
                value={detail.shipLevel}
                label="Ship Level"
                toneClassName="text-teal-600 dark:text-teal-400"
              />
            </div>

            {/* Renown is server side, account wide data (see
                src/lib/game/legacy.ts), so it's shown independently of
                the live cargo/workers/log below, which relies on that
                captain's own client relaying it back and can be
                unavailable if they've stepped away. */}
            {legacy && <CaptainLegacyCard legacy={legacy} compact />}

            {/* Body: cargo and workers on the left, modules and the log
                on the right, instead of four boxes stacked one under
                the other in a single narrow column. */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
              <div className="space-y-3.5">
                <div className="rounded-xl border border-teal-500/15 bg-teal-500/[0.03] p-3.5">
                  <h4 className="text-xs font-semibold text-muted-foreground mb-2">
                    📦 Cargo
                  </h4>
                  <div className="grid grid-cols-2 gap-x-4">
                    <CargoColumn
                      title="Raw Materials"
                      items={unlockedResources(difficulty, detail.round)}
                      inventory={detail.inventory}
                      colorFor={resolveColor}
                    />
                    <CargoColumn
                      title="Finished Goods"
                      items={unlockedProducts(difficulty, detail.round)}
                      inventory={detail.inventory}
                      colorFor={resolveColor}
                    />
                  </div>
                </div>

                <div className="rounded-xl border border-black/10 dark:border-white/10 p-3.5">
                  <h4 className="text-xs font-semibold text-muted-foreground mb-2">
                    👥 Artisans
                  </h4>
                  {workerGroups.every((g) => g.list.length === 0) ? (
                    <p className="text-xs text-muted-foreground">
                      No artisans hired yet.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {workerGroups
                        .filter((g) => g.list.length > 0)
                        .map((g) => (
                          <div key={g.name}>
                            <div className="text-[11px] font-semibold mb-1">
                              {g.icon} {g.name} ({g.list.length})
                            </div>
                            {g.list.map((w, i) => (
                              <div
                                key={i}
                                className="text-[11px] text-muted-foreground"
                              >
                                {w.task
                                  ? `Working: ${w.task}${w.isSkilled ? " ⭐" : ""}`
                                  : `Idle${w.isSkilled ? " ⭐" : ""}`}
                              </div>
                            ))}
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-3.5">
                <div className="rounded-xl border border-black/10 dark:border-white/10 p-3.5">
                  <h4 className="text-xs font-semibold text-muted-foreground mb-2">
                    🔧 Equipped Modules
                  </h4>
                  {detail.equippedModules.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      No modules installed.
                    </p>
                  ) : (
                    <div className="space-y-1">
                      {detail.equippedModules.map((m) => (
                        <div key={m.id} className="text-[12px]">
                          {m.icon} <strong>{m.name}</strong>: {m.desc}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-black/10 dark:border-white/10 p-3.5">
                  <h4 className="text-xs font-semibold text-muted-foreground mb-2 flex items-center gap-1.5">
                    <Eye className="h-3.5 w-3.5" /> Recent Log
                  </h4>
                  <ScrollArea className="h-40 pr-2">
                    {detail.logs.length === 0 ? (
                      <p className="text-xs text-muted-foreground/70 italic">
                        Nothing logged yet.
                      </p>
                    ) : (
                      <div className="space-y-0.5 font-mono text-[11px] leading-relaxed">
                        {detail.logs.map((l, i) => (
                          <div
                            key={i}
                            className="whitespace-pre-wrap break-words"
                          >
                            {l}
                          </div>
                        ))}
                      </div>
                    )}
                  </ScrollArea>
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="flex justify-end">
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
