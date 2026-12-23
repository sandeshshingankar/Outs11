'use client';
import {ActionIcon} from './ActionIcon';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  X,
  PackagePlus,
  SearchCheck,
  Package,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useFirebase } from '@/components/FirebaseProvider';
import { items, places, type Ad } from '@/lib/rent';
import {
  calculateCommissionQuote,
  formatInrFromPaise as money,
} from '@/lib/commission';

type RentTab = 'All' | 'Offer' | 'Wanted' | 'My activity';

const RENT_TABS: { id: RentTab; label: string }[] = [
  { id: 'All', label: 'All' },
  { id: 'Offer', label: 'Available' },
  { id: 'Wanted', label: 'Wanted' },
  { id: 'My activity', label: 'My Activity' },
];

const FIELD_CLASS =
  'mt-1 block w-full min-h-[44px] rounded-xl px-3.5 py-2.5 border-2 border-[#191522] bg-white text-sm font-medium text-[#191522] placeholder:text-[#6B6180] shadow-[2px_2px_0_#191522] focus:outline-none focus:ring-2 focus:ring-[#6025E8]';

function formatEstimate(rate: number, days: number): string {
  if (!Number.isFinite(rate) || rate <= 0) return 'Free loan';
  const safeDays = Number.isInteger(days) && days >= 1 ? days : 1;
  const q = calculateCommissionQuote({
    module: 'Tasks',
    baseAmountPaise: rate * safeDays * 100,
  });
  return `Estimated for ${safeDays} day(s) · Renter ${money(q.customerTotalPaise)} · Owner ${money(q.providerPayoutPaise)}`;
}

interface RentModuleProps {
  onBack: () => void;
  onOpenVerify: () => void;
}

