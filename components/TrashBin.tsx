'use client';
import {useState,useEffect} from 'react';
import {Trash2,Undo2,X} from 'lucide-react';
import {auth} from '@/lib/firebase';

type Item={id:string;kind:string;title:string;until:number};
export async function trashAction(action:string,admin=false,kind='',id=''){
  const token=await auth.currentUser?.getIdToken();
  if(!token)throw Error('Please sign in first.');
  const res=await fetch('/api/trash',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({action,admin,kind,id})});
  const data=await res.json();
  if(!res.ok)throw Error(data.message||'Could not update Trash.');
  return (data.items||[]) as Item[];
}
type Props={admin?:boolean;refresh:()=>void;notify:(msg:string)=>void};
export function RemovePost({kind,id,admin=false,refresh,notify}:{kind:string;id:string}&Props){
  const [busy,setBusy]=useState(false);
  return <button type="button" disabled={busy} className="outs-action outs-remove" onClick={async e=>{
    e.stopPropagation();setBusy(true);
    try{await trashAction('move',admin,kind,id);notify('Moved to Trash for 30 days.');refresh()}
    catch(err){notify((err as Error).message)}finally{setBusy(false)}
  }}><Trash2 size={16}/>{busy?'Moving…':'Delete'}</button>
}

export function TrashBin({admin=false,refresh,notify}:Props){
  const [open,setOpen]=useState(false),[items,setItems]=useState<Item[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [q,setQ]=useState('');
  useEffect(()=>{
    const run=()=>{if(auth.currentUser?.emailVerified && !document.hidden)void trashAction('sweep').catch(()=>{});};
    run();const timer=setInterval(run,3600000);
    document.addEventListener('visibilitychange',run);
    return()=>{clearInterval(timer);document.removeEventListener('visibilitychange',run)};
  },[]);
  const act=async(action:string,item?:Item)=>{
    if(busy)return;
    setBusy(true);setError('');
    try{
      const rows=await trashAction(action,admin,item?.kind,item?.id);
      if(!item)setItems(rows);
      else{setItems(prev=>prev.filter(x=>x.id!==item.id||x.kind!==item.kind));refresh();notify(action==='restore'?'Restored without publishing.':'Deleted permanently.')}
    }catch(err){setError((err as Error).message)}finally{setBusy(false)}
  };
  return <><button type="button" className="outs-action" id={admin?"admin-trash":"user-trash"} onClick={()=>{setItems([]);setQ('');setOpen(true);void act('list')}}><Trash2 size={17}/>{admin?'Admin Trash':'Trash'}</button>
  {open&&<div className="fixed inset-0 z-[100] bg-black/50 flex items-center justify-center p-4" onKeyDown={e=>{if(e.key==='Escape')setOpen(false)}}>
    <section role="dialog" aria-modal="true" aria-label="Trash" className="bg-white text-[#211831] rounded-3xl p-5 w-full max-w-xl max-h-[85dvh] overflow-y-auto shadow-xl text-left">
      <div className="flex justify-between items-center"><h2 className="font-bold text-xl">{admin?'Admin Trash':'My Trash'}</h2><button type="button" aria-label="Close trash" className="outs-action" onClick={()=>setOpen(false)}><X size={18}/></button></div>
      <p className="text-sm my-3">Restore within 30 days. Restored posts stay unpublished. Delete forever cannot be undone. Payment and order history are kept separately.</p>
      <input className="outs-search" type="search" value={q} onChange={e=>setQ(e.target.value)} placeholder="Search trash" aria-label="Search trash"/>
      {error&&<p role="alert" className="text-red-700 py-2">{error}</p>}
      {busy&&<p role="status">Updating…</p>}
      {!busy&&!error&&!items.length&&<p className="py-6 text-sm">Trash is empty.</p>}
      {items.filter(x=>x.title.toLowerCase().includes(q.toLowerCase())).map(x=><article key={x.kind+x.id} className="py-4 border-b border-gray-200">
        <strong className="block break-words">{x.title}</strong><p className="text-xs mb-3">{x.kind==='listings'?'Post':'Ad'} · Expires {new Date(x.until).toLocaleString()}</p>
        <div className="flex gap-2 flex-wrap"><button disabled={busy} className="outs-action" onClick={()=>void act('restore',x)}><Undo2 size={16}/>{x.kind==='officialAds'?'Restore and publish':'Restore'}</button>
        <button disabled={busy} className="outs-action outs-remove" onClick={()=>void act('purge',x)}><Trash2 size={16}/>Delete forever</button></div>
      </article>)}
    </section>
  </div>}</>;
}

