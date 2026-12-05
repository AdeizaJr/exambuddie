import React, { createContext, useCallback, useContext, useRef, useState } from "react";
import { CheckCircle2, AlertCircle, Info, X } from "lucide-react";
import Modal from "./Modal";

export type ToastType = "success" | "error" | "info";

interface ToastItem {
  id: number;
  message: string;
  type: ToastType;
}

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

interface ToastContextValue {
  toast: (message: string, type?: ToastType) => void;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const [pendingConfirm, setPendingConfirm] = useState<{
    options: ConfirmOptions;
    resolve: (ok: boolean) => void;
  } | null>(null);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback(
    (message: string, type: ToastType = "success") => {
      const id = nextId.current++;
      setToasts((prev) => [...prev.slice(-3), { id, message, type }]);
      setTimeout(() => dismiss(id), 4000);
    },
    [dismiss]
  );

  const confirm = useCallback((options: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      setPendingConfirm({ options, resolve });
    });
  }, []);

  function settleConfirm(ok: boolean) {
    if (!pendingConfirm) return;
    pendingConfirm.resolve(ok);
    setPendingConfirm(null);
  }

  return (
    <ToastContext.Provider value={{ toast, confirm }}>
      {children}

      {/* Toast stack */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="pointer-events-none fixed bottom-5 right-5 z-[60] flex max-w-sm flex-col gap-2"
        >
          {toasts.map((t) => {
            const tone =
              t.type === "error"
                ? "border-red-500/40 bg-red-950/95 text-red-100"
                : t.type === "info"
                  ? "border-accent/40 bg-surface text-white"
                  : "border-success/40 bg-emerald-950/95 text-emerald-100";
            const Icon = t.type === "error" ? AlertCircle : t.type === "info" ? Info : CheckCircle2;
            const iconTone =
              t.type === "error" ? "text-red-400" : t.type === "info" ? "text-accent" : "text-success-light";
            return (
              <div
                key={t.id}
                data-keep-white={t.type !== "info" ? "" : undefined}
                className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-sm shadow-xl backdrop-blur ${tone}`}
              >
                <Icon size={16} className={`mt-0.5 shrink-0 ${iconTone}`} />
                <span className="flex-1 leading-snug">{t.message}</span>
                <button
                  onClick={() => dismiss(t.id)}
                  aria-label="Dismiss notification"
                  className="shrink-0 opacity-60 transition-opacity hover:opacity-100"
                >
                  <X size={14} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Confirm modal */}
      {pendingConfirm && (
        <Modal title={pendingConfirm.options.title} onClose={() => settleConfirm(false)}>
          <div className="space-y-5">
            <p className="text-sm leading-relaxed text-muted">{pendingConfirm.options.message}</p>
            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => settleConfirm(false)}
                className="rounded-lg border border-border bg-surface2 px-4 py-2 text-sm text-white transition-colors hover:bg-border"
              >
                {pendingConfirm.options.cancelLabel ?? "Cancel"}
              </button>
              <button
                type="button"
                onClick={() => settleConfirm(true)}
                className={`rounded-lg px-4 py-2 text-sm font-medium text-white transition-colors ${
                  pendingConfirm.options.danger
                    ? "bg-red-600 hover:bg-red-500"
                    : "bg-accent-dark hover:bg-accent-deep"
                }`}
              >
                {pendingConfirm.options.confirmLabel ?? "Confirm"}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}
