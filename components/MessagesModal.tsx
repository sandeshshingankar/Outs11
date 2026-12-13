'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Ban,
  Flag,
  Loader2,
  MessageSquare,
  Paperclip,
  Send,
  Video,
  X,
} from 'lucide-react';
import {
  addDoc,
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { handleFirestoreError, OperationType } from '@/lib/firestore-errors';
import { useFirebase } from '@/components/FirebaseProvider';
import { AttachmentGallery } from '@/components/AttachmentGallery';
import { MediaUploader } from '@/components/MediaUploader';
import { markAttachmentsAttached, UploadedAttachment } from '@/lib/media-client';

export interface ConversationRecord {
  id: string;
  participantIds: string[];
  participantNames: string[];
  listingId?: string;
  transactionId?: string;
  title: string;
  lastMessageText: string;
  blockedBy: string[];
}

export interface ChatMessageRecord {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  attachments: UploadedAttachment[];
}

interface MessagesModalProps {
  open: boolean;
  initialConversationId?: string | null;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export function MessagesModal({
  open,
  initialConversationId,
  onClose,
  onToast,
}: MessagesModalProps) {
  const { user, firstName, toggleBlockUser, signInGoogle } = useFirebase();

  const [conversations, setConversations] = useState<ConversationRecord[]>([]);
  const [activeConv, setActiveConv] = useState<ConversationRecord | null>(null);
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [loadingConvs, setLoadingConvs] = useState(false);

  const [text, setText] = useState('');
  const [showAttachDrawer, setShowAttachDrawer] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState<UploadedAttachment[]>([]);
  const [sending, setSending] = useState(false);

  const [reportTargetOpen, setReportTargetOpen] = useState(false);
  const [reportReason, setReportReason] = useState<'Harassment' | 'Spam' | 'Copyright'>('Harassment');
  const [reportDetails, setReportDetails] = useState('');
  const [showVideoInfo, setShowVideoInfo] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open || !user) return;
    let active = true;
    const uid = user.uid.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);

    const loadConvs = async () => {
      setLoadingConvs(true);
      try {
        const snap = await getDocs(
          query(
            collection(db, 'conversations'),
            where('participantIds', 'array-contains', uid),
            limit(25)
          )
        );
        if (!active) return;
        const rows: ConversationRecord[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            participantIds: data.participantIds || [],
            participantNames: data.participantNames || [],
            listingId: data.listingId,
            transactionId: data.transactionId,
            title: data.title || 'Campus Conversation',
            lastMessageText: data.lastMessageText || '',
            blockedBy: data.blockedBy || [],
          };
        });
        setConversations(rows);
        if (initialConversationId) {
          const matched = rows.find((r) => r.id === initialConversationId);
          setActiveConv(matched || rows[0] || null);
        } else {
          setActiveConv((prev) => (prev ? rows.find((r) => r.id === prev.id) || rows[0] || null : rows[0] || null));
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'conversations');
      } finally {
        if (active) setLoadingConvs(false);
      }
    };
    void loadConvs();
    return () => {
      active = false;
    };
  }, [open, user, initialConversationId]);

  useEffect(() => {
    if (!open || !user || !activeConv) return;
    let active = true;
    const loadMsgs = async () => {
      try {
        const snap = await getDocs(
          query(
            collection(db, 'conversations', activeConv.id, 'messages'),
            orderBy('createdAt', 'asc'),
            limit(80)
          )
        );
        if (!active) return;
        setMessages(
          snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              senderId: data.senderId,
              senderName: data.senderName,
              text: data.text || '',
              attachments: Array.isArray(data.attachments) ? data.attachments : [],
            };
          })
        );
        setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
      } catch (err) {
        handleFirestoreError(
          err,
          OperationType.LIST,
          `conversations/${activeConv.id}/messages`
        );
      }
    };
    void loadMsgs();
    return () => {
      active = false;
    };
  }, [open, user, activeConv]);

  if (!open) return null;

  const isBlocked =
    activeConv && user
      ? (activeConv.blockedBy || []).length > 0
      : false;

  const otherUserId =
    activeConv && user
      ? activeConv.participantIds.find((id) => id !== user.uid) || ''
      : '';

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !activeConv) return;
    if (isBlocked) {
      onToast('Messaging is blocked in this conversation.');
      return;
    }
    const cleanText = text.trim().slice(0, 1500);
    if (!cleanText && pendingAttachments.length === 0) return;

    setSending(true);
    try {
      const uid = user.uid.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
      const cleanAttachments = pendingAttachments.slice(0, 5);
      const msgRef = await addDoc(collection(db, 'conversations', activeConv.id, 'messages'), {
        senderId: uid,
        senderName: (firstName || 'Student').slice(0, 60),
        text: cleanText,
        attachments: cleanAttachments,
        createdAt: serverTimestamp(),
      });

      const summary = cleanText || `Sent ${cleanAttachments.length} attachment(s)`;
      await updateDoc(doc(db, 'conversations', activeConv.id), {
        lastMessageText: summary.slice(0, 300),
        updatedAt: serverTimestamp(),
      });

      if (cleanAttachments.length > 0) {
        const idToken = await user.getIdToken();
        await markAttachmentsAttached(
          cleanAttachments,
          idToken,
          activeConv.id,
          activeConv.participantIds
        );
      }

      setMessages((prev) => [
        ...prev,
        {
          id: msgRef.id,
          senderId: uid,
          senderName: firstName || 'Student',
          text: cleanText,
          attachments: cleanAttachments,
        },
      ]);
      setText('');
      setPendingAttachments([]);
      setShowAttachDrawer(false);
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.CREATE,
        `conversations/${activeConv.id}/messages`
      );
      onToast('Could not send message.');
    } finally {
      setSending(false);
    }
  };

  const handleBlockToggle = async () => {
    if (!user || !activeConv) return;
    const uid = user.uid;
    const currentBlocked = activeConv.blockedBy || [];
    const nextBlocked = currentBlocked.includes(uid)
      ? currentBlocked.filter((id) => id !== uid)
      : [...currentBlocked, uid].slice(0, 2);
    await updateDoc(doc(db, 'conversations', activeConv.id), {
      blockedBy: nextBlocked,
      updatedAt: serverTimestamp(),
    });
    if (otherUserId) {
      await toggleBlockUser(otherUserId);
    }
    const updated = { ...activeConv, blockedBy: nextBlocked };
    setActiveConv(updated);
    setConversations((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    onToast(
      nextBlocked.includes(uid)
        ? 'Participant blocked from messaging you.'
        : 'Participant unblocked.'
    );
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !activeConv || reportDetails.trim().length < 5) return;
    await addDoc(collection(db, 'reports'), {
      reporterId: user.uid,
      targetType: 'user',
      targetId: otherUserId || activeConv.id,
      reason: reportReason,
      details: reportDetails.trim().slice(0, 1000),
      evidenceAttachments: [],
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    setReportTargetOpen(false);
    setReportDetails('');
    onToast('Conversation reported to OUTS11 moderation.');
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-brand-midnight/65 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="rounded-3xl bg-light-surface-container text-light-on-surface border border-light-outline shadow-xl max-w-4xl w-full h-[82vh] overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-light-outline-variant flex items-center justify-between">
          <div className="flex items-center gap-2">
            <MessageSquare className="w-5 h-5 text-brand-purple" aria-hidden="true" />
            <h3 className="font-headline text-lg font-bold">1:1 Campus Messages</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close messages"
            className="p-1.5 rounded-full hover:bg-light-surface cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {!user ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center">
            <p className="text-sm font-bold">
              Sign in with a verified student account to use private 1:1 messaging and attachments.
            </p>
            <button
              type="button"
              onClick={() => signInGoogle().catch(() => {})}
              className="px-5 py-2.5 rounded-full bg-brand-purple text-on-brand-purple text-xs font-bold cursor-pointer"
            >
              Sign in with Google
            </button>
          </div>
        ) : (
          <div className="flex-1 grid grid-cols-1 md:grid-cols-12 min-h-0">
            {/* Conversations List */}
            <aside className="md:col-span-4 border-b md:border-b-0 md:border-r border-light-outline-variant overflow-y-auto p-3 flex flex-col gap-1.5 max-h-40 md:max-h-full">
              {loadingConvs ? (
                <div className="p-4 flex items-center gap-2 text-xs font-bold text-light-on-surface-variant">
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Loading chats...</span>
                </div>
              ) : conversations.length === 0 ? (
                <p className="p-3 text-xs text-light-on-surface-variant">
                  No 1:1 conversations yet. Start a chat from any transaction workspace or accepted
                  application.
                </p>
              ) : (
                conversations.map((conv) => (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => setActiveConv(conv)}
                    className={`p-3 rounded-2xl text-left border transition-colors cursor-pointer ${
                      activeConv?.id === conv.id
                        ? 'bg-brand-lavender border-brand-purple'
                        : 'bg-light-surface border-light-outline-variant hover:border-brand-purple'
                    }`}
                  >
                    <p className="text-xs font-bold truncate">{conv.title}</p>
                    <p className="text-[11px] text-light-on-surface-variant truncate">
                      {conv.participantNames.join(' · ')}
                    </p>
                    {conv.lastMessageText && (
                      <p className="text-[11px] text-light-on-surface mt-1 truncate">
                        {conv.lastMessageText}
                      </p>
                    )}
                  </button>
                ))
              )}
            </aside>

            {/* Thread View */}
            <div className="md:col-span-8 flex flex-col min-h-0">
              {activeConv ? (
                <>
                  <div className="px-4 py-2.5 border-b border-light-outline-variant flex flex-wrap items-center justify-between gap-2 bg-light-surface">
                    <div className="min-w-0">
                      <p className="text-sm font-bold truncate">{activeConv.title}</p>
                      <p className="text-[11px] text-light-on-surface-variant">
                        Participants: {activeConv.participantNames.join(' & ')}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setShowVideoInfo((v) => !v)}
                        className="px-2.5 py-1 rounded-full bg-light-surface-container border border-light-outline text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Video className="w-3 h-3" aria-hidden="true" />
                        <span>Session Call</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setReportTargetOpen((v) => !v)}
                        className="px-2.5 py-1 rounded-full bg-light-surface-container border border-light-outline text-[11px] font-bold text-error inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Flag className="w-3 h-3" aria-hidden="true" />
                        <span>Report</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleBlockToggle()}
                        className="px-2.5 py-1 rounded-full bg-error-soft text-on-error-soft text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Ban className="w-3 h-3" aria-hidden="true" />
                        <span>
                          {(activeConv.blockedBy || []).includes(user.uid) ? 'Unblock' : 'Block'}
                        </span>
                      </button>
                    </div>
                  </div>

                  {showVideoInfo && (
                    <div className="px-4 py-2 bg-warning-soft text-on-warning-soft text-[11px] font-medium border-b border-light-outline-variant">
                      Live built-in WebRTC SFU/TURN relay requires external signaling/TURN server
                      credentials. Coordinate your Google Meet or campus meetup link privately
                      here.
                    </div>
                  )}

                  {reportTargetOpen && (
                    <form
                      onSubmit={handleSubmitReport}
                      className="p-3 bg-error-soft/50 border-b border-error/30 flex flex-wrap items-center gap-2"
                    >
                      <select
                        value={reportReason}
                        onChange={(e) => setReportReason(e.target.value as typeof reportReason)}
                        className="rounded-lg border border-light-outline bg-light-surface px-2 py-1 text-xs font-bold"
                      >
                        <option value="Harassment">Harassment / Abuse</option>
                        <option value="Spam">Spam / Solicitation</option>
                        <option value="Copyright">Copyright / Illegal Content</option>
                      </select>
                      <input
                        type="text"
                        required
                        value={reportDetails}
                        onChange={(e) => setReportDetails(e.target.value)}
                        placeholder="Describe what happened..."
                        className="flex-1 rounded-lg border border-light-outline bg-light-surface px-2.5 py-1 text-xs"
                      />
                      <button
                        type="submit"
                        className="px-3 py-1 rounded-full bg-error text-on-error text-xs font-bold cursor-pointer"
                      >
                        Submit
                      </button>
                    </form>
                  )}

                  {/* Messages Feed */}
                  <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
                    {messages.map((m) => {
                      const mine = m.senderId === user.uid;
                      return (
                        <div
                          key={m.id}
                          className={`max-w-[82%] flex flex-col gap-1.5 rounded-2xl p-3 ${
                            mine
                              ? 'ml-auto bg-brand-purple text-on-brand-purple'
                              : 'mr-auto bg-light-surface border border-light-outline-variant'
                          }`}
                        >
                          <span className="text-[10px] font-bold opacity-80">{m.senderName}</span>
                          {m.text && <p className="text-xs leading-relaxed">{m.text}</p>}
                          {m.attachments && m.attachments.length > 0 && (
                            <div className="text-light-on-surface">
                              <AttachmentGallery
                                attachments={m.attachments}
                                contextId={activeConv.id}
                                compact
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                    <div ref={bottomRef} />
                  </div>

                  {/* Attachment Tray */}
                  {showAttachDrawer && !isBlocked && (
                    <div className="p-3 border-t border-light-outline-variant bg-light-surface max-h-60 overflow-y-auto">
                      <MediaUploader
                        module="chat"
                        attachments={pendingAttachments}
                        onChange={setPendingAttachments}
                        allowedKinds={['image', 'video', 'document', 'archive']}
                        visibility="private"
                        contextId={activeConv.id}
                        authorizedUserIds={activeConv.participantIds}
                        maxFiles={4}
                        compact
                        label="Private Chat Attachments (Participant-Only Access)"
                      />
                    </div>
                  )}

                  {/* Composer */}
                  <form
                    onSubmit={handleSendMessage}
                    className="p-3 border-t border-light-outline-variant flex items-center gap-2 bg-light-surface-container"
                  >
                    <button
                      type="button"
                      disabled={isBlocked}
                      onClick={() => setShowAttachDrawer((v) => !v)}
                      aria-label="Attach files or media"
                      className={`p-2.5 rounded-full border transition-colors cursor-pointer disabled:opacity-40 ${
                        showAttachDrawer || pendingAttachments.length > 0
                          ? 'bg-brand-lavender border-brand-purple text-brand-purple'
                          : 'border-light-outline text-light-on-surface-variant hover:text-brand-purple'
                      }`}
                    >
                      <Paperclip className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <input
                      type="text"
                      disabled={isBlocked}
                      value={text}
                      onChange={(e) => setText(e.target.value)}
                      placeholder={
                        isBlocked
                          ? 'Conversation blocked'
                          : pendingAttachments.length > 0
                            ? `Message (${pendingAttachments.length} attachment ready)...`
                            : 'Type a message...'
                      }
                      className="flex-1 rounded-full border border-light-outline bg-light-surface px-4 py-2 text-xs font-medium focus:border-brand-purple focus:outline-none disabled:opacity-50"
                    />
                    <button
                      type="submit"
                      disabled={
                        sending || isBlocked || (!text.trim() && pendingAttachments.length === 0)
                      }
                      aria-label="Send message"
                      className="p-2.5 rounded-full bg-brand-purple text-on-brand-purple hover:bg-brand-purple-deep cursor-pointer disabled:opacity-50"
                    >
                      {sending ? (
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Send className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </form>
                </>
              ) : (
                <div className="flex-1 flex items-center justify-center p-6 text-xs text-light-on-surface-variant">
                  Select a conversation on the left or open one from an active transaction.
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
