'use client';
import {useEffect,useState,useCallback,useRef} from 'react';
import {HandCoins,Check,X,RefreshCw,CreditCard} from 'lucide-react';
import type {User} from 'firebase/auth';
import {calculateCommissionQuote,formatInrFromPaise as money} from '@/lib/commission';
import {startPayuCheckoutFlow} from '@/lib/payu-client';

type Offer={status:string;work?:string;amount?:number;version?:string;order?:string;canPay?:boolean;error?:string};
export default function PartnerPayment({id,user,payer}:{id:string;user:User;payer:boolean}){
 const [offer,setOffer]=useState<Offer>({status:'loading'});
 const [open,setOpen]=useState(false), [amount,setAmount]=useState(''), [work,setWork]=useState('');
 const [busy,setBusy]=useState(false), [message,setMessage]=useState('');
 const lock=useRef(false);
 const act=useCallback(async (action:string,details:Partial<Offer>={})=>{
   if(lock.current)return;
   lock.current=true;setBusy(true);setMessage('');
   try{
    const r=await fetch('/api/partner-offers',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+await user.getIdToken()},body:JSON.stringify({id,action,...details})});
    const data:Offer=await r.json();
    if(!r.ok)throw Error(data.error||'Refresh to check the offer.');
    setOffer(data);setOpen(false);
   }catch(e){setMessage(e instanceof Error?e.message:'Check the connection and refresh.')}
   finally{lock.current=false;setBusy(false)}
 },[id,user]);
 useEffect(()=>{const t=window.setTimeout(()=>void act('read'),0);return()=>window.clearTimeout(t)},[act]);
 useEffect(()=>{const update=()=>{if(!open&&!busy&&!lock.current)void act('read')}; window.addEventListener('focus',update);return()=>window.removeEventListener('focus',update)},[act,open,busy]);
 const base=offer.amount??Number(amount);
 const valid=Number.isSafeInteger(base)&&base>=10&&base<=100000;
 const q=calculateCommissionQuote({module:'Partner',baseAmountPaise:valid?base*100:0});
 const btn='inline-flex items-center gap-2 rounded-full border-2 border-[#191522] px-4 py-2 bg-white font-bold min-h-[44px] disabled:opacity-50';
 return <section className="rounded-2xl border-2 border-[#191522] bg-[#EDE2FF] p-4 grid gap-3 text-sm">
 <div className="flex items-center justify-between"><strong>Payment offer</strong><button type="button" disabled={busy} className={btn} onClick={()=>void act('read')}><RefreshCw size={16}/>Refresh</button></div>
 {offer.status==='none' && (payer ? !open ? <button type="button" className={btn} onClick={()=>setOpen(true)}><HandCoins size={18}/>Offer Payment</button> :
 <><label>Skill or service<input className="block bg-white rounded-lg p-2 w-full" value={work} maxLength={120} onChange={e=>setWork(e.target.value)} placeholder="Edit a two minute video"/></label>
 <label>Amount in ₹<input type="number" min={10} max={100000} className="block bg-white rounded-lg p-2 w-full" value={amount} onChange={e=>setAmount(e.target.value)}/></label></> : <p>No payment offer yet. You can continue collaborating.</p>)}
 {offer.work&&<strong>{offer.work}</strong>}
 {valid&&(open||offer.amount)&&<p>Base {money(q.baseAmountPaise)} · 5% each ({money(q.customerFeePaise)} per person). Customer pays {money(q.customerTotalPaise)} · Partner receives {money(q.providerPayoutPaise)}. Test mode only. No real transfer.</p>}
 <div className="flex flex-wrap gap-2">
 {open&&offer.status==='none'&&<><button className={btn} type="button" disabled={busy||!valid||work.trim().length<5} onClick={()=>void act('offer',{amount:base,work})}><HandCoins size={16}/>Send offer</button><button type="button" className={btn} onClick={()=>setOpen(false)}><X size={16}/>Cancel</button></>}
 {offer.status==='pending'&&<>{!payer&&<button type="button" className={btn} disabled={busy} onClick={()=>void act('accept',{amount:offer.amount,version:offer.version})}><Check size={16}/>Accept offer</button>}
 <button className={btn} type="button" disabled={busy} onClick={()=>void act(payer?'withdraw':'decline',{version:offer.version})}><X size={16}/>{payer?'Withdraw offer':'Decline'}</button></>}
 {offer.status==='accepted'&&<p>Accepted · See Payments &amp; History for the separate order.</p>}
 {payer&&offer.canPay&&offer.order&&<button type="button" className={btn} disabled={busy} onClick={async()=>{setBusy(true);const res=await startPayuCheckoutFlow({purpose:'transaction',recordId:offer.order!,getIdToken:()=>user.getIdToken()});if(!res.ok){setMessage(res.message);setBusy(false)}}}><CreditCard size={16}/>Pay via PayU (Test)</button>}
 </div>{message&&<p role="status">{message}</p>}
 </section>
}