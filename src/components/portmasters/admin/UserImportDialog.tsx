"use client";

import { useMemo, useRef, useState } from "react";
import { FileUp, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { validateUserImportPayload } from "@/lib/admin/transfer";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type ParseOutcome =
  | { state: "empty" }
  | { state: "invalid"; error: string }
  | { state: "valid"; payload: unknown; count: number };

function evaluateInput(rawText: string): ParseOutcome {
  const trimmed = rawText.trim();
  if (!trimmed) return { state: "empty" };
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { state: "invalid", error: "Invalid JSON syntax." };
  }
  const verdict = validateUserImportPayload(parsed);
  if (!verdict.ok) return { state: "invalid", error: verdict.error };
  return { state: "valid", payload: parsed, count: verdict.users.length };
}

/**
 * Admin only user data import dialog. Supports picking an exported .json file
 * or pasting JSON directly, validates structure up front, and reports any
 * server side rejection inline before closing.
 */
export function UserImportDialog({
  onClose,
  onImported,
  onForbidden,
}: {
  onClose: () => void;
  onImported: () => void;
  onForbidden: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [rawText, setRawText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const check = useMemo(() => evaluateInput(rawText), [rawText]);
  const errorMessage =
    serverError ?? (check.state === "invalid" ? check.error : null);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setServerError(null);
    setFileName(file.name);
    try {
      setRawText(await file.text());
    } catch {
      setServerError("Could not read the selected file.");
    } finally {
      e.target.value = "";
    }
  }

  async function confirmImport() {
    if (check.state !== "valid") return;
    setBusy(true);
    setServerError(null);
    try {
      const res = await api.admin.importUsers(check.payload);
      toast.success(
        `Imported ${res.imported} ${res.imported === 1 ? "account" : "accounts"}`,
        {
          description: `${res.created} created, ${res.updated} updated.`,
        },
      );
      onImported();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not import user data.";
      setServerError(message);
      if (/only the admin|moderators and the admin|this door/i.test(message)) {
        onForbidden();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="w-[calc(100%-2rem)] sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Import user data</DialogTitle>
          <DialogDescription>
            Choose an exported JSON file or paste user data below. Existing
            captains are matched by username; new captains are created. Invalid
            data is rejected without changing any account.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              onChange={handleFileChange}
              className="hidden"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rounded-lg"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
            >
              <FileUp className="h-3.5 w-3.5" /> Choose JSON file
            </Button>
            {fileName && (
              <span className="text-xs text-muted-foreground truncate max-w-[260px]">
                {fileName}
              </span>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="import-user-json" className="text-xs font-medium">
              User export JSON
            </Label>
            <textarea
              id="import-user-json"
              value={rawText}
              onChange={(e) => {
                setRawText(e.target.value);
                setServerError(null);
              }}
              disabled={busy}
              rows={8}
              placeholder='{"version":1,"users":[{"username":"captain_mei","displayName":"Captain Mei","passwordHash":"...","renownLevel":3}]}'
              className="w-full rounded-lg border border-input bg-background/60 px-3 py-2 font-mono text-xs leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            />
          </div>

          {check.state === "valid" && !serverError && (
            <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/[0.06] px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
              Valid format: {check.count}{" "}
              {check.count === 1 ? "account" : "accounts"} ready to import.
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300 break-words"
            >
              {errorMessage}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            onClick={confirmImport}
            disabled={busy || check.state !== "valid"}
          >
            {busy ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Importing…
              </>
            ) : (
              "Import users"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
