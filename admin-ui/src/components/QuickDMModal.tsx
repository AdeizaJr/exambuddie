import React, { useState } from "react";
import { Send } from "lucide-react";
import Modal from "./Modal";
import Spinner from "./Spinner";
import { sendDM } from "../api";
import { useToast } from "./ToastContext";

interface QuickDMModalProps {
  telegramId: number;
  name: string;
  contextLabel?: string;
  presets?: string[];
  onClose: () => void;
}

const DEFAULT_PRESETS = [
  "Thanks for reporting this — we've fixed it! Please try again.",
  "Fixed! Thanks for helping us keep ExamBuddie accurate.",
  "Hi! Just checking in on your issue — let us know if you still need help.",
];

export default function QuickDMModal({
  telegramId,
  name,
  contextLabel,
  presets = DEFAULT_PRESETS,
  onClose,
}: QuickDMModalProps) {
  const { toast } = useToast();
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!message.trim()) return;
    setSending(true);
    try {
      const res = await sendDM([telegramId], message.trim());
      if (res.sent > 0) {
        toast(`Sent DM to ${name}`);
        onClose();
      } else {
        const reason = res.failed[0]?.error ?? "Could not reach user on Telegram";
        toast(`Failed to DM ${name}: ${reason}`, "error");
      }
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : "Failed to send DM", "error");
    } finally {
      setSending(false);
    }
  }

  return (
    <Modal title={`Message ${name}`} onClose={onClose}>
      <form onSubmit={handleSend} className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <span className="rounded border border-border bg-surface2 px-2 py-0.5 font-mono">
            ID: {telegramId}
          </span>
          {contextLabel && (
            <span className="rounded border border-accent/30 bg-accent/10 px-2 py-0.5 text-accent">
              {contextLabel}
            </span>
          )}
        </div>

        <div className="space-y-1.5">
          <p className="text-[11px] font-medium uppercase tracking-wider text-muted">Quick replies</p>
          <div className="flex flex-wrap gap-1.5">
            {presets.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setMessage(p)}
                className="rounded-lg border border-border bg-surface2 px-2.5 py-1 text-left text-xs text-muted transition-colors hover:border-accent/40 hover:text-white"
              >
                {p}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label htmlFor="quick-dm-text" className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-muted">
            Telegram Message
          </label>
          <textarea
            id="quick-dm-text"
            rows={4}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={`Write a message to ${name}...`}
            autoFocus
            className="w-full resize-y rounded-lg border border-border bg-bg px-3 py-2 text-sm text-white placeholder-muted focus:border-accent focus:outline-none"
          />
          <p className="mt-1 text-right text-[11px] text-muted">{message.length} chars</p>
        </div>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-border bg-surface2 px-4 py-2 text-sm text-white transition-colors hover:bg-border"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!message.trim() || sending}
            className="flex items-center gap-2 rounded-lg bg-accent-dark px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-deep disabled:opacity-50"
          >
            {sending ? <Spinner size="sm" /> : <Send size={14} />}
            Send DM
          </button>
        </div>
      </form>
    </Modal>
  );
}
