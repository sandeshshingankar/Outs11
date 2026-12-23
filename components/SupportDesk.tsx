'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  limit,
  orderBy,
  query,
  serverTimestamp,
  startAfter,
  updateDoc,
  writeBatch,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { useFirebase } from '@/components/FirebaseProvider';
import { db } from '@/lib/firebase';
import { emitNotification } from '@/lib/notifications';

type Ticket = {
  id: string;
  owner?: string;
  kind: string;
  message: string;
  status: string;
  reply: string;
  phone: string;
  slot: string;
  createdAt?: { toDate?: () => Date };
};

const field = 'block w-full border rounded-xl px-3 py-2 my-2 bg-white text-slate-900';
const button =
  'bg-brand-midnight text-white rounded-full px-5 py-3 text-sm font-bold disabled:opacity-50 cursor-pointer';
const mail = 'sandesh.shingakar@nmiet.edu.in';

function readTicket(s: QueryDocumentSnapshot) {
  return { ...s.data(), id: s.id } as Ticket;
}

export default function SupportDesk() {
  const { user, isEmailVerified, isAdmin } = useFirebase();
  const verified = Boolean(user && (isEmailVerified || user.emailVerified));

  return (
    <section
      id="support"
      className="rounded-3xl p-5 sm:p-8 bg-white border border-light-outline text-slate-900"
    >
      <h2 className="text-2xl font-bold">Complaints and callbacks</h2>
      <p className="my-3">
        Grievance Officer — Sandesh Shinganakar ·{' '}
        <a className="underline break-all" href={'mailto:' + mail}>
          {mail}
        </a>
      </p>
      <p className="mb-3">
        Customer care and grievances ·{' '}
        <a className="underline" href="tel:+918668916936">
          +91 86689 16936
        </a>
      </p>
      <p className="text-sm">
        We aim to acknowledge complaints within 24 hours and resolve them within seven days
        (operational targets; urgent matters may have shorter legal deadlines). Report urgent safety
        issues immediately. Never share passwords, OTPs, PAN, identity documents or bank details.
      </p>
      {verified && user ? (
        <Desk key={user.uid + String(isAdmin)} uid={user.uid} admin={isAdmin} />
      ) : (
        <p className="mt-4">
          <Link className="font-bold underline" href="/login?next=%2Fcontact">
            Log in with a verified account
          </Link>{' '}
          to submit or track a ticket. Can&apos;t sign in?{' '}
          <a className="underline font-semibold" href={'mailto:' + mail + '?subject=OUTS11%20support'}>
            Email support
          </a>{' '}
          directly. Email requests are handled manually.
        </p>
      )}
    </section>
  );
}

