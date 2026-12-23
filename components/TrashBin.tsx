'use client';
import { useEffect, useState } from 'react';
import { Trash2, Undo2, X } from 'lucide-react';
import { auth } from '@/lib/firebase';
import { usePopup } from '@/components/PopupProvider';

export type TrashItem = { id: string; kind: string; title: string; until: number };

export async function fetchTrashListingState(admin = false): Promise<{
  items: TrashItem[];
  hiddenIds: string[];
}> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) return { items: [], hiddenIds: [] };
  const res = await fetch('/api/trash', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'list', admin }),
  });
  const data = (await res.json()) as {
    items?: TrashItem[];
    hiddenIds?: string[];
    message?: string;
  };
  if (!res.ok) throw Error(data.message || 'Could not load Trash.');
  return {
    items: data.items || [],
    hiddenIds: data.hiddenIds || [],
  };
}

export async function trashAction(action: string, admin = false, kind = '', id = '') {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw Error('Please sign in first.');
  const res = await fetch('/api/trash', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, admin, kind, id }),
  });
  const data = (await res.json()) as { items?: TrashItem[]; message?: string };
  if (!res.ok) throw Error(data.message || 'Could not update Trash.');
  return (data.items || []) as TrashItem[];
}

type Props = { admin?: boolean; refresh: () => void; notify: (msg: string) => void };

export function RemovePost({
  kind,
  id,
  admin = false,
  refresh,
  notify,
}: { kind: string; id: string } & Props) {
  const [busy, setBusy] = useState(false);
  const { confirm, alert } = usePopup();

  return (
    <button
      type="button"
      disabled={busy}
      className="outs-action outs-remove"
      onClick={async (e) => {
        e.stopPropagation();
        if (busy) return;
        const ok = await confirm({
          title: 'Move post to Trash?',
          message:
            'This post will be moved to Trash for 30 days. You can restore it anytime before permanent deletion.',
          confirmLabel: 'Move to Trash',
          cancelLabel: 'Keep Post',
          tone: 'danger',
        });
        if (!ok) return;

        setBusy(true);
        try {
          await trashAction('move', admin, kind, id);
          notify('Moved to Trash for 30 days.');
          refresh();
        } catch (err) {
          void alert({
            title: 'Could not delete post',
            message: (err as Error).message,
            tone: 'error',
          });
        } finally {
          setBusy(false);
        }
      }}
    >
      <Trash2 size={16} />
      {busy ? 'Moving…' : 'Delete'}
    </button>
  );
}

export function TrashBin({ admin = false, refresh, notify }: Props) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<TrashItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const { confirm, alert } = usePopup();

  useEffect(() => {
    const run = () => {
      if (auth.currentUser?.emailVerified && !document.hidden) {
        void trashAction('sweep').catch(() => {});
      }
    };
    run();
    const timer = setInterval(run, 3600000);
    document.addEventListener('visibilitychange', run);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', run);
    };
  }, []);

  const act = async (action: string, item?: TrashItem) => {
    if (busy) return;
    if (action === 'purge' && item) {
      const ok = await confirm({
        title: 'Delete permanently?',
        message: `Permanently delete "${item.title}"? This action cannot be undone.`,
        confirmLabel: 'Delete forever',
        cancelLabel: 'Cancel',
        tone: 'danger',
      });
      if (!ok) return;
    }

    setBusy(true);
    setError('');
    try {
      const rows = await trashAction(action, admin, item?.kind, item?.id);
      if (!item) {
        setItems(rows);
      } else {
        setItems((prev) => prev.filter((x) => x.id !== item.id || x.kind !== item.kind));
        refresh();
        notify(action === 'restore' ? 'Restored without publishing.' : 'Deleted permanently.');
      }
    } catch (err) {
      const msg = (err as Error).message;
      setError(msg);
      if (item) {
        void alert({
          title: 'Trash action failed',
          message: msg,
          tone: 'error',
        });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        className="outs-action"
        id={admin ? 'admin-trash' : 'user-trash'}
        onClick={() => {
          setItems([]);
          setQ('');
          setOpen(true);
          void act('list');
        }}
      >
        <Trash2 size={17} />
        {admin ? 'Admin Trash' : 'Trash'}
      </button>
      {open && (
        <div
          className="fixed inset-0 z-[100] bg-[#191522]/55 backdrop-blur-xs flex items-center justify-center p-4"
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false);
          }}
          onClick={() => setOpen(false)}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Trash"
            onClick={(e) => e.stopPropagation()}
            className="bg-[#FFF9EE] text-[#191522] border-2 border-[#191522] rounded-3xl p-5 w-full max-w-xl max-h-[85dvh] overflow-y-auto shadow-[6px_6px_0_#191522] text-left"
          >
            <div className="flex justify-between items-center">
              <h2 className="font-display font-extrabold text-xl text-[#191522]">
                {admin ? 'Admin Trash' : 'My Trash'}
              </h2>
              <button
                type="button"
                aria-label="Close trash"
                className="outs-action"
                onClick={() => setOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <p className="text-sm text-[#191522]/75 my-3">
              Restore within 30 days. Restored posts stay unpublished. Delete forever cannot be
              undone. Payment and order history are kept separately.
            </p>
            <input
              className="outs-search"
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search trash"
              aria-label="Search trash"
            />
            {error && (
              <p role="alert" className="text-[#DC2626] font-bold text-xs py-2">
                {error}
              </p>
            )}
            {busy && (
              <p role="status" className="text-xs text-[#6025E8] font-bold py-2">
                Updating…
              </p>
            )}
            {!busy && !error && !items.length && (
              <p className="py-6 text-sm text-[#191522]/65 font-medium">Trash is empty.</p>
            )}
            {items
              .filter((x) => x.title.toLowerCase().includes(q.toLowerCase()))
              .map((x) => (
                <article key={x.kind + x.id} className="py-4 border-b border-[#191522]/15">
                  <strong className="block break-words text-[#191522]">{x.title}</strong>
                  <p className="text-xs text-[#191522]/65 mb-3">
                    {x.kind === 'listings' ? 'Post' : 'Ad'} · Expires{' '}
                    {new Date(x.until).toLocaleString()}
                  </p>
                  <div className="flex gap-2 flex-wrap">
                    <button
                      type="button"
                      disabled={busy}
                      className="outs-action"
                      onClick={() => void act('restore', x)}
                    >
                      <Undo2 size={16} />
                      {x.kind === 'officialAds' ? 'Restore and publish' : 'Restore'}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      className="outs-action outs-remove"
                      onClick={() => void act('purge', x)}
                    >
                      <Trash2 size={16} />
                      Delete forever
                    </button>
                  </div>
                </article>
              ))}
          </section>
        </div>
      )}
    </>
  );
}
