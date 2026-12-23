'use client';
import {useState} from 'react';
import {calculateCommissionQuote,formatInrFromPaise as money} from '@/lib/commission';
export default function RentalPreview(){
 const [offer,setOffer]=useState(true),[item,setItem]=useState(''),[rate,setRate]=useState('100'),[days,setDays]=useState('2');
 const amount=Number(rate)*100*Number(days);
 const valid=/^[1-9]\d{0,4}$/.test(rate)&&/^[1-9]\d?$/.test(days)&&Number(days)<=60&&amount<=9523809;
 const quote=calculateCommissionQuote({module:'Tasks',baseAmountPaise:valid?amount:0});
 const control='p-3 bg-white border-2 border-[#191522] rounded-xl w-full block';
 return <div className="rounded-2xl bg-[#eee5ff] text-[#191522] p-4"><div className="max-w-xl mx-auto grid gap-4">
 <div className="flex justify-between font-black"><span>OUTS11 / RENT</span><span className="bg-orange-300 px-3 rounded-full">PREVIEW</span></div>
 <h1 className="font-black text-4xl">Campus rentals</h1>
 <p>Fee estimate only. No payment will be taken.</p>
 <div className="grid grid-cols-2 gap-2">{['Offer an item','Request an item'].map((label,i)=><button key={label} aria-pressed={offer===(i===0)} className={'rounded-xl border-2 p-3 font-bold '+(offer===(i===0)?'bg-violet-700 text-white':'bg-white')} onClick={()=>setOffer(i===0)}>{label}</button>)}</div>
 <label>Item<input className={control} maxLength={80} placeholder="e.g. Scientific calculator" value={item} onChange={e=>setItem(e.target.value)}/></label>
 <div className="grid grid-cols-1 sm:grid-cols-2 gap-3"><label>Daily rate (₹)<input className={control} inputMode="numeric" value={rate} onChange={e=>setRate(e.target.value)}/></label><label>Days<input className={control} inputMode="numeric" value={days} onChange={e=>setDays(e.target.value)}/></label></div>
 <section className="rounded-2xl bg-white p-5 border-2 shadow-[4px_4px_0_#191522] grid gap-2">
 <h2 className="font-black text-xl break-words">{offer?'Offering':'Looking for'} · {item.trim()||'Your item'}</h2>
 {valid?<><p>{days} days × ₹{rate} = {money(amount)}</p><p>Renter pays (+5%) <b>{money(quote.customerTotalPaise)}</b></p><p>Owner receives (−5%) <b>{money(quote.providerPayoutPaise)}</b></p><p>Estimated platform fees {money(quote.platformRevenuePaise)}</p></>:<p role="alert">Enter a whole rupee rate, 1–60 days and a total up to ₹95,238.</p>}
 </section>
 </div></div>
}
