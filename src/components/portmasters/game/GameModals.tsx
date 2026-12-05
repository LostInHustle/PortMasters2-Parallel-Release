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
  type GuideDocument,
  type GuideSection,
  type GuideTone,
  type TutorialCallout,
} from "@/lib/game/constants";
import { difficultyConfig, type Difficulty } from "@/lib/game/difficulty";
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
  BookOpen,
} from "lucide-react";
import type { NotificationItem } from "@/lib/useNotifications";

const GUIDE_MODAL_CLASS =
  "pm-wide-modal w-full max-w-[min(56rem,calc(100vw-1.5rem))] sm:max-w-[min(56rem,86vw)] lg:max-w-[min(56rem,84vw)] max-h-[88dvh] p-4 sm:p-5";

const TUTORIAL_MODAL_CLASS =
  "pm-wide-modal w-full max-w-[min(50rem,calc(100vw-1.5rem))] sm:max-w-[min(50rem,86vw)] lg:max-w-[min(50rem,82vw)] max-h-[88dvh] p-4 sm:p-5";

const GUIDE_TONES: Record<GuideTone, { card: string; title: string }> = {
  sea: {
    card: "border-teal-500/20 bg-teal-500/[0.04]",
    title: "text-teal-700 dark:text-teal-300",
  },
  emerald: {
    card: "border-emerald-500/20 bg-emerald-500/[0.04]",
    title: "text-emerald-700 dark:text-emerald-300",
  },
  amber: {
    card: "border-amber-500/25 bg-amber-500/[0.05]",
    title: "text-amber-700 dark:text-amber-300",
  },
  rose: {
    card: "border-rose-500/20 bg-rose-500/[0.04]",
    title: "text-rose-700 dark:text-rose-300",
  },
  violet: {
    card: "border-violet-500/20 bg-violet-500/[0.04]",
    title: "text-violet-700 dark:text-violet-300",
  },
  sky: {
    card: "border-sky-500/20 bg-sky-500/[0.04]",
    title: "text-sky-700 dark:text-sky-300",
  },
};

const CALLOUT_STYLES: Record<TutorialCallout["tone"], string> = {
  sea: `${GUIDE_TONES.sea.card} text-foreground/90`,
  emerald: `${GUIDE_TONES.emerald.card} border-2 border-emerald-500/40 text-center text-foreground`,
  amber: `${GUIDE_TONES.amber.card} text-foreground/90`,
  rose: `${GUIDE_TONES.rose.card} text-foreground/90`,
  violet: `${GUIDE_TONES.violet.card} text-foreground/90`,
  sky: `${GUIDE_TONES.sky.card} text-foreground/90`,
  danger:
    "border-rose-700 bg-rose-600 text-white text-center font-semibold dark:border-rose-500 dark:bg-rose-700",
};

const SECTION_SPAN_CLASSES: Record<1 | 2 | 3, string> = {
  1: "",
  2: "sm:col-span-2 lg:col-span-2",
  3: "sm:col-span-2 lg:col-span-3",
};

const SECTION_LIST_GRID_CLASSES: Record<1 | 2 | 3, string> = {
  1: "space-y-1",
  2: "grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-1.5",
  3: "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-5 gap-y-1.5",
};

