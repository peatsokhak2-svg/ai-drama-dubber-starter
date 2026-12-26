import React, { useState } from "react";
import { Copy, KeyRound, ShieldAlert, ShieldCheck, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import type { LicenseStatusInfo } from "@/lib/tauriBridge";

interface LicenseDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  status: LicenseStatusInfo | null;
  onActivate: (token: string) => Promise<void>;
  onDeactivate: () => Promise<void>;
  onCopyMachineId: (id: string) => void;
}

export const LicenseDialog: React.FC<LicenseDialogProps> = ({
  open,
  onOpenChange,
  status,
  onActivate,
  onDeactivate,
  onCopyMachineId,
}) => {
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async () => {
    if (!token.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await onActivate(token.trim());
      setToken("");
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const expiresLabel =
    status?.expiresAt && status.expiresAt > 0
      ? new Date(status.expiresAt * 1000).toLocaleDateString()
      : "Lifetime";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-capcut-cyan" />
            Hardware-Locked Ed25519 License Protection
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3 text-xs">
          {/* Status Banner */}
          <div
            className={`flex items-center justify-between rounded-lg border p-3 ${
              status?.valid
                ? "border-emerald-500/40 bg-emerald-500/10"
                : "border-amber-500/40 bg-amber-500/10"
            }`}
          >
            <div className="flex items-center gap-2">
              {status?.valid ? (
                <ShieldCheck className="h-5 w-5 text-emerald-400" />
              ) : (
                <ShieldAlert className="h-5 w-5 text-amber-400" />
              )}
              <div>
                <div className="font-bold">
                  {status?.valid
                    ? `Licensed (${(status.plan || "pro").toUpperCase()}) · ${status.customer || "Pro User"}`
                    : "Activation Required"}
                </div>
                <div className="text-[11px] text-muted-foreground">
                  {status?.valid ? `Expires: ${expiresLabel}` : status?.reason || "Enter signed Ed25519 key"}
                </div>
              </div>
            </div>
            <Badge variant={status?.valid ? "emerald" : "amber"}>
              {status?.valid ? "✓ VERIFIED" : status?.enforced ? "LOCKED" : "DEV MODE"}
            </Badge>
          </div>

          {/* Hardware Machine ID */}
          <div className="space-y-1">
            <span className="text-[11px] text-muted-foreground">
              Your PC Hardware Machine ID (ផ្ញើលេខនេះទៅអ្នកលក់ដើម្បីចេញ Key ជាប់ម៉ាស៊ីន)
            </span>
            <div className="flex gap-1.5">
              <Input value={status?.machineId || "Loading..."} readOnly className="font-mono font-bold text-capcut-cyan" />
              <Button variant="secondary" size="sm" onClick={() => status?.machineId && onCopyMachineId(status.machineId)}>
                <Copy className="h-3.5 w-3.5" /> Copy
              </Button>
            </div>
          </div>

          {/* License Key Entry */}
          <div className="space-y-1">
            <span className="text-[11px] text-muted-foreground">Signed License Key (`AIDRAMA-...`)</span>
            <textarea
              rows={3}
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="AIDRAMA-eyJtYWNoaW5lX2lkIjoi..."
              className="w-full rounded-md border border-border bg-capcut-bg0 p-2 font-mono text-[11px] text-foreground outline-none focus:border-capcut-cyan"
            />
          </div>

          {error && (
            <div className="rounded-md border border-red-500/40 bg-red-500/15 px-2.5 py-1.5 text-[11px] text-red-200">
              {error}
            </div>
          )}

          <div className="flex items-center justify-between pt-1">
            {status?.valid ? (
              <Button variant="destructive" size="sm" onClick={onDeactivate}>
                <Trash2 className="h-3.5 w-3.5" /> Remove Key
              </Button>
            ) : (
              <span className="text-[10.5px] text-muted-foreground">Verified natively in Rust (Ed25519 + SHA-256)</span>
            )}
            <Button variant="emerald" size="sm" disabled={busy || !token.trim()} onClick={handleSubmit}>
              <KeyRound className="h-3.5 w-3.5" /> {busy ? "Verifying..." : "Activate License"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
