import {verifyBearerFirebaseUser} from '@/lib/server-auth';
import {resolveSafeUpiGatewayBaseUrl} from '@/lib/payment-config';
import {calculateCommissionQuote} from '@/lib/commission';
import {randomUUID} from 'node:crypto';
const reply=(status:number,data:object)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
export async function POST(req:Request) {
 const user=await verifyBearerFirebaseUser(req.headers.get('authorization'));
 if(!user?.isAdmin)return reply(403,{error:'Admin only'});
 const base=resolveSafeUpiGatewayBaseUrl(process.env.OUTS11_TEST_UPI_URL);
 const key=process.env.OUTS11_TEST_UPI_KEY,secret=process.env.OUTS11_TEST_UPI_SECRET;
 if(!base?.startsWith('https://')||!key?.startsWith('test_key_')||!secret||process.env.OUTS11_ALLOW_LIVE_PAYMENTS==='true')
   return reply(503,{error:'Hosted UPI sandbox is not configured. Use the local sandbox on the test laptop.'});
 const body=await req.json().catch(()=>null);
 if(!body||!['Tasks','Partner','Learn','Ads','Rent'].includes(body.kind)||!Number.isSafeInteger(body.base)||body.base<0||body.base>10000000||!Number.isInteger(body.days)||body.days<1||body.days>60)return reply(400,{error:'Invalid test input'});
 const total=calculateCommissionQuote({module:body.kind==='Rent'?'Tasks':body.kind,baseAmountPaise:body.base,days:body.days}).customerTotalPaise;
 if(total<100||total>10000000)return reply(400,{error:'Test amount out of range'});
 const id=body.id??'outs_test_'+randomUUID();
 if(typeof id!=='string'||!/^outs_test_[a-f0-9-]{36}$/.test(id))return reply(400,{error:'Invalid reference'});
 const headers={'X-Api-Key':key,'X-Api-Secret':secret,'Content-Type':'application/json',Accept:'application/json'};
 async function call(create:boolean){
   const r=await fetch(base+'/api/v1/orders'+(create?'':'/'+id),{method:create?'POST':'GET',headers,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000),body:create?JSON.stringify({client_order_id:id,amount:(total/100).toFixed(2)}):undefined});
   if(!r.ok)throw Error();
   const {success,data:d}=await r.json();
   if(success!==true||d.test!==true||d.environment!=='sandbox'||d.currency!=='INR'||d.client_order_id!==id||typeof d.order_id!=='string'||!d.order_id||!/^\d+(\.\d{1,2})?$/.test(String(d.amount))||Math.round(Number(d.amount)*100)!==total||d.upi_intent!=null||!['pending','paid','expired','failed','under_review'].includes(d.status))throw Error();
   return d;
 }
 try{
   const initial=body.id===undefined?await call(true):null;
   const d=await call(false);
   if(initial&&initial.order_id!==d.order_id)throw Error();
   const url=d.payment_url?new URL(d.payment_url):null;
   return reply(200,{id,total,status:d.status,url:url&&url.origin===new URL(base).origin&&!url.username&&!url.password&&d.status==='pending'?url.href:null});
 }catch{return reply(502,{id,error:'Test order unverified. Check its status before trying again.'})}
}
