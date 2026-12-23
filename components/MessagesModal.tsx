'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {Ban, Flag, Loader2, MessageSquare, X} from 'lucide-react';
import {LiveThread} from './LiveThread';
import {
  addDoc,
  collection,
  doc,

  limit,
  onSnapshot, writeBatch, Timestamp,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { handleFirestoreError, OperationType } from '@/lib/firestore-errors';
import { useFirebase } from '@/components/FirebaseProvider';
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
  const { user, toggleBlockUser, signInGoogle } = useFirebase();

  const [unread,setUnread]=useState<Record<string,boolean>>({});
  const [conversations, setConversations] = useState<ConversationRecord[]>([]);
  const [activeConv, setActiveConv] = useState<ConversationRecord | null>(null);
  const [loadingConvs, setLoadingConvs] = useState(true);

  const [reportTargetOpen, setReportTargetOpen] = useState(false);
  const [reportTargetType, setReportTargetType] = useState<'user' | 'message'>('user');
  const [reportTargetIdOverride, setReportTargetIdOverride] = useState('');
  const [reportReason, setReportReason] = useState<
    'Harassment' | 'Spam' | 'Misleading' | 'Copyright'
  >('Harassment');
  const [reportDetails, setReportDetails] = useState('');
  useEffect(() => {
    if (!open || !user) return;
    let active = true;
    const uid = user.uid.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);


    const stop = onSnapshot(query(collection(db,'conversations'),where('participantIds','array-contains',uid),limit(60)),snap=>{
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
        rows.sort((a,b)=>Number(snap.docs.find(d=>d.id===b.id)?.data().updatedAt?.toMillis()||0)-Number(snap.docs.find(d=>d.id===a.id)?.data().updatedAt?.toMillis()||0));
        setConversations(rows);
        setActiveConv(prev=>rows.find(r=>r.id===(prev?.id||initialConversationId)) || null);
        setLoadingConvs(false);
    },err=>{setLoadingConvs(false);setActiveConv(null);setConversations([]);handleFirestoreError(err,OperationType.LIST,'conversations')});
    return ()=>{active=false;stop()};
  }, [open, user, initialConversationId]);

  useEffect(()=>{
    if(!open||!user?.emailVerified)return;
    const stops=conversations.filter(c=>!c.blockedBy.length).map(c=>{
      let sweep=()=>{};
      const busy=new Set<string>();
      const off=onSnapshot(collection(db,'conversations',c.id,'receipts'),{includeMetadataChanges:true},snap=>{
        if(snap.metadata.fromCache)return;
        sweep=()=>{
          let fresh=false;
          for(const d of snap.docs){
            const row=d.data();
            if(!(row.sentAt instanceof Timestamp))continue;
            const expired=Date.now()>=row.sentAt.toMillis()+604800000||
              (row.seenAt instanceof Timestamp&&Date.now()>=row.seenAt.toMillis()+86400000);
            if(expired&&!busy.has(d.id)){
              busy.add(d.id);
              const b=writeBatch(db);
              b.delete(d.ref);b.delete(doc(db,'conversations',c.id,'contents',d.id));
              void b.commit().catch(()=>busy.delete(d.id));
            }
            if(!expired&&row.sender!==user.uid&&!row.seenAt)fresh=true;
          }
          setUnread(old=>old[c.id]===fresh?old:{...old,[c.id]:fresh});
        };sweep();
      },()=>{});
      const timer=setInterval(()=>sweep(),30000);
      return ()=>{off();clearInterval(timer)};
    });
    return ()=>stops.forEach(stop=>stop());
  },[conversations,open,user]);
  if (!open) return null;
  const isBlocked =
    activeConv && user
      ? (activeConv.blockedBy || []).length > 0
      : false;

  const otherUserId =
    activeConv && user
      ? activeConv.participantIds.find((id) => id !== user.uid) || ''
      : '';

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
      targetType: reportTargetType,
      targetId: reportTargetIdOverride || otherUserId || activeConv.id,
      reason: reportReason,
      details: reportDetails.trim().slice(0, 1000),
      evidenceAttachments: [],
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    setReportTargetOpen(false);
    setReportTargetType('user');
    setReportTargetIdOverride('');
    setReportDetails('');
    onToast('Report submitted to OUTS11 moderation.');
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#191522]/55 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="rounded-3xl bg-[#FFF9EE] text-[#191522] border-2 border-[#191522] shadow-[6px_6px_0_#191522] max-w-4xl w-full h-[90dvh] overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 bg-[#EDE2FF] border-b-2 border-[#191522] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-[#6025E8] border-2 border-[#191522] text-white grid place-items-center">
              <MessageSquare className="w-4 h-4" aria-hidden="true" />
            </span>
            <h3 className="font-headline text-lg font-extrabold text-[#191522]">Messages</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close messages"
            className="min-w-[38px] min-h-[38px] rounded-xl bg-white border-2 border-[#191522] hover:bg-[#FF91C8] text-[#191522] grid place-items-center cursor-pointer transition-colors"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {!user ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center">
            <p className="text-sm font-bold text-[#191522]">
              Sign in with a verified student account to use private 1:1 messaging and attachments.
            </p>
            <button
              type="button"
              onClick={() => signInGoogle().catch(() => {})}
              className="min-h-[44px] px-5 py-2.5 rounded-full bg-[#6025E8] text-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] text-xs font-extrabold cursor-pointer"
            >
              Sign in with Google
            </button>
          </div>
        ) : (
          <div className="flex-1 grid grid-cols-1 grid-rows-[auto_minmax(0,1fr)] md:grid-rows-1 md:grid-cols-12 min-h-0">
            {/* Conversations List */}
            <aside className="md:col-span-4 border-b-2 md:border-b-0 md:border-r-2 border-[#191522] bg-white overflow-y-auto p-3 flex flex-col gap-2 max-h-28 md:max-h-full">
              {loadingConvs ? (
                <div className="p-4 flex items-center gap-2 text-xs font-bold text-[#191522]/70">
                  <Loader2 className="w-4 h-4 animate-spin text-[#6025E8]" aria-hidden="true" />
                  <span>Loading chats...</span>
                </div>
              ) : conversations.length === 0 ? (
                <p className="p-3 text-xs font-medium text-[#191522]/65">
                  Open an application or order to discuss the work.
                </p>
              ) : (
                conversations.map((conv) => (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => {
                      setReportTargetOpen(false);
                      setReportDetails('');
                      setActiveConv(conv);
                    }}
                    className={`p-3 rounded-2xl text-left border-2 transition-all cursor-pointer ${
                      activeConv?.id === conv.id
                        ? 'bg-[#EDE2FF] border-[#191522] shadow-[2px_2px_0_#6025E8]'
                        : 'bg-[#FFF9EE] border-[#191522]/20 hover:border-[#6025E8]'
                    }`}
                  >
                    <p className="text-xs font-extrabold truncate text-[#191522] flex items-center justify-between gap-1">
                      <span className="truncate">{conv.title}</span>
                      {unread[conv.id] && (
                        <span className="inline-flex items-center gap-1 shrink-0 text-[10px] font-extrabold text-[#6025E8]">
                          <span className="w-2 h-2 rounded-full bg-[#6025E8]" aria-hidden="true" />
                          New
                        </span>
                      )}
                    </p>
                    <p className="text-[11px] font-medium text-[#191522]/65 truncate mt-0.5">
                      {conv.participantNames.join(' · ')}
                    </p>
                  </button>
                ))
              )}
            </aside>

            {/* Thread View */}
            <div className="min-w-0 md:col-span-8 flex flex-col min-h-0">
              {activeConv && activeConv.participantIds.includes(user.uid) ? (
                <>
                  <div className="px-4 py-2.5 border-b-2 border-[#191522] flex flex-wrap items-center justify-between gap-2 bg-white">
                    <div className="min-w-0">
                      <p className="text-sm font-extrabold truncate text-[#191522]">{activeConv.title}</p>
                      <p className="text-[11px] font-medium text-[#191522]/65">
                        Participants: {activeConv.participantNames.join(' & ')}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setReportTargetType('user');
                          setReportTargetIdOverride('');
                          setReportTargetOpen((v) => !v);
                        }}
                        className="px-2.5 py-1 rounded-full bg-[#FEE2E2] border border-[#DC2626] text-[11px] font-bold text-[#991B1B] inline-flex items-center gap-1 cursor-pointer hover:bg-[#FECACA] transition-colors"
                      >
                        <Flag className="w-3 h-3" aria-hidden="true" />
                        <span>Report / Appeal</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handleBlockToggle().catch(() =>
                            onToast('Could not update block settings.')
                          )
                        }
                        className="px-2.5 py-1 rounded-full bg-[#FFF9EE] border-2 border-[#191522] text-[#DC2626] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer hover:bg-[#FEE2E2] transition-colors"
                      >
                        <Ban className="w-3 h-3" aria-hidden="true" />
                        <span>
                          {(activeConv.blockedBy || []).includes(user.uid) ? 'Unblock' : 'Block'}
                        </span>
                      </button>
                    </div>
                  </div>

                  {reportTargetOpen && (
                    <form
                      onSubmit={handleSubmitReport}
                      className="p-3 bg-[#FEE2E2] border-b-2 border-[#DC2626] flex flex-col gap-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-extrabold text-[#991B1B]">
                          {reportTargetType === 'message'
                            ? 'Report specific chat message'
                            : 'Report conversation or submit an appeal'}
                        </span>
                        <div className="flex items-center gap-2 text-[11px]">
                          <button
                            type="button"
                            onClick={() => {
                              setReportTargetType('user');
                              setReportTargetIdOverride(user.uid);
                              setReportReason('Misleading');
                              setReportDetails('[USER APPEAL] ');
                            }}
                            className="font-bold text-[#6025E8] underline cursor-pointer"
                          >
                            Switch to Moderation Appeal
                          </button>
                          <Link href="/contact#support" className="font-bold underline text-[#191522]">
                            Open Support Desk
                          </Link>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={reportReason}
                          onChange={(e) => setReportReason(e.target.value as typeof reportReason)}
                          className="rounded-lg border-2 border-[#191522] bg-white text-[#191522] px-2 py-1 text-xs font-bold"
                        >
                          <option value="Harassment">Harassment / Abuse</option>
                          <option value="Misleading">Off-platform Payment / Appeal</option>
                          <option value="Spam">Spam / Solicitation</option>
                          <option value="Copyright">Copyright / Illegal Content</option>
                        </select>
                        <input
                          type="text"
                          required
                          value={reportDetails}
                          onChange={(e) => setReportDetails(e.target.value)}
                          placeholder="Describe what happened..."
                          className="flex-1 min-w-[180px] rounded-lg border-2 border-[#191522] bg-white text-[#191522] px-2.5 py-1 text-xs"
                        />
                        <button
                          type="submit"
                          className="px-3 py-1 rounded-full bg-[#DC2626] text-white border-2 border-[#191522] text-xs font-extrabold cursor-pointer"
                        >
                          Submit
                        </button>
                      </div>
                    </form>
                  )}

                  {isBlocked ? (
                    <p className="p-4 text-sm font-bold text-[#DC2626]">Chat is blocked.</p>
                  ) : (
                    <LiveThread key={user.uid + ':' + activeConv.id} room={activeConv.id} user={user} />
                  )}
                </>
              ) : (
                <div className="flex-1 flex items-center justify-center p-6 text-xs font-semibold text-[#191522]/65">
                  Select a conversation on the left or click Message on any application or order.
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