export function RentModule({ onBack, onOpenVerify }: RentModuleProps) {
  const { user, authReady, isAdmin, isStudentVerified } = useFirebase();
  const [list, setList] = useState<Ad[]>([]);
  const [tab, setTab] = useState<RentTab>('All');
  const [search, setSearch] = useState('');
  const [posting, setPosting] = useState<'' | 'Offer' | 'Wanted'>('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [rate, setRate] = useState(0);
  const [days, setDays] = useState(1);
  const [duration, setDuration] = useState<Record<string, number>>({});
  const [feedError, setFeedError] = useState(false);

  const verified = Boolean(user && (isAdmin || isStudentVerified));

  const getHeaders = useCallback(async () => {
    const token = user ? await user.getIdToken() : '';
    return {
      'Content-Type': 'application/json',
      Authorization: token ? `Bearer ${token}` : '',
    };
  }, [user]);

  const load = useCallback(
    async (signal?: AbortSignal, showSpinner = true) => {
      if (showSpinner) {
        setLoading(true);
        setList([]);
        setFeedError(false);
      }
      try {
        const res = await fetch('/api/rent', {
          headers: await getHeaders(),
          signal,
          cache: 'no-store',
        });
        const d = await res.json();
        if (!res.ok || !Array.isArray(d.ads)) throw new Error('Load failed');
        if (!signal?.aborted) {
          setList(d.ads);
          setFeedError(false);
        }
      } catch {
        if (!signal?.aborted) {
          setList([]);
          setFeedError(true);
        }
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [getHeaders]
  );

  useEffect(() => {
    if (!authReady) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void load(controller.signal, false);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [authReady, load]);

  async function submit(data: Record<string, unknown>) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      const res = await fetch('/api/rent', {
        method: 'POST',
        headers: await getHeaders(),
        body: JSON.stringify(data),
      });
      const d = await res.json();
      if (!res.ok) {
        setMessage(typeof d?.error === 'string' ? d.error : 'Request failed.');
        return;
      }
      setPosting('');
      setSearch('');
      setTab('My activity');
      setMessage(
        data.action === 'post'
          ? 'Listing published.'
          : data.action === 'send'
            ? 'Request sent. Check My Activity for updates.'
            : 'Updated successfully.'
      );
      await load();
    } catch {
      setMessage('Could not confirm the result. Refresh before retrying.');
    } finally {
      setBusy(false);
    }
  }

  const openPostForm = (kind: 'Offer' | 'Wanted') => {
    if (!user) { window.location.assign('/login?next=%2Fdashboard%3Fmodule%3DRent'); return; }
    if (!verified) { onOpenVerify(); return; }
    setPosting(kind);
    setMessage('');
    setRate(0);
    setDays(1);
  };

  const visible = (loading ? [] : list).filter((a) => {
    const matchesTab =
      tab === 'My activity'
        ? a.mine || a.sent
        : a.state === 'open' && (tab === 'All' || tab === a.kind);
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q || [a.item, a.title, a.place].join(' ').toLowerCase().includes(q);
    return matchesTab && matchesSearch;
  });

  return (
    <section className="flex flex-col gap-6">
      {/* Module Banner — matches Tasks, Learn, Partner and Ads */}
      <div className="rounded-3xl bg-[#EDE2FF] border-2 border-[#191522] shadow-[4px_4px_0_#191522] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3.5">
          <button
            type="button"
            onClick={onBack}
            className="neo-btn min-h-[40px] px-3.5 rounded-xl bg-white text-xs font-extrabold text-[#191522] hover:bg-[#FFF9EE] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Dashboard</span>
          </button>
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#191522]">
              Rent
            </h1>
            <p className="text-xs sm:text-sm font-semibold text-[#4E465F]">
              Borrow campus gear or offer yours.
            </p>
          </div>
        </div>
        <span className="w-11 h-11 rounded-2xl bg-white border-2 border-[#191522] text-[#6025E8] grid place-items-center shrink-0">
          <Package className="w-6 h-6" aria-hidden="true" />
        </span>
      </div>

      {/* Sub-tabs — matches Tasks, Learn, Partner and Ads */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {RENT_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={tab === t.id}
            onClick={() => {
              setTab(t.id);
              setSearch('');
            }}
            className={`min-h-[40px] px-4 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap shrink-0 cursor-pointer transition-all border-2 ${
              tab === t.id
                ? 'bg-[#6025E8] text-white border-[#191522] shadow-[2px_2px_0_#191522]'
                : 'bg-white border-[#191522]/25 text-[#4E465F] hover:border-[#191522] hover:text-[#191522]'
            }`}
          ><ActionIcon label={t.label}/>
            {t.label}
          </button>
        ))}
      </div>

      {/* Search & Refresh Bar — matches renderSearchBar */}
      <div className="flex flex-wrap items-center gap-2.5">
        <label className="relative flex items-center flex-1 min-w-[210px] max-w-sm">
          <Search
            className="w-4 h-4 text-[#4E465F] absolute left-3.5 pointer-events-none"
            aria-hidden="true"
          />
          <input
            aria-label="Search Rent"
            type="search"
            placeholder="Search items, models or pickup spots..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-white border-2 border-[#191522] text-sm font-medium text-[#191522] placeholder:text-[#6B6180] shadow-[2px_2px_0_#191522] focus:outline-none focus:ring-2 focus:ring-[#6025E8]"
          />
        </label>
        <button
          type="button"
          disabled={busy || loading}
          onClick={() => {
            setMessage('');
            void load();
          }}
          className="neo-btn min-h-[44px] px-3.5 rounded-xl bg-white hover:bg-[#EDE2FF] text-[#191522] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Refresh</span>
        </button>
      </div>

      {/* Module Action Panel — matches renderModuleActionPanel */}
      <div className="rounded-2xl bg-white border-2 border-[#191522] shadow-[4px_4px_0_#191522] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-col gap-1 min-w-0">
          <h2 className="font-display text-base sm:text-lg font-extrabold text-[#191522]">
            Borrow or lend campus gear.
          </h2>
          <p className="text-xs sm:text-sm font-medium text-[#4E465F]">
            Free loans can be reserved. Paid listings accept enquiries only. Payments and paid bookings are off. Never send money directly.
          </p>
        </div>
        <div className="grid grid-cols-2 max-[390px]:grid-cols-1 gap-2.5 sm:flex sm:items-center sm:shrink-0">
          <button
            type="button"
            onClick={() => openPostForm('Wanted')}
            className="neo-btn min-h-[44px] px-4 py-2 rounded-xl bg-[#FFF9EE] hover:bg-[#EDE2FF] text-[#191522] text-xs sm:text-sm font-extrabold whitespace-nowrap cursor-pointer"
          >
            <SearchCheck aria-hidden="true" className="inline mr-1" size={17}/>Request an Item
          </button>
          <button
            type="button"
            onClick={() => openPostForm('Offer')}
            className="neo-btn min-h-[44px] px-4 py-2 rounded-xl bg-[#6025E8] hover:bg-[#521CD4] text-white text-xs sm:text-sm font-extrabold whitespace-nowrap cursor-pointer"
          >
            <PackagePlus aria-hidden="true" className="inline mr-1" size={17}/>Rent Out an Item
          </button>
        </div>
      </div>

      {/* Auth / Verification Notice — preserves all rules */}
      {!verified && (
        <div className="rounded-2xl bg-[#FEF3C7] border-2 border-[#191522] shadow-[3px_3px_0_#191522] p-4 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm font-bold text-[#78350F]">
          <span className="inline-flex items-center gap-2">
            {!user ? (
              <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span>
              {!user
                ? 'Log in to post campus gear or send rental requests.'
                : 'Verify your college ID to post campus gear or send rental requests.'}
            </span>
          </span>
          {!user ? (
            <Link
              href="/login?next=%2Fdashboard%3Fmodule%3DRent"
              className="neo-btn min-h-[38px] px-4 py-1.5 rounded-xl bg-white text-[#191522] text-xs font-extrabold inline-flex items-center whitespace-nowrap"
            >
              Log In
            </Link>
          ) : (
            <button
              type="button"
              onClick={onOpenVerify}
              className="neo-btn min-h-[38px] px-4 py-1.5 rounded-xl bg-[#FF8500] text-[#191522] text-xs font-extrabold inline-flex items-center whitespace-nowrap cursor-pointer"
            ><ActionIcon label={"Verify ID"}/>
              Verify ID
            </button>
          )}
        </div>
      )}



      {/* Post Form (Offer / Request) */}
      {posting && verified && (
        <dialog aria-labelledby="rent-post-heading" className="m-auto w-[min(94vw,680px)] max-h-[90dvh] rounded-3xl bg-[#FFF9EE] text-[#191522] backdrop:bg-black/55 backdrop:backdrop-blur-sm overflow-y-auto" ref={node=>{if(node && !node.open) node.showModal()}} onCancel={e=>{e.preventDefault();if(!busy)setPosting('')}}>
        <form
          key={posting}
          className="grid sm:grid-cols-2 gap-4 rounded-3xl border-2 border-[#191522] bg-[#FFF9EE] p-5 sm:p-6 shadow-[4px_4px_0_#191522] font-bold text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            void submit({
              ...Object.fromEntries(new FormData(e.currentTarget)),
              action: 'post',
              kind: posting,
              rate,
              days,
            });
          }}
        >
          <div className="sm:col-span-2 flex items-center justify-between gap-3">
            <h2 id="rent-post-heading" className="font-display text-lg sm:text-xl font-extrabold text-[#191522]">
              {posting === 'Offer' ? 'Rent Out an Item' : 'Request an Item'}
            </h2>
            <span className="px-2.5 py-0.5 rounded-md bg-[#EDE2FF] border border-[#191522] text-[11px] font-extrabold text-[#6025E8]">
              {posting}
            </span>
            <button type="button" aria-label="Close rent form" disabled={busy} className="rounded-full bg-white border-2 border-[#191522] p-2" onClick={()=>setPosting('')}><X size={19}/></button>
          </div>
          <label className="text-xs font-extrabold text-[#191522]">
            Item
            <select name="item" className={FIELD_CLASS}>
              {items.map((i) => (
                <option key={i}>{i}</option>
              ))}
            </select>
          </label>
          <label className="text-xs font-extrabold text-[#191522]">
            Model or short description
            <input
              name="title"
              className={FIELD_CLASS}
              required
              minLength={2}
              maxLength={60}
              placeholder="e.g. Casio FX 991"
            />
          </label>
          <label className="text-xs font-extrabold text-[#191522]">
            Daily rate in ₹ (0 for free)
            <input
              className={FIELD_CLASS}
              required
              min={0}
              max={10000}
              step={1}
              type="number"
              defaultValue="0"
              onChange={(e) => setRate(Number(e.target.value))}
            />
          </label>
          <label className="text-xs font-extrabold text-[#191522]">
            Maximum days
            <input
              className={FIELD_CLASS}
              required
              min={1}
              max={60}
              step={1}
              type="number"
              defaultValue="1"
              onChange={(e) => setDays(Number(e.target.value))}
            />
          </label>
          <label className="text-xs font-extrabold text-[#191522]">
            Pickup time (IST, 8 am–6:59 pm)
            <input className={FIELD_CLASS} type="datetime-local" name="pickup" required />
          </label>
          <label className="text-xs font-extrabold text-[#191522]">
            Campus pickup spot
            <select className={FIELD_CLASS} name="place">
              {places.map((i) => (
                <option key={i}>{i}</option>
              ))}
            </select>
          </label>
          <p className="sm:col-span-2 text-xs font-semibold text-[#4E465F]">
            {formatEstimate(rate, days)}
            {rate > 0 ? ' · 5% fee on each side. Enquiries only.' : ''}
          </p>
          <div className="sm:col-span-2 flex flex-wrap gap-3">
            <button
              disabled={busy}
              className="neo-btn min-h-[44px] px-5 rounded-xl bg-[#6025E8] hover:bg-[#521CD4] text-white text-sm font-extrabold cursor-pointer disabled:opacity-50"
            ><ActionIcon label={"Publish listing"}/>
              Publish listing
            </button>
            <button
              type="button"
              disabled={busy} onClick={() => setPosting('')}
              className="neo-btn min-h-[44px] px-5 rounded-xl bg-white hover:bg-[#EDE2FF] text-[#191522] text-sm font-extrabold cursor-pointer"
            ><ActionIcon label={"Cancel"}/>
              Cancel
            </button>
          </div>
          {message&&<p className="sm:col-span-2 text-red-800" role="alert">{message}</p>}
        </form>
        </dialog>
      )}

      {!posting && message && (
        <p
          role="status"
          className="p-4 rounded-2xl bg-[#FEF3C7] border-2 border-[#191522] shadow-[3px_3px_0_#191522] text-sm font-bold text-[#78350F]"
        >
          {message}
        </p>
      )}

      {loading ? (
        <div className="rounded-2xl bg-white border-2 border-[#191522] shadow-[3px_3px_0_#191522] p-6 text-sm font-bold text-[#4E465F]">
          Loading items…
        </div>
      ) : feedError ? (
        <div
          role="alert"
          className="rounded-2xl bg-[#FEE2E2] border-2 border-[#DC2626] shadow-[3px_3px_0_#DC2626] p-5 flex gap-4 flex-wrap items-center justify-between text-sm font-bold text-[#7F1D1D]"
        >
          <span>Could not load rental listings.</span>
          <button
            type="button"
            onClick={() => void load()}
            className="neo-btn min-h-[40px] px-4 rounded-xl bg-white text-[#7F1D1D] text-xs font-extrabold cursor-pointer"
          ><ActionIcon label={"Try again"}/>
            Try again
          </button>
        </div>
      ) : !visible.length ? (
        <div className="rounded-2xl bg-white border-2 border-[#191522] shadow-[4px_4px_0_#191522] p-8 text-center flex flex-col items-center gap-2">
          <Package className="w-8 h-8 text-[#6025E8]" aria-hidden="true" />
          <p className="font-display text-base font-extrabold text-[#191522]">
            {search
              ? 'No matching items.'
              : tab === 'My activity'
                ? 'Your listings and requests will appear here.'
                : 'Need a calculator or camera for a day? Post a request or offer an item you own.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
          {visible.map((a) => {
            const n = duration[a.id] || 1;
            return (
              <article
                key={a.id}
                className="neo-card bg-white p-5 flex flex-col justify-between gap-3"
              >
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-md border border-[#191522] bg-[#EDE2FF] text-[#6025E8] text-[11px] font-extrabold uppercase">
                      {a.kind}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-md border border-[#191522]/25 bg-[#FFF9EE] text-[#191522] text-[11px] font-extrabold capitalize">
                      {a.state}
                    </span>
                    {a.mine && (
                      <span className="px-2.5 py-0.5 rounded-md border border-[#191522] bg-[#D6F64A] text-[#191522] text-[11px] font-extrabold">
                        Your post
                      </span>
                    )}
                  </div>
                  <h3 className="font-display text-lg sm:text-xl font-extrabold text-[#191522] break-words">
                    {a.item} · {a.title}
                  </h3>
                  <p className="text-xs sm:text-sm font-semibold text-[#191522]">
                    {a.rate ? `₹${a.rate}/day · Enquiries only` : 'Free loan'} · Up to {a.days} day(s) · {a.place}
                  </p>
                  <p className="text-xs font-medium text-[#4E465F]">
                    Pickup · {a.pickup.replace('T', ' ')} IST
                  </p>
                </div>

                {verified && !a.mine && !a.sent && a.state === 'open' && (
                  <div className="pt-2 border-t border-[#DDD2F0] flex flex-col gap-2.5">
                    <label className="text-xs font-extrabold text-[#191522]">
                      Days
                      <select
                        className={FIELD_CLASS}
                        value={n}
                        onChange={(e) =>
                          setDuration({ ...duration, [a.id]: Number(e.target.value) })
                        }
                      >
                        {Array.from({ length: a.days }, (_, i) => (
                          <option key={i}>{i + 1}</option>
                        ))}
                      </select>
                    </label>
                    <p className="text-xs font-semibold text-[#4E465F]">
                      {formatEstimate(a.rate, n)}
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => submit({ action: 'send', id: a.id, days: n })}
                      className="neo-btn min-h-[42px] px-4 rounded-xl bg-[#6025E8] hover:bg-[#521CD4] text-white text-xs sm:text-sm font-extrabold cursor-pointer disabled:opacity-50"
                    ><ActionIcon label={'Offer to lend'}/>
                      {a.rate
                        ? 'Send enquiry'
                        : a.kind === 'Offer'
                          ? 'Ask to borrow'
                          : 'Offer to lend'}
                    </button>
                  </div>
                )}

                {a.requests.length > 0 && (
                  <div className="flex flex-col gap-2 pt-2 border-t border-[#DDD2F0]">
                    {a.requests.map((r, i) => (
                      <div
                        key={r.id}
                        className="flex flex-col gap-2 bg-[#EDE2FF]/70 border border-[#191522]/20 p-3 rounded-xl text-xs"
                      >
                        <strong className="text-[#191522]">
                          Request {i + 1} · {r.days} day(s) · {r.state}
                        </strong>
                        {r.code && (
                          <p className="text-[#191522]">
                            Meet at the pickup spot and match code{' '}
                            <b className="font-mono">{r.code}</b>. No payment is due.
                          </p>
                        )}
                        {r.state === 'pending' && (
                          <div className="flex flex-wrap gap-2">
                            {(a.mine
                              ? a.rate
                                ? ['decline']
                                : ['accept', 'decline']
                              : ['withdraw']
                            ).map((action) => (
                              <button
                                key={action}
                                type="button"
                                disabled={busy}
                                onClick={() => submit({ action, id: a.id, request: r.id })}
                                className="neo-btn min-h-[36px] px-3.5 rounded-xl bg-white hover:bg-[#FFF9EE] text-[#191522] text-xs font-extrabold capitalize cursor-pointer disabled:opacity-50"
                              >
                                {action}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {(a.mine || isAdmin) && a.state !== 'closed' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => submit({ action: 'close', id: a.id })}
                    className="neo-btn min-h-[40px] px-4 rounded-xl bg-white hover:bg-[#FEE2E2] text-[#191522] text-xs font-extrabold cursor-pointer disabled:opacity-50"
                  ><ActionIcon label={"Close listing"}/>
                    Close listing
                  </button>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
