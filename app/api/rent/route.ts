import {randomUUID} from 'node:crypto';
import {verifyBearerFirebaseUser,queryFirestoreCollectionAsServer,runFirestoreServerTransaction} from '@/lib/server-auth';
import {items,places} from '@/lib/rent';
import {validateMarketplaceCompliance} from '@/lib/commission';
export const dynamic='force-dynamic';
const reply=(code:number,data:object)=>Response.json(data,{status:code,headers:{'Cache-Control':'private, no-store'}});
const fail=(error:string,status=400)=>reply(status,{error});
const unavailable=()=>fail('Rent is temporarily unavailable. Please refresh.',503);
const validId=(x:unknown)=>typeof x==='string'&&/^[a-f0-9-]{36}$/.test(x);
const listings='rentItemsV1', requests='rentRequestsV1';
const actor=(req:Request)=>verifyBearerFirebaseUser(req.headers.get('authorization'));
export async function GET(req:Request){
 try{
 const u=await actor(req);
 const query=(collectionId:string,fieldPath:string,value:string)=>queryFirestoreCollectionAsServer({collectionId,filters:[{fieldPath,value}],limitCount:250});
 const read=()=>Promise.all([query(listings,'state','open'),u&&query(listings,'owner',u.uid),u&&query(requests,'owner',u.uid),u&&query(requests,'sender',u.uid)] as const);
 let results=await read().catch(()=>null);
 if(!results||results.some(q=>q&&!q.ok&&q.status>=500)){
   await new Promise(resolve=>setTimeout(resolve,350));
   results=await read();
 }
 const [open,own,inbox,outbox]=results;
 if(!open.ok||[own,inbox,outbox].some(q=>q&&!q.ok))return unavailable();
 const rows=new Map([...open.docs,...own?.docs??[]].map(x=>[x.id,x]));
 const missing=(outbox?.docs??[]).filter(x=>!rows.has(String(x.data.listing)));
 const ads=[...rows.values(),...missing.map(x=>({...x,id:String(x.data.listing),data:{...x.data,state:'closed'} as Record<string,unknown>}))].sort((a,b)=>Number(b.data.created)-Number(a.data.created));
 return reply(200,{ads:ads.filter(x=>x.data.owner===u?.uid||x.data.sender===u?.uid||outbox?.docs.some(r=>r.data.listing===x.id)||Date.parse(x.data.pickup+'+05:30')>Date.now()).map(({id,data:d})=>{
 const mine=u?.uid===d.owner;
 const associated=(mine?inbox:outbox)?.docs.filter(x=>x.data.listing===id)??[];
 return {id,item:d.item,pickup:d.pickup,title:d.title,kind:d.kind,place:d.place,rate:d.rate,days:d.days,state:d.state,mine,sent:!mine&&associated.length>0,requests:associated.map(x=>({id:x.id,days:x.data.duration,code:x.data.state==='accepted'?x.data.code:undefined,state:x.data.state==='pending'&&d.state!=='open'?'closed':x.data.state}))};
 })});
 }catch{return unavailable()}
}
export async function POST(req:Request){
 try{
 const u=await actor(req);
 if(!u?.emailVerified)return fail('Sign in with a verified email.',403);
 const b=await req.json().catch(()=>null);
 if(!b||typeof b.action!=='string')return fail('Invalid request.');
 const {action,item,kind,rate,days,place,title,pickup}=b;
 if(action==='post'){
 if(typeof pickup!=='string'||!/^20[0-9]{2}-[0-9]{2}-[0-9]{2}T(0[8-9]|1[0-8]):[0-5][0-9]$/.test(pickup)||!Number.isFinite(Date.parse(pickup+'+05:30'))||Date.parse(pickup+'+05:30')<=Date.now())return fail('Choose a future campus pickup time between 8 am and 6:59 pm IST.');
 if(!items.includes(item)||!places.includes(place)||!['Offer','Wanted'].includes(kind)||!Number.isInteger(rate)||rate<0||rate>10000||!Number.isInteger(days)||days<1||days>60||rate*days>95000||typeof title!=='string'||!/^([a-zA-Z0-9 -]{2,60})$/.test(title)||title.trim().length<2||title.replace(/\D/g,'').length>6||!validateMarketplaceCompliance(title).allowed)return fail('Check the item details. Use a short model name without contact details and a total below ₹95,001.');
 }else if(!validId(b.id))return fail('Invalid listing.');
 const id=action==='post'?randomUUID():b.id;
 const ref=listings+'/'+id;
 const result=await runFirestoreServerTransaction(async tx=>{
 const me=(await tx.get('users/'+u.uid)).data;
 if(!me||me.isSuspended===true)return 'Account unavailable.';
 if(action==='post'||action==='send'){
 if(!u.isAdmin&&me.studentVerificationStatus!=='verified')return 'Verify your college ID before posting or requesting.';
 const limit='rentLimitsV1/'+u.uid;
 const last=(await tx.get(limit)).data;
 if(Number(last?.at)>Date.now()-10000)return 'Please wait 10 seconds before submitting again.';
 if(action==='post'){
 tx.create(ref,{owner:u.uid,item,title:title.trim(),kind,rate,days,place,pickup,state:'open',created:Date.now()});
 tx.set(limit,{at:Date.now()});return '';
 }
 }
 const ad=(await tx.get(ref)).data;
 if(!ad)return 'Listing not found.';
 const owner=ad.owner===u.uid;
 if(action==='close'&&(owner||u.isAdmin)&&ad.state!=='closed'){
 tx.set(ref,{...ad,state:'closed'});return '';
 }
 if(ad.state!=='open')return 'This item is no longer open.';
 if(action==='send'){
 if(Date.parse(ad.pickup+'+05:30')<=Date.now())return 'Pickup time has passed.';
 if(owner||!Number.isInteger(days)||days<1||days>Number(ad.days))return 'Invalid request or duration.';
 const person=(await tx.get('users/'+ad.owner)).data;
 if(!person||person.isSuspended||[person.blockedUsers,me.blockedUsers].some((v,i)=>Array.isArray(v)&&v.includes(i?ad.owner:u.uid)))return 'Request unavailable.';
 const key=requests+'/'+id+'_'+u.uid;
 if((await tx.get(key)).exists)return 'You already replied to this listing.';
 tx.create(key,{...ad,listing:id,sender:u.uid,duration:days,state:'pending',created:Date.now()});
 tx.set('rentLimitsV1/'+u.uid,{at:Date.now()});return '';
 }
 if(typeof b.request!=='string'||!b.request.startsWith(id+'_')||!/^[-a-zA-Z0-9_]{37,166}$/.test(b.request))return 'Invalid request.';
 const key=requests+'/'+b.request;
 const r=(await tx.get(key)).data;
 if(!r||r.listing!==id||r.state!=='pending')return 'Request is no longer pending.';
 if(action==='withdraw'&&r.sender===u.uid){tx.set(key,{...r,state:'withdrawn'});return ''}
 if(!owner||!['accept','decline'].includes(action))return 'Only the poster can respond.';
 if(action==='accept'){
 if(Date.parse(ad.pickup+'+05:30')<=Date.now())return 'Pickup time has passed.';
 if(ad.rate!==0)return 'Paid bookings are unavailable.';
 tx.set(ref,{...ad,state:'reserved'});
 }
 tx.set(key,{...r,code:action==='accept'?randomUUID().slice(0,8):'',state:action==='accept'?'accepted':'declined'});return '';
 });
 if(!result.ok)return unavailable();
 return result.result?fail(result.result,409):reply(200,{ok:true});
 }catch{return unavailable()}
}
