'use client';

import React, { createContext, useCallback, useContext, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, Trash2, X } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';

export type PopupTone = 'error' | 'warning' | 'info' | 'success';

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
}

export interface AlertOptions {
  title: string;
  message: string;
  tone?: PopupTone;
  buttonLabel?: string;
}

interface PopupContextValue {
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
  alert: (opts: AlertOptions) => Promise<void>;
  notify: (message: string, tone?: PopupTone) => void;
  toast: (message: string, tone?: PopupTone) => void;
}

const PopupContext = createContext<PopupContextValue | null>(null);

const ERROR_PATTERN =
  /\b(error|failed|fail|unavailable|could not|unable|denied|invalid|blocked|missing|exceeds|sign in first|verify your email|please enter|please sign|must|not allowed|rejected|expired|cannot|needs attention|still pending)\b/i;

export function usePopup(): PopupContextValue {
  const ctx = useContext(PopupContext);
  if (ctx) return ctx;
  return {
    confirm: async () => true,
    alert: async () => {},
    notify: () => {},
    toast: () => {},
  };
}

export function PopupProvider({ children }: { children: React.ReactNode }) {
  const prefersReducedMotion = useReducedMotion();

  const [confirmState, setConfirmState] = useState<{
    opts: ConfirmOptions;
    resolve: (ok: boolean) => void;
  } | null>(null);

  const [alertState, setAlertState] = useState<{
    opts: AlertOptions;
    resolve: () => void;
  } | null>(null);

  const [toast, setToast] = useState<{
    id: number;
    message: string;
    tone: PopupTone;
  } | null>(null);

  const confirm = useCallback((opts: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      setConfirmState((prev) => {
        if (prev) prev.resolve(false);
        return { opts, resolve };
      });
    });
  }, []);

  const alert = useCallback((opts: AlertOptions) => {
    return new Promise<void>((resolve) => {
      setAlertState((prev) => {
        if (prev) prev.resolve();
        return { opts, resolve };
      });
    });
  }, []);

  const notify = useCallback(
    (message: string, explicitTone?: PopupTone) => {
      const clean = message.trim();
      if (!clean) return;
      const inferredTone: PopupTone =
        explicitTone ?? (ERROR_PATTERN.test(clean) ? 'error' : 'success');

      if (inferredTone === 'error' || inferredTone === 'warning') {
        void alert({
          title: inferredTone === 'warning' ? 'Heads up' : 'Action needed',
          message: clean,
          tone: inferredTone,
        });
        return;
      }

      const id = Date.now();
      setToast({ id, message: clean, tone: inferredTone });
      setTimeout(() => {
        setToast((prev) => (prev?.id === id ? null : prev));
      }, 3000);
    },
    [alert]
  );

  const closeConfirm = (accepted: boolean) => {
    setConfirmState((prev) => {
      if (prev) prev.resolve(accepted);
      return null;
    });
  };

  const closeAlert = () => {
    setAlertState((prev) => {
      if (prev) prev.resolve();
      return null;
    });
  };

  return (
    <PopupContext.Provider value={{ confirm, alert, notify, toast: notify }}>
      {children}

      {/* Lightweight Top-Center Success Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.id}
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -10, scale: 0.96 }}
            transition={{ duration: 0.18 }}
            role="status"
            className="fixed top-5 left-1/2 -translate-x-1/2 z-[115] px-4 py-2.5 rounded-full bg-[#D6F64A] border-2 border-[#191522] text-[#191522] shadow-[4px_4px_0_#191522] font-extrabold text-xs flex items-center gap-2 max-w-[92vw]"
          >
            <CheckCircle2 className="w-4 h-4 text-[#191522] shrink-0" aria-hidden="true" />
            <span className="truncate">{toast.message}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Centered Error / Alert Popup */}
      <AnimatePresence>
        {alertState && (
          <motion.div
            key="alert-overlay"
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0 }}
            className="fixed inset-0 z-[120] bg-[#191522]/55 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={closeAlert}
            onKeyDown={(e) => {
              if (e.key === 'Escape') closeAlert();
            }}
          >
            <motion.section
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="outs11-alert-title"
              aria-describedby="outs11-alert-msg"
              initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, scale: 0.92, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 8 }}
              transition={{ type: 'spring', damping: 24, stiffness: 320 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-3xl bg-[#FFF9EE] border-2 border-[#191522] p-5 sm:p-6 text-[#191522] shadow-[6px_6px_0_#191522] flex flex-col gap-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span
                    className={`w-10 h-10 rounded-2xl border-2 border-[#191522] grid place-items-center shrink-0 ${
                      alertState.opts.tone === 'warning'
                        ? 'bg-[#FF8500] text-[#191522]'
                        : alertState.opts.tone === 'success'
                          ? 'bg-[#D6F64A] text-[#191522]'
                          : alertState.opts.tone === 'info'
                            ? 'bg-[#75D5FF] text-[#191522]'
                            : 'bg-[#DC2626] text-white'
                    }`}
                  >
                    {alertState.opts.tone === 'success' ? (
                      <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                    ) : alertState.opts.tone === 'info' ? (
                      <Info className="w-5 h-5" aria-hidden="true" />
                    ) : (
                      <AlertCircle className="w-5 h-5" aria-hidden="true" />
                    )}
                  </span>
                  <h3
                    id="outs11-alert-title"
                    className="font-display text-lg font-extrabold text-[#191522]"
                  >
                    {alertState.opts.title}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={closeAlert}
                  aria-label="Close popup"
                  className="min-w-[36px] min-h-[36px] rounded-full bg-white border-2 border-[#191522] hover:bg-[#EDE2FF] text-[#191522] grid place-items-center cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <p
                id="outs11-alert-msg"
                className="text-sm text-[#191522]/85 leading-relaxed break-words"
              >
                {alertState.opts.message}
              </p>

              <div className="flex justify-end">
                <button
                  type="button"
                  autoFocus
                  onClick={closeAlert}
                  className="min-h-[42px] px-5 py-2 rounded-full bg-[#6025E8] text-white border-2 border-[#191522] shadow-[2px_2px_0_#191522] text-xs font-extrabold cursor-pointer hover:bg-[#4F1CC4] transition-all"
                >
                  {alertState.opts.buttonLabel || 'Got it'}
                </button>
              </div>
            </motion.section>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Centered Confirmation Popup */}
      <AnimatePresence>
        {confirmState && (
          <motion.div
            key="confirm-overlay"
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0 }}
            className="fixed inset-0 z-[120] bg-[#191522]/55 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => closeConfirm(false)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') closeConfirm(false);
            }}
          >
            <motion.section
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="outs11-confirm-title"
              aria-describedby="outs11-confirm-msg"
              initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, scale: 0.92, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 8 }}
              transition={{ type: 'spring', damping: 24, stiffness: 320 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-3xl bg-[#FFF9EE] border-2 border-[#191522] p-5 sm:p-6 text-[#191522] shadow-[6px_6px_0_#191522] flex flex-col gap-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span
                    className={`w-10 h-10 rounded-2xl border-2 border-[#191522] grid place-items-center shrink-0 ${
                      confirmState.opts.tone === 'primary'
                        ? 'bg-[#EDE2FF] text-[#6025E8]'
                        : 'bg-[#DC2626] text-white'
                    }`}
                  >
                    {confirmState.opts.tone === 'primary' ? (
                      <Info className="w-5 h-5" aria-hidden="true" />
                    ) : (
                      <Trash2 className="w-5 h-5" aria-hidden="true" />
                    )}
                  </span>
                  <h3
                    id="outs11-confirm-title"
                    className="font-display text-lg font-extrabold text-[#191522]"
                  >
                    {confirmState.opts.title}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => closeConfirm(false)}
                  aria-label="Cancel"
                  className="min-w-[36px] min-h-[36px] rounded-full bg-white border-2 border-[#191522] hover:bg-[#EDE2FF] text-[#191522] grid place-items-center cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <p
                id="outs11-confirm-msg"
                className="text-sm text-[#191522]/85 leading-relaxed break-words"
              >
                {confirmState.opts.message}
              </p>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => closeConfirm(false)}
                  className="min-h-[42px] px-4 py-2 rounded-full bg-white border-2 border-[#191522] text-[#191522] text-xs font-extrabold cursor-pointer hover:bg-[#EDE2FF]"
                >
                  {confirmState.opts.cancelLabel || 'Cancel'}
                </button>
                <button
                  type="button"
                  autoFocus
                  onClick={() => closeConfirm(true)}
                  className={`min-h-[42px] px-5 py-2 rounded-full border-2 border-[#191522] shadow-[2px_2px_0_#191522] text-xs font-extrabold cursor-pointer transition-all ${
                    confirmState.opts.tone === 'primary'
                      ? 'bg-[#6025E8] text-white hover:bg-[#4F1CC4]'
                      : 'bg-[#DC2626] text-white hover:bg-[#B91C1C]'
                  }`}
                >
                  {confirmState.opts.confirmLabel || 'Confirm'}
                </button>
              </div>
            </motion.section>
          </motion.div>
        )}
      </AnimatePresence>
    </PopupContext.Provider>
  );
}
