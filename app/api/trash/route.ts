import { NextResponse } from 'next/server';
import { verifyBearerFirebaseUser, getFirestoreDocAsServer, runFirestoreServerTransaction, queryFirestoreCollectionAsServer } from '@/lib/server-auth';
import { findTrackedRazorpayOrdersForRecord, inferOrderState } from '@/lib/razorpay-server';
import { readObject, throttle } from '@/lib/request-guard';

const kinds=['listings','adCampaigns','officialAds'];
const valid=(s:string)=>/^[a-zA-Z0-9_-]{1,128}$/.test(s);
const retention=30*86400000;
const error=(message:string,status=409)=>NextResponse.json({message},{status});
const protectedMsg='A payment, refund or order still needs attention. This item was kept.';
function protectedItem(d:Record<string,unknown>){
  return ['in_progress','completed','closed'].includes(String(d.status)) ||
    !['unpaid','none','not_required','expired','refunded','sandbox_refunded','dev_mock_refunded'].includes(String(d.paymentStatus??d.fundingStatus??'none'));
}
async function change(kind:string,id:string,action:string,key:string,admin:boolean,expiry?:number){
  if (!kinds.includes(kind)||!valid(id)) return 'Invalid item.';
  const path=kind+'/'+id;
  if(action==='purge' && kind!=='officialAds'){
    const ledger=await findTrackedRazorpayOrdersForRecord(kind==='listings'?'listing':'ad',id);
    if(!ledger.ok || ledger.orders.some(o=>!['FAILED','CANCELLED','REFUNDED','EXPIRED'].includes(inferOrderState(o)))) return protectedMsg;
  }
  const out=await runFirestoreServerTransaction(async tx=>{
    const snap=await tx.get(path), d=snap.data;
    if(!d||!snap.updateTime)return 'Item unavailable.';
    if(action==='move'){
      if(!admin && (d.ownerId!==key || kind==='officialAds'))return 'Access denied.';
      if(d.trashKey)return d.trashKey===key?'':'Already removed.';
      if(!admin && !['cancelled','draft','awaiting_payment','rejected'].includes(String(d.status)) && d.moderationStatus!=='rejected')return 'Cancel this post first.';
    } else if(!d.trashKey||d.trashKey!==key||typeof d.trashUntil!=='number')return 'Trash item unavailable.';
    if(expiry!==undefined && (d.trashUntil!==expiry||expiry>Date.now()))return 'Expiry changed.';
    if(action==='restore' && Number(d.trashUntil)<=Date.now())return 'The 30-day restore period has ended.';
    if(action!=='restore' && protectedItem(d))return protectedMsg;
    if(kind==='listings' && action!=='restore'){
      const linked=await tx.get('transactions/'+id);
      if(linked.exists && !['Cancelled','Refunded'].includes(String(linked.data?.state)))return protectedMsg;
    }
    if(action==='purge'){
      tx.remove(path,snap.updateTime);
    } else if(action==='restore'){
      if(kind==='officialAds'){
        if(!admin)return 'Administrator access required.';
        tx.update(path,{status:'active'},['status','moderationStatus','trashKey','trashUntil'],['updatedAt'],snap.updateTime);
        return '';
      }
      tx.update(path,{},['trashKey','trashUntil'],['updatedAt'],snap.updateTime);
    } else {
      const hidden=kind==='listings'?{isPublic:false,...(admin?{moderationStatus:'rejected'}:{})}:
        {status:'rejected',moderationStatus:'rejected'};
      const data={...hidden,trashKey:key,trashUntil:Date.now()+retention};
      tx.update(path,data,Object.keys(data),['updatedAt'],snap.updateTime);
    }
    return '';
  });
  return out.ok?out.result:'Could not save the change. Refresh and retry.';
}

let nextSweep=0;
async function sweep(){
  if(Date.now()<nextSweep)return;
  nextSweep=Date.now()+3600000;
  for(const kind of kinds){
    const rows=await queryFirestoreCollectionAsServer({collectionId:kind,orderByField:'trashUntil',orderDirection:'ASCENDING',limitCount:20});
    if(!rows.ok){nextSweep=0;continue;}
    for(const {id,data} of rows.docs){
      if(typeof data.trashUntil==='number' && data.trashUntil<=Date.now() && typeof data.trashKey==='string'){
        await change(kind,id,'purge',data.trashKey,false,data.trashUntil);
      }
    }
  }
}

export async function POST(req:Request){
  const user=await verifyBearerFirebaseUser(req.headers.get('authorization'));
  if(!user?.emailVerified)return error('Sign in with a verified account.',401);
  const limit=throttle(user.uid,'trash',45);
  if(limit)return limit;
  const input=await readObject(req);
  if(input instanceof Response)return input;
  const {action,kind,id}=input;
  try{
    if(action==='sweep'){await sweep();return NextResponse.json({ok:true});}
    const admin=input.admin===true;
    if(admin&&!user.isAdmin){
      const role=await getFirestoreDocAsServer('admins/'+user.uid);
      if(!role.ok||!role.snapshot?.exists)return error('Administrator access required.',403);
    }
    const key=admin?'admin:'+user.uid:user.uid;
    if(action==='list'){
      const rows=await Promise.all(kinds.map(async collectionId=>{
        const res=await queryFirestoreCollectionAsServer({collectionId,filters:[{fieldPath:'trashKey',value:key}],limitCount:500});
        if(!res.ok)throw Error();
        return res.docs.filter(x=>x.data.trashKey===key && Number(x.data.trashUntil)>Date.now()).map(x=>({
          kind:collectionId,id:x.id,title:String(x.data.title||'Post').slice(0,120),until:Number(x.data.trashUntil)
        }));
      }));
      return NextResponse.json({items:rows.flat().sort((a,b)=>a.until-b.until)});
    }
    if(typeof id!=='string'||typeof kind!=='string'||typeof action!=='string'||!['move','restore','purge'].includes(action)||!kinds.includes(kind)||!valid(id))return error('Invalid action.',400);
    if(action==='purge'){
      const item=await getFirestoreDocAsServer(kind+'/'+id);
      if(item.snapshot?.data?.trashKey!==key)return error('Trash item unavailable.',403);
    }
    const reason=await change(kind,id,action,key,admin);
    return reason?error(reason):NextResponse.json({ok:true});
  }catch{return error('Trash unavailable. Please refresh and retry.',503);}
}

