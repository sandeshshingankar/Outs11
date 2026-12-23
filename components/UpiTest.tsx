'use client';
import {useState} from 'react';
import {useFirebase} from './FirebaseProvider';
export function UpiTest({kind,base=0,days=1}:{kind:string;base?:number;days?:number}){
 const {user,isAdmin}=useFirebase();
 const [busy,setBusy]=useState(false);
 const [result,setResult]=useState<{id?:string;url?:string;message:string}>({message:''});
 if(!user||!isAdmin)return null;
 async function run(){
  if(!user||busy)return;
  setBusy(true);
  try{
   const r=await fetch('/api/admin/upi-test',{method:'POST',headers:{Authorization:'Bearer '+await user.getIdToken(),'Content-Type':'application/json'},body:JSON.stringify({kind,base,days,id:result.id})});
   const d=await r.json();
   setResult({id:d.id??result.id,url:r.ok?d.url:null,message:r.ok?'Sandbox · '+d.status+' · ₹'+(d.total/100).toFixed(2):d.error});
  }catch{setResult({...result,message:'Status unknown. Check the sandbox dashboard.'})}finally{setBusy(false)}
 }
 return <div className="rounded-xl border-2 border-violet-800 p-3 bg-white text-[#191522] grid gap-2">
 <strong>Admin · UPI test only</strong><span>No funds move. This does not publish a listing.</span>
 <button type="button" className="rounded-lg bg-violet-700 text-white p-3 font-bold" onClick={run} disabled={busy}>{busy?'Checking…':result.id?'Refresh sandbox status':'Test hosted gateway'}</button>
 <output>{result.message}</output>
 {result.url&&<a target="_blank" rel="noopener noreferrer" href={result.url} className="underline">Open sandbox checkout</a>}
 <a target="_blank" rel="noopener noreferrer" className="underline" href={`http://127.0.0.1:18329/gateway-lab?kind=${kind}&base=${base}&days=${days}`}>Test on this laptop with local server running ↗</a></div>;
}