const CARD_GRID_CLASSES: Record<2 | 3, string> = {
  2: "grid-cols-1 sm:grid-cols-2",
  3: "grid-cols-1 sm:grid-cols-3",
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
    <kbd className="rounded border border-black/15 dark:border-white/15 bg-black/5 dark:bg-white/10 px-1.5 py-0.5 font-mono text-[11px] font-medium text-foreground">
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

function GuideSectionCard({ section }: { section: GuideSection }) {
  const tone = GUIDE_TONES[section.tone];
  const span = section.colSpan ?? 1;
  return (
    <div
      className={cn(
        "rounded-xl border p-3 sm:p-3.5",
        tone.card,
        SECTION_SPAN_CLASSES[span],
      )}
    >
      <h3
        className={cn(
          "text-[13px] font-semibold flex items-center gap-1.5 mb-1.5",
          tone.title,
        )}
      >
        <span>{section.icon}</span>
        <span>{section.title}</span>
      </h3>
      <ul
        className={cn(
          "text-[12px] leading-relaxed text-foreground/85",
          SECTION_LIST_GRID_CLASSES[span],
        )}
      >
        {section.items.map((item, idx) => (
          <li key={idx} className="flex items-start gap-1.5">
            <span className="shrink-0 font-semibold text-muted-foreground">
              {section.ordered ? `${idx + 1}.` : "•"}
            </span>
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// The Navigation Guide and the Trade Strategy Advice are the same modal
// around different structured copy from src/lib/game/constants.ts. One
// wide horizontal component, two call sites.
export function TextModal({
  open,
  onOpenChange,
  title,
  description,
  icon,
  document,
  text,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  title: string;
  // Read by screen readers only; the visible content is the guide itself.
  description: string;
  icon: React.ReactNode;
  document?: GuideDocument;
  text?: string;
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
        {document ? (
          <div className="space-y-2.5">
            {document.overview && (
              <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.45fr] gap-2.5">
                <div className="rounded-xl border border-teal-500/20 bg-teal-500/[0.05] p-3 sm:p-3.5 flex flex-col justify-between gap-2">
                  <div>
                    <div className="text-[13px] font-semibold text-teal-700 dark:text-teal-300 mb-1">
                      🌊 These Waters: {document.overview.watersLabel}
                    </div>
                    <p className="text-[12px] leading-relaxed text-foreground/85">
                      {document.overview.watersSummary}
                    </p>
                  </div>
                  <div className="border-t border-teal-500/15 pt-2 text-[12px] text-foreground/90">
                    <span className="font-semibold">🚢 Objective:</span>{" "}
                    {document.overview.objective}
                  </div>
                </div>
                <div className="rounded-xl border border-black/10 dark:border-white/10 bg-muted/30 p-3 sm:p-3.5">
                  <div className="text-[13px] font-semibold mb-2">
                    {document.overview.phasesTitle}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {document.overview.phases.map((phase) => (
                      <div
                        key={phase.step}
                        className="rounded-lg border border-black/10 dark:border-white/10 bg-background/60 px-2.5 py-2 text-[12px] leading-snug"
                      >
                        <div className="font-semibold">
                          {phase.step}. {phase.label}
                        </div>
                        <div className="text-foreground/80 mt-0.5">
                          {phase.detail}
                        </div>
                        {phase.subnote && (
                          <div className="text-[11px] text-amber-700 dark:text-amber-300 mt-1">
                            {phase.subnote}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 sm:gap-2.5">
              {document.sections.map((section) => (
                <GuideSectionCard key={section.id} section={section} />
              ))}
            </div>

            {document.shortcuts && document.shortcuts.length > 0 && (
              <div className="rounded-xl border border-black/10 dark:border-white/10 bg-muted/30 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12px]">
                  <span className="font-semibold">⌨️ Shortcuts:</span>
                  {document.shortcuts.map((s) => (
                    <span
                      key={s.keys}
                      className="inline-flex items-center gap-1 text-foreground/85"
                    >
                      <KbdBadge>{s.keys}</KbdBadge>
                      <span>{s.label}</span>
                    </span>
                  ))}
                </div>
                {document.closingNote && (
                  <span className="text-[12px] font-medium text-teal-700 dark:text-teal-300">
                    {document.closingNote}
                  </span>
                )}
              </div>
            )}
          </div>
        ) : (
          <pre className="whitespace-pre-wrap font-sans text-[12.5px] leading-relaxed bg-muted/40 rounded-xl p-4">
            {text}
          </pre>
        )}
        <div
          className={cn(
            "flex items-center gap-3",
            !document?.shortcuts && document?.closingNote
              ? "justify-between"
              : "justify-end",
          )}
        >
          {!document?.shortcuts && document?.closingNote && (
            <span className="text-xs font-medium text-muted-foreground">
              {document.closingNote}
            </span>
          )}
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
      <DialogContent className="max-w-lg">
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
            cargo, workers, and ship upgrades all reset. The harbor also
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
  const cfg = useMemo(() => difficultyConfig(difficulty), [difficulty]);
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
        <DialogHeader className="gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 pr-8">
            <DialogTitle className="flex items-center gap-2 text-base leading-tight">
              <BookOpen className="h-4 w-4 text-teal-600 dark:text-teal-400" />
              New Player Tutorial
            </DialogTitle>
            <Pill tone="sea">
              {cfg.icon} {cfg.name}
            </Pill>
          </div>
          <DialogDescription className="sr-only">
            Tutorial step {step + 1} of {total}: {s.title}
          </DialogDescription>
          <Progress value={pct} className="h-1.5" />
        </DialogHeader>

        <div className="pm-tutorial-body grid grid-cols-1 lg:grid-cols-[200px_minmax(0,1fr)] gap-3 sm:gap-4 items-stretch">
          <nav
            aria-label="Tutorial steps"
            className="pm-tutorial-nav flex flex-row gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0"
          >
            {steps.map((item, idx) => {
              const active = idx === step;
              const visited = idx < step;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setStep(idx)}
                  aria-current={active ? "step" : undefined}
                  className={cn(
                    "pm-tutorial-nav-item flex items-center gap-2 rounded-lg border px-2 py-1 text-left text-xs transition-colors shrink-0 lg:shrink lg:w-full cursor-pointer",
                    active
                      ? "border-teal-500/40 bg-teal-500/10 font-semibold text-foreground"
                      : visited
                        ? "border-transparent bg-muted/40 text-foreground/80 hover:bg-muted/70"
                        : "border-transparent text-muted-foreground hover:bg-muted/50 hover:text-foreground",
                  )}
                >
                  <span
                    className={cn(
                      "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold",
                      active
                        ? "pm-grad-primary text-white"
                        : visited
                          ? "bg-teal-500/15 text-teal-700 dark:text-teal-300"
                          : "bg-black/5 dark:bg-white/10 text-muted-foreground",
                    )}
                  >
                    {idx + 1}
                  </span>
                  <span className="pm-tutorial-nav-label whitespace-nowrap lg:whitespace-normal leading-tight">
                    {item.shortTitle}
                  </span>
                </button>
              );
            })}
          </nav>

          <div className="pm-tutorial-stage rounded-xl border border-black/10 dark:border-white/10 bg-muted/25 p-4 sm:p-5 flex flex-col justify-between gap-3">
            <div className="space-y-3">
              <div>
                <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Step {step + 1} of {total}
                </div>
                <h3 className="text-lg font-bold tracking-tight mt-0.5">
                  {s.title}
                </h3>
              </div>

              <div className="space-y-2.5 text-[13.5px] leading-relaxed text-foreground/90">
                {s.paragraphs.map((p, i) => (
                  <p key={i}>
                    <RichText text={p} />
                  </p>
                ))}
              </div>

              {s.subnote && (
                <p className="text-xs text-muted-foreground">{s.subnote}</p>
              )}

              {s.cards && s.cards.length > 0 && (
                <div
                  className={cn(
                    "grid gap-2.5",
                    CARD_GRID_CLASSES[s.cardColumns ?? 2],
                  )}
                >
                  {s.cards.map((card, i) => {
                    const tone = GUIDE_TONES[card.tone];
                    return (
                      <div
                        key={i}
                        className={cn("rounded-lg border p-3", tone.card)}
                      >
                        {card.icon && (
                          <div className="text-xl mb-1">{card.icon}</div>
                        )}
                        <div
                          className={cn(
                            "text-[13px] font-semibold",
                            tone.title,
                          )}
                        >
                          {card.title}
                        </div>
                        <div className="text-xs text-foreground/80 mt-0.5">
                          {card.body}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {s.bullets && s.bullets.length > 0 && (
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {s.bullets.map((b, i) => (
                    <li
                      key={i}
                      className="flex items-start gap-2 rounded-lg border border-black/10 dark:border-white/10 bg-background/60 px-3 py-2 text-[12.5px] leading-snug text-foreground/90"
                    >
                      <span className="text-teal-600 dark:text-teal-400 font-bold shrink-0">
                        •
                      </span>
                      <span>
                        <RichText text={b} />
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              {s.callout && (
                <div
                  className={cn(
                    "rounded-lg border px-3.5 py-2.5 text-[13px] leading-relaxed",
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
                <div className="space-y-2 text-[13px] leading-relaxed text-foreground/90">
                  {s.closingParagraphs.map((p, i) => (
                    <p key={i}>
                      <RichText text={p} />
                    </p>
                  ))}
                </div>
              )}
            </div>

            {s.kbdHint && (
              <div className="text-xs text-muted-foreground flex flex-wrap items-center gap-1.5 pt-2 border-t border-black/10 dark:border-white/10">
                <KbdText text={s.kbdHint.text} keys={s.kbdHint.keys} />
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t">
          <button
            type="button"
            onClick={close}
            className="text-xs text-muted-foreground/80 hover:text-foreground underline underline-offset-2 cursor-pointer"
          >
            Skip tutorial
          </button>
          <div className="flex items-center gap-2.5">
            <Button
              variant="outline"
              size="sm"
              disabled={step === 0}
              onClick={() => setStep((cur) => Math.max(0, cur - 1))}
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Back
            </Button>
            <span className="whitespace-nowrap text-[11px] text-muted-foreground">
              {step + 1} of {total}
            </span>
            {isLast ? (
              <Button
                size="sm"
                className="pm-grad-primary text-white"
                onClick={close}
              >
                🚢 Set Sail!
              </Button>
            ) : (
              <Button
                size="sm"
                className="pm-grad-primary text-white"
                onClick={() => setStep((cur) => cur + 1)}
              >
                Continue <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            )}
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
                    👥 Workers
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
