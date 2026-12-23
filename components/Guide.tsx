'use client';
import {ActionIcon} from './ActionIcon';

import { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Bot,
  Loader2,
  RotateCcw,
  Send,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { collection, doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';
import { usePopup } from '@/components/PopupProvider';
import {
  hasSensitiveData,
  runDeterministicAssistant,
  type AssistantAgentReply,
  type AssistantDraftAction,
  type AssistantHistoryItem,
} from '@/lib/assistant-engine';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  promptAsked?: string;
  replyData?: AssistantAgentReply;
  failed?: boolean;
}

const STARTER_PROMPTS = [
  'How much do I earn on a ₹500 task?',
  'How much does a 3 day ad cost with GST?',
  'I want to find work, not post a task',
  'How do I find a Python tutor?',
  'My payment is pending, should I pay again?',
];

const MODE_BADGE_MAP: Record<
  AssistantDraftAction['mode'],
  { label: string; badgeClass: string }
> = {
  post_task: { label: 'TASK', badgeClass: 'bg-[#D6F64A] text-[#191522] border border-[#191522]' },
  offer_tutoring: { label: 'LEARN • TEACH', badgeClass: 'bg-[#75D5FF] text-[#191522] border border-[#191522]' },
  request_learn: { label: 'LEARN • REQUEST', badgeClass: 'bg-[#75D5FF] text-[#191522] border border-[#191522]' },
  offer_skills: { label: 'PARTNER • SKILLS', badgeClass: 'bg-[#FF91C8] text-[#191522] border border-[#191522]' },
  find_partner: { label: 'PARTNER • TEAM', badgeClass: 'bg-[#FF91C8] text-[#191522] border border-[#191522]' },
  create_ad: { label: 'ADS CAMPAIGN', badgeClass: 'bg-[#FF8500] text-[#191522] border border-[#191522]' },
};

let chatMessageSeq = 0;
function createChatMessageId(prefix: 'u' | 'a'): string {
  chatMessageSeq += 1;
  return `${prefix}_${chatMessageSeq}`;
}

export function Guide({
  go,
  floating = false,
  openExternal,
  onOpenChange,
  desktopOnlyFloating = false,
}: {
  go: (label: string, draft: string | AssistantDraftAction) => void;
  floating?: boolean;
  openExternal?: boolean;
  onOpenChange?: (next: boolean) => void;
  desktopOnlyFloating?: boolean;
}) {
  const prefersReducedMotion = useReducedMotion();
  const { alert } = usePopup();
  const [internalOpen, setInternalOpen] = useState(false);
  const open = openExternal ?? internalOpen;

  const [q, setQ] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [ticketsByMsg, setTicketsByMsg] = useState<Record<string, string>>({});
  const [escalatingId, setEscalatingId] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);

  const setOpen = (next: boolean) => {
    if (!next && abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
      requestSeqRef.current += 1;
      setBusy(false);
    }
    setInternalOpen(next);
    onOpenChange?.(next);
  };

  useEffect(() => {
    if (!open) return;
    endRef.current?.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth' });
  }, [open, messages.length, busy, prefersReducedMotion]);

  async function escalate(msgId: string, questionText: string) {
    if (escalatingId || ticketsByMsg[msgId]) return;
    const cleanPrompt = questionText.trim();
    if (!cleanPrompt) return;
    const u = auth.currentUser;
    if (!u?.emailVerified) {
      await alert({
        title: 'Verification Needed',
        message: 'Sign in with a verified student email to send a support ticket to Admin.',
        tone: 'warning',
      });
      return;
    }
    if (hasSensitiveData(cleanPrompt) || /\b\d{4,}\b/.test(cleanPrompt)) {
      await alert({
        title: 'Remove Sensitive Details',
        message:
          'Remove OTPs, PINs, passwords, or long numbers before sending this question to Admin.',
        tone: 'error',
      });
      return;
    }
    setEscalatingId(msgId);
    try {
      const ticketRef = doc(collection(db, 'supportTickets'));
      const ticketId = `OUT-${ticketRef.id.slice(0, 8).toUpperCase()}`;
      const batch = writeBatch(db);
      batch.set(ticketRef, {
        ticketId,
        userId: u.uid,
        subject: cleanPrompt.slice(0, 120),
        message: cleanPrompt.slice(0, 500),
        source: 'ask_outs11_assistant',
        status: 'open',
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      setTicketsByMsg((prev) => ({ ...prev, [msgId]: ticketId }));
    } catch {
      await alert({
        title: 'Could Not Send Ticket',
        message: 'Please try again or open Contact Support.',
        tone: 'error',
      });
    } finally {
      setEscalatingId('');
    }
  }

  async function sendPrompt(rawText: string) {
    const prompt = rawText.trim();
    if (!prompt || busy) return;

    if (hasSensitiveData(prompt)) {
      const userId = createChatMessageId('u');
      const assistantId = createChatMessageId('a');
      setMessages((prev) => [
        ...prev,
        { id: userId, role: 'user', text: prompt },
        {
          id: assistantId,
          role: 'assistant',
          text: 'Do not share OTPs, PINs, passwords, or long card/ID numbers in chat. Please remove sensitive details and ask again.',
          failed: true,
        },
      ]);
      setQ('');
      return;
    }

    const local = runDeterministicAssistant(prompt, []);
    if (local.intent === 'post_task' && local.draftAction?.actionLabel === 'Review task') {
      setQ('');
      setOpen(false);
      go(local.draftAction.actionLabel, local.draftAction);
      return;
    }
    const seq = ++requestSeqRef.current;
    const history: AssistantHistoryItem[] = messages
      .filter((m) => !m.failed)
      .slice(-4)
      .map((m) => ({ role: m.role, text: m.text.slice(0, 260) }));

    const userMsgId = createChatMessageId('u');
    setMessages((prev) => [...prev, { id: userMsgId, role: 'user', text: prompt }]);
    setQ('');
    setBusy(true);

    const controller = new AbortController();
    abortRef.current = controller;
    const timer = window.setTimeout(() => controller.abort(), 12000);

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const u = auth.currentUser;
      if (u) {
        const token = await u.getIdToken().catch(() => '');
        if (token) headers.Authorization = `Bearer ${token}`;
      }

      const res = await fetch('/api/ai/agent', {
        method: 'POST',
        headers,
        body: JSON.stringify({ prompt, history }),
        signal: controller.signal,
      });

      if (seq !== requestSeqRef.current) return;

      if (!res.ok) {
        const errPayload = (await res.json().catch(() => ({}))) as { message?: string };
        const fallback = runDeterministicAssistant(prompt, history);
        setMessages((prev) => [
          ...prev,
          {
            id: createChatMessageId('a'),
            role: 'assistant',
            text: errPayload.message || fallback.reply,
            promptAsked: prompt,
            replyData: fallback,
            failed: res.status === 400,
          },
        ]);
        return;
      }

      const data = (await res.json()) as AssistantAgentReply;
      setMessages((prev) => [
        ...prev,
        {
          id: createChatMessageId('a'),
          role: 'assistant',
          text: data.reply,
          promptAsked: prompt,
          replyData: data,
        },
      ]);
    } catch {
      if (seq !== requestSeqRef.current) return;
      const fallback = runDeterministicAssistant(prompt, history);
      setMessages((prev) => [
        ...prev,
        {
          id: createChatMessageId('a'),
          role: 'assistant',
          text: fallback.reply,
          promptAsked: prompt,
          replyData: fallback,
        },
      ]);
    } finally {
      window.clearTimeout(timer);
      if (seq === requestSeqRef.current) {
        abortRef.current = null;
        setBusy(false);
      }
    }
  }

  return (
    <>
      {floating && (
        <motion.button
          type="button"
          whileHover={prefersReducedMotion ? undefined : { scale: 1.04 }}
          whileTap={prefersReducedMotion ? undefined : { scale: 0.96 }}
          onClick={() => setOpen(true)}
          aria-label="Open Ask OUTS11 Assistant"
          className={`${
            desktopOnlyFloating ? 'hidden lg:inline-flex' : 'inline-flex'
          } fixed bottom-20 right-4 lg:bottom-6 lg:right-6 z-40 min-h-[46px] px-4 rounded-full bg-[#6025E8] hover:bg-[#4F1CC4] text-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] items-center gap-2 font-extrabold text-xs cursor-pointer transition-colors`}
        >
          <Sparkles className="w-4 h-4 shrink-0 text-[#D6F64A]" aria-hidden="true" />
          <span>Ask OUTS11</span>
        </motion.button>
      )}

      {open && (
        <div
          className="fixed inset-0 z-50 bg-[#191522]/55 backdrop-blur-xs flex items-end sm:items-center justify-end p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Ask OUTS11 Assistant"
          onClick={() => setOpen(false)}
        >
          <section
            className="w-full sm:max-w-md h-[88dvh] sm:h-[640px] max-h-[92dvh] bg-[#FFF9EE] border-2 border-[#191522] rounded-t-3xl sm:rounded-3xl shadow-[6px_6px_0_#191522] flex flex-col overflow-hidden text-[#191522]"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="px-4 py-3.5 bg-[#EDE2FF] border-b-2 border-[#191522] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#6025E8] border-2 border-[#191522] text-white shadow-[2px_2px_0_#191522] grid place-items-center shrink-0">
                  <Bot className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-sm font-extrabold text-[#191522] truncate">
                    Ask OUTS11
                  </h2>
                  <p className="text-[11px] font-semibold text-[#191522]/70 truncate">
                    Platform guide • Replies in English
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setMessages([]);
                      setTicketsByMsg({});
                    }}
                    aria-label="Start new conversation"
                    className="min-w-[36px] min-h-[36px] rounded-xl bg-white border-2 border-[#191522] text-[#191522] hover:bg-[#D6F64A] grid place-items-center cursor-pointer transition-colors"
                  >
                    <RotateCcw className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close Ask OUTS11"
                  className="min-w-[36px] min-h-[36px] rounded-xl bg-white border-2 border-[#191522] text-[#191522] hover:bg-[#FF91C8] grid place-items-center cursor-pointer transition-colors"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </header>

            <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
              {messages.length === 0 ? (
                <div className="flex flex-col gap-4 my-auto">
                  <div className="p-4 rounded-2xl bg-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] flex flex-col gap-1.5">
                    <p className="text-sm font-extrabold text-[#191522]">
                      How can I help you on OUTS11?
                    </p>
                    <p className="text-xs font-medium text-[#191522]/75 leading-relaxed">
                      Ask about tasks, tutoring, partner projects, fees, ad pricing, payments, Trash recovery, or safety. You can type in English, Marathi, Hindi, or Hinglish — I always reply in simple English.
                    </p>
                  </div>
                  <div className="flex flex-col gap-2">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#6025E8]">
                      Quick questions
                    </span>
                    {STARTER_PROMPTS.map((sp) => (
                      <button
                        key={sp}
                        type="button"
                        onClick={() => void sendPrompt(sp)}
                        className="text-left min-h-[42px] px-3.5 py-2.5 rounded-xl bg-white border-2 border-[#191522] shadow-[2px_2px_0_#191522] hover:bg-[#EDE2FF] hover:-translate-y-0.5 text-xs font-bold text-[#191522] transition-all cursor-pointer"
                      >
                        {sp}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((msg) => {
                  if (msg.role === 'user') {
                    return (
                      <div
                        key={msg.id}
                        className="self-end max-w-[85%] px-3.5 py-2.5 rounded-2xl rounded-tr-sm bg-[#6025E8] text-white border-2 border-[#191522] shadow-[2px_2px_0_#191522] text-xs font-semibold leading-relaxed"
                      >
                        {msg.text}
                      </div>
                    );
                  }

                  const draft = msg.replyData?.draftAction;
                  const navActions = msg.replyData?.navActions || [];
                  const ticket = ticketsByMsg[msg.id] || '';
                  const escalating = escalatingId === msg.id;

                  return (
                    <div key={msg.id} className="self-start max-w-[92%] flex flex-col gap-2">
                      <div
                        className={`px-3.5 py-3 rounded-2xl rounded-tl-sm border-2 text-xs leading-relaxed ${
                          msg.failed
                            ? 'bg-[#FEE2E2] border-[#DC2626] text-[#991B1B] font-semibold'
                            : 'bg-white border-[#191522] shadow-[2px_2px_0_#191522] text-[#191522] font-medium'
                        }`}
                      >
                        <p className="whitespace-pre-line">{msg.text}</p>
                        {msg.replyData?.aiPowered && (
                          <span className="inline-block mt-1.5 text-[10px] font-bold text-[#6025E8]">
                            Assisted answer
                          </span>
                        )}
                      </div>

                      {draft && (
                        <div className="p-3.5 rounded-2xl bg-[#EDE2FF] border-2 border-[#191522] shadow-[3px_3px_0_#191522] flex flex-col gap-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold ${MODE_BADGE_MAP[draft.mode].badgeClass}`}
                            >
                              {MODE_BADGE_MAP[draft.mode].label}
                            </span>
                            {draft.paymentRequiredBeforePublish && (
                              <span className="text-[10px] font-bold text-[#92400E] bg-[#FEF3C7] border border-[#D97706] px-2 py-0.5 rounded-md inline-flex items-center gap-1">
                                <ShieldAlert className="w-3 h-3" aria-hidden="true" />
                                Test checkout required · Private preview
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-extrabold text-[#191522]">{draft.title}</p>
                          <p className="text-[11px] font-medium text-[#191522]/75">{draft.feeSummary}</p>
                          <button
                            type="button"
                            onClick={() => {
                              setOpen(false);
                              go(draft.actionLabel, draft);
                            }}
                            className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#6025E8] hover:bg-[#4F1CC4] text-white border-2 border-[#191522] shadow-[2px_2px_0_#191522] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                          >
                            <span>{draft.actionLabel}</span>
                            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      )}

                      {navActions.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {navActions.map((nav) => (
                            <button
                              type="button"
                              key={`${nav.target}_${nav.label}`}
                              onClick={() => {
                                setOpen(false);
                                go(nav.target, msg.promptAsked || nav.target);
                              }}
                              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-white border-2 border-[#191522] hover:bg-[#D6F64A] text-[#191522] text-xs font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                            >
                              <span>{nav.label}</span>
                              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          ))}
                        </div>
                      )}

                      {(msg.replyData?.canEscalateToAdmin || msg.replyData?.showSupportOptions) &&
                        msg.promptAsked && (
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={escalating || Boolean(ticket)}
                              onClick={() => void escalate(msg.id, msg.promptAsked || '')}
                              className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-[#FF8500] text-[#191522] border-2 border-[#191522] shadow-[2px_2px_0_#191522] text-xs font-extrabold cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5"
                            >
                              {escalating && (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                              )}
                              <span>
                                {escalating
                                  ? 'Sending...'
                                  : ticket
                                    ? `Sent (${ticket})`
                                    : 'Send to Admin'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => inputRef.current?.focus()}
                              className="min-h-[36px] px-3 py-1.5 rounded-xl bg-white border-2 border-[#191522] text-[#191522] hover:bg-[#EDE2FF] text-xs font-bold cursor-pointer"
                            ><ActionIcon label={"Ask Another Question"}/>
                              Ask Another Question
                            </button>
                            {ticket && (
                              <p className="w-full text-[11px] font-bold text-[#16A34A]">
                                Ticket {ticket} saved. Track replies in Contact Support.
                              </p>
                            )}
                          </div>
                        )}

                      {msg.failed && msg.promptAsked && (
                        <button
                          type="button"
                          onClick={() => void sendPrompt(msg.promptAsked || '')}
                          className="self-start min-h-[34px] px-3 rounded-lg bg-white border-2 border-[#191522] text-[#191522] text-xs font-bold cursor-pointer hover:bg-[#EDE2FF]"
                        ><ActionIcon label={"Retry"}/>
                          Retry
                        </button>
                      )}
                    </div>
                  );
                })
              )}

              {busy && (
                <div className="flex items-center gap-2 text-xs font-bold text-[#191522] px-3 py-2 rounded-xl bg-white border-2 border-[#191522] w-fit">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#6025E8]" aria-hidden="true" />
                  <span>Thinking...</span>
                </div>
              )}

              <div ref={endRef} />
            </div>

            <form
              className="p-3.5 bg-[#EDE2FF] border-t-2 border-[#191522] flex gap-2 shrink-0"
              onSubmit={(e) => {
                e.preventDefault();
                void sendPrompt(q);
              }}
            >
              <input
                ref={inputRef}
                aria-label="Ask about OUTS11"
                className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-white border-2 border-[#191522] text-sm font-medium text-[#191522] placeholder:text-[#191522]/45 focus:outline-none focus:ring-2 focus:ring-[#6025E8]"
                value={q}
                maxLength={500}
                disabled={busy}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Ask a question about OUTS11..."
              />
              <button
                type="submit"
                disabled={busy || !q.trim()}
                aria-label="Send question"
                className="min-w-[44px] min-h-[44px] rounded-xl bg-[#6025E8] text-white border-2 border-[#191522] shadow-[2px_2px_0_#191522] hover:bg-[#4F1CC4] grid place-items-center cursor-pointer disabled:opacity-50 transition-colors"
              >
                {busy ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
              </button>
            </form>
          </section>
        </div>
      )}
    </>
  );
}