function Desk({ uid, admin }: { uid: string; admin: boolean }) {
  const [call, setCall] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [items, setItems] = useState<Ticket[]>([]);
  const [code, setCode] = useState('');
  const [cursor, setCursor] = useState<QueryDocumentSnapshot>();
  const tickets = collection(db, 'supportTickets');

  async function run(fn: () => Promise<void>, failure: string) {
    if (busy) return;
    setBusy(true);
    setNotice('');
    try {
      await fn();
    } catch {
      setNotice(failure);
    } finally {
      setBusy(false);
    }
  }

  function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const message = String(f.get('message')).trim();
    if (message.length < 5) {
      setNotice('Please describe the issue in at least five characters.');
      return;
    }
    void run(async () => {
      const id = 'OUT-' + doc(tickets).id;
      const batch = writeBatch(db);
      batch.set(doc(tickets, id), {
        owner: uid,
        kind: call ? 'Callback' : 'Complaint',
        message,
        consent: call && f.has('consent'),
        phone: call ? String(f.get('phone')) : '',
        slot: call ? String(f.get('slot')) : '',
        status: 'Received',
        reply: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'supportLimits', uid), { at: serverTimestamp(), ticket: id });
      await batch.commit();
      setItems([]);
      setCursor(undefined);
      setCode(id);
      form.reset();
      setCall(false);
      setNotice(
        'Received — ' +
          id +
          ' · Save this number to track your request. Your copy — ' +
          message
      );
    }, 'Could not save the request. Wait at least one minute between requests. If the problem continues, email support.');
  }

  function track(e: FormEvent) {
    e.preventDefault();
    setItems([]);
    setCursor(undefined);
    void run(async () => {
      if (!/^OUT-[a-zA-Z0-9]{20}$/.test(code.trim())) throw Error();
      const snap = await getDocFromServer(doc(tickets, code.trim()));
      if (!snap.exists()) throw Error();
      setItems([readTicket(snap)]);
    }, 'Unable to open this ticket. Check the number, account and connection.');
  }

  function list(next = false) {
    void run(async () => {
      const q = query(
        tickets,
        orderBy('createdAt', 'desc'),
        ...(next && cursor ? [startAfter(cursor)] : []),
        limit(25)
      );
      const result = await getDocsFromServer(q);
      setItems(result.docs.map(readTicket));
      setCursor(result.size === 25 ? result.docs[24] : undefined);
      if (result.empty) setNotice('No more tickets.');
    }, 'Could not load the support queue.');
  }

  function update(e: FormEvent<HTMLFormElement>, id: string) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const status = String(f.get('status'));
    const reply = String(f.get('reply')).trim();
    void run(async () => {
      if (reply.length < 2) throw Error();
      const target = items.find((t) => t.id === id);
      const patch = { status, reply, ...(status === 'Resolved' ? { phone: '', slot: '' } : {}) };
      await updateDoc(doc(tickets, id), { ...patch, updatedAt: serverTimestamp() });
      setItems((old) => old.map((t) => (t.id === id ? { ...t, ...patch } : t)));
      if (target?.owner) {
        void emitNotification({
          recipientId: target.owner,
          actorId: uid,
          actorName: 'OUTS11 Support',
          type: 'support',
          title: `Ticket ${id} · ${status}`,
          body: reply.slice(0, 180),
          linkTab: 'Support Desk',
          targetCollection: 'supportTickets',
          targetId: id,
        });
      }
      setNotice('Updated ' + id);
    }, 'Could not update this ticket. Check the reply and reload the queue.');
  }

  return (
    <div>
      <form onSubmit={send} className="my-5">
        <fieldset disabled={busy}>
          <label className="block">
            Request type
            <select
              className={field}
              value={call ? 'Callback' : 'Complaint'}
              onChange={(e) => setCall(e.target.value === 'Callback')}
            >
              <option>Complaint</option>
              <option>Callback</option>
            </select>
          </label>
          <label className="block">
            What happened, and how can we help?
            <textarea name="message" className={field} required minLength={5} maxLength={1000} />
          </label>
          {call && (
            <>
              <label className="block">
                Indian mobile number (+91)
                <input
                  required
                  name="phone"
                  className={field}
                  type="tel"
                  pattern="[6-9][0-9]{9}"
                  maxLength={10}
                />
              </label>
              <label className="block">
                Preferred time (IST, subject to availability)
                <select name="slot" className={field}>
                  <option>10am–1pm</option>
                  <option>1pm–5pm</option>
                  <option>5pm–7pm</option>
                </select>
              </label>
              <label className="block mb-3">
                <input required type="checkbox" name="consent" /> I agree to a support call about
                this request. The support team will use this number only for this callback and clear
                the number field on resolution.
              </label>
            </>
          )}
          <button className={button}>
            {busy ? 'Please wait…' : call ? 'Request a call' : 'File complaint'}
          </button>
        </fieldset>
      </form>
      <p
        role="status"
        className="font-bold break-words whitespace-pre-wrap bg-brand-lavender rounded-xl empty:hidden p-3"
      >
        {notice}
      </p>
      <form onSubmit={track} className="my-5">
        <label className="block">
          Ticket number
          <input
            className={field}
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="OUT-…"
            autoCapitalize="none"
          />
        </label>
        <button className={button} disabled={busy}>
          Track request
        </button>
      </form>
      {admin && (
        <div className="flex flex-wrap gap-3">
          <button disabled={busy} className={button} onClick={() => list()}>
            Support queue
          </button>
          {cursor && (
            <button
              disabled={busy}
              className={button}
              onClick={() => list(true)}
            >
              Older tickets
            </button>
          )}
        </div>
      )}
      {items.map((t) => (
        <article key={t.id} className="border-t mt-4 pt-4 break-words">
          <h3 className="font-bold">
            {t.kind} · {t.status} · {t.id}
          </h3>
          {t.createdAt?.toDate && (
            <small>{t.createdAt.toDate().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</small>
          )}
          <p className="my-2 whitespace-pre-wrap">{t.message}</p>
          {admin && t.phone && (
            <p>
              +91 {t.phone} · {t.slot} IST
            </p>
          )}
          {t.reply && <p className="font-semibold">Response — {t.reply}</p>}
          {admin && t.status !== 'Resolved' && (
            <form onSubmit={(e) => update(e, t.id)}>
              <label className="block">
                Status
                <select className={field} name="status">
                  <option>Reviewing</option>
                  <option>Resolved</option>
                </select>
              </label>
              <label className="block">
                Response visible to the requester
                <input
                  className={field}
                  required
                  minLength={2}
                  maxLength={500}
                  name="reply"
                  defaultValue={t.reply}
                />
              </label>
              <button className={button} disabled={busy}>
                Save response
              </button>
            </form>
          )}
        </article>
      ))}
    </div>
  );
}
