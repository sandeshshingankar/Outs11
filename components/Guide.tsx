'use client';
import {auth,db} from '@/lib/firebase';
import {collection,doc,serverTimestamp,writeBatch} from 'firebase/firestore';
import {useState} from 'react';
import {Bot,Send,X,ArrowUpRight} from 'lucide-react';

// Local nearest-example intent classifier. Responses and actions are allowlisted.
const topics = [
 ['task','task|tasks|find campus work|create task|काम शोध|काम पोस्ट|task takaycha|task banav|काम द्या','Browse Tasks or prepare a task. Describe the work, deadline and budget before publishing.','Tasks मध्ये काम शोधा किंवा नवीन कामाचा मसुदा बनवा. पोस्टपूर्वी काम, मुदत आणि बजेट तपासा.','Tasks','Draft task'],
 ['learn','learn|learning|tutor|class|teach|google meet|video call|shikayche|शिकायचं|शिकवायचे|क्लास','Find a tutor in Learn. In an active Learn order, start Google Meet and share its link in Messages.','Learn मध्ये शिक्षक शोधा. सुरू असलेल्या Learn ऑर्डरमधून Google Meet उघडून लिंक Messages मध्ये द्या.','Learn','Draft tutoring offer'],
 ['partner','partner|teammate|collaborate|talent|offer my skills|skill|patanar|सोबती|कौशल्य|पार्टनर','Partner lets you find teammates or offer your skills. Choose free collaboration or a price for a job.','Partner मध्ये टीम शोधा किंवा कौशल्याची पोस्ट बनवा. मोफत काम किंवा कामाची किंमत निवडा.','Partner','Offer skills'],
 ['posts','my posts|my listings|majhi post|माझी पोस्ट|edit post|drafts','My Posts contains your listings, campaign approvals and payment status.','My Posts मध्ये तुमच्या पोस्ट, जाहिराती आणि पेमेंटची स्थिती दिसेल.','My Posts',''],
 ['apply','apply|applications|proposal|अर्ज|अर्जाची स्थिती','Open a listing and choose Apply. Check Applications for your proposal and status.','पोस्ट उघडून Apply निवडा. अर्ज पाहण्यासाठी Applications उघडा.','Applications',''],
 ['payment','payment|pay|refund|money|paisa|paise|razorpay|upi|पैसे|पेमेंट|परतावा','OUTS11 uses Razorpay Test Mode. No real transfers. If verification is pending, check the order before retrying. Never share a PIN or OTP.','सध्या Razorpay Test Mode आहे. खरे पैसे पाठवू नका. पडताळणी बाकी असल्यास पुन्हा पैसे भरू नका. Orders तपासा. PIN किंवा OTP देऊ नका.','Orders','Contact support'],
 ['fees','fees|charges|commission|cost|percentage|किती शुल्क|कमिशन|टक्के','On a ₹1,000 paid job the buyer total is ₹1,050 and the performer share is ₹950. Free collaborations have no fee.','₹१,००० च्या कामात ग्राहकाचे ₹१,०५० व काम करणाऱ्याचे ₹९५० होतात. मोफत कामाला शुल्क नाही.','Orders',''],
 ['chat','chat|message|attachment|send file|photo pathav|मेसेज|चॅट|फोटो','Use Discuss work or Messages. New messages expire 24 hours after Seen or seven days after sending, whichever comes first.','Discuss work किंवा Messages वापरा. नवीन मेसेज Seen नंतर २४ तासांनी किंवा पाठवल्यापासून ७ दिवसांनी, जे आधी येईल तेव्हा दिसेनासा होतो.','Messages',''],
 ['trash','trash|dustbin|restore|recover|undo|deleted posts|कचरापेटी|परत मिळव|डिलीट झालेली','Restore from Trash within 30 days. Restoring does not publish. Delete forever is irreversible.','३० दिवसांत Trash मधून Restore करा. पोस्ट लगेच प्रकाशित होत नाही. Delete forever नंतर परत मिळणार नाही.','Trash',''],
 ['cancel','cancel|delete|remove|delete my task|cancel order|cancel and delete|रद्द|डिलीट|हटव','Open My Posts and choose your post. Cancel first or use Cancel and delete. Pending payments and refunds can block deletion.','My Posts मधून पोस्ट उघडा. Cancel किंवा Cancel and delete वापरा. पेमेंट किंवा रिफंड प्रलंबित असल्यास डिलीट थांबेल.','My Posts','Trash'],
 ['ads','ad|ads|advertise|header|banner|create ad|advertisement|जाहिरात|अ‍ॅड','Use one 4:1 image or video, for example 1600 × 400. Standard ads cost ₹100 per day plus GST. A test payment only gives a private preview.','४:१ फोटो किंवा व्हिडिओ वापरा. उदा. १६०० × ४००. सामान्य जाहिरात ₹१०० प्रतिदिन व GST. टेस्ट पेमेंटनंतर प्रिव्ह्यू फक्त तुम्हाला दिसतो.','Create ad','My Posts'],
 ['account','login|log in|sign up|profile|verify|password|account|लॉगिन|खाते|प्रोफाइल','Check your profile and email verification. If sign-in fails, contact OUTS11 support. Never send a password here.','प्रोफाइल व ईमेल पडताळणी तपासा. लॉगिन होत नसल्यास OUTS11 सपोर्टला कळवा. पासवर्ड पाठवू नका.','Profile','Contact support'],
 ['help','support|complaint|report|help|problem|fraud|madat|तक्रार|मदत|फसवणूक','Contact OUTS11 support for account, safety or transaction problems. Share only the relevant reference number.','खाते, सुरक्षा किंवा व्यवहाराच्या अडचणीसाठी OUTS11 सपोर्ट वापरा. फक्त संबंधित संदर्भ क्रमांक द्या.','Contact support','']
];
const words=(s:string)=>s.toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu,' ').trim().split(/\s+/);
const samples=topics.flatMap(t=>t[1].split('|').map(a=>({t,tokens:words(a)})));
export function answer(q:string){
 const tokens=words(q);
 const allowed=new Set(words('outs11 app platform how can i do what is the a an for my your about on to at where why when how much does it work make add post new search view show check problem issue not working failed pending status please in free paid charge rate send open share get create find help me can you student withdraw find upload requirements size format information learn video tutar link with online fee ads ad paid how to use see book start work my task refund how long time cancel messages takaychi takaycha takayche karayche karaycha pahije karu kase kasa mala maze mazi majhi ahe ka kuthe kay konta kiti sangu sang nahi hot disat kar kr re karaychi chi cha che mi var baddal milnar lagel la madhye keli aahe zala zale pending zaale madhe che ky aahet yet kaay मी मला माझे माझी कसे कसा कशी करायचे करायची आहे नाही येत होते किती कुठे का काय सांगा वापरायचे दिसत नाही करायचा करणे करा वर मध्ये चे ची चा साठी दाखवा शोधा जोडा झाले झाली मिळेल काम पैसे पेमेंट मदत हवी पोस्ट टाकायची तयार मला करायचं परत'));
 for(const sample of samples)for(const word of sample.tokens)allowed.add(word);
 const draft=/^(create task|draft task|offer skills|draft tutoring offer)\s*:/i.test(q.trim());
 if(draft)return topics[/skills/i.test(q.split(':')[0])?2:/tutoring/i.test(q.split(':')[0])?1:0];
 if(tokens.some(x=>!allowed.has(x)))return undefined;
 const set=new Set(tokens);let best=0,row:string[]|undefined;
 for(const {t,tokens} of samples){
   if(!tokens.every(x=>set.has(x)))continue;
   const score=tokens.length+(t[0]==='cancel'||t[0]==='trash'?0.75:t[0]==='fees'?0.5:0);
   if(score>best){best=score;row=t;}
 }
 return row;
}
export function Guide({go}:{go:(label:string,draft:string)=>void}){
 const [open,toggle]=useState(false),[q,set]=useState(''),[asked,ask]=useState('');
 const [ticket,setTicket]=useState(''),[busy,setBusy]=useState(false);
 async function escalate(){
  if(busy||ticket.startsWith('OUT-'))return;
  const u=auth.currentUser;
  if(!u?.emailVerified){setTicket('Sign in with a verified email to contact Admin.');return;}
  if(/\b(?:\d{4,}|otp|password|pin)\b|@/i.test(asked)){setTicket('Remove passwords, OTPs, email addresses and long numbers before sending.');return}
  setBusy(true);
  try{
    const tickets=collection(db,'supportTickets'),id='OUT-'+doc(tickets).id,batch=writeBatch(db);
    batch.set(doc(tickets,id),{owner:u.uid,kind:'Complaint',message:'OUTS11 Help · '+asked,phone:'',slot:'',consent:false,status:'Received',reply:'',createdAt:serverTimestamp(),updatedAt:serverTimestamp()});
    batch.set(doc(db,'supportLimits',u.uid),{at:serverTimestamp(),ticket:id});
    await batch.commit();setTicket(id);
  }catch{setTicket('Could not confirm delivery. Wait one minute and check Support before retrying.')}
  finally{setBusy(false)}
 }
 const mr=/[\u0900-\u097f]|\b(kase|kay|mala|maza|majhi|karu|kiti|kasa|kutha|kuthe|madat|nahi|ahe|kr|paise|takaycha)\b/i.test(asked);
 const topic=answer(asked);
 const actions=topic?topic.slice(4).filter(Boolean):['Contact support'];
 const submit=(value:string)=>{if(busy)return;setTicket('');ask(value.trim());set('')};
 return <><button type="button" className="outs-action outs-primary" onClick={()=>toggle(true)}><Bot size={18}/>Ask OUTS11</button>
 {open&&<div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/45 sm:items-center p-3" onKeyDown={e=>{if(!busy&&e.key==='Escape')toggle(false)}}>
 <section role="dialog" aria-modal="true" aria-label="OUTS11 assistant" className="w-full max-w-lg bg-white rounded-3xl p-5 max-h-[85dvh] overflow-y-auto text-[#211831] shadow-xl">
 <div className="flex items-center justify-between"><strong className="flex gap-2"><Bot/>OUTS11 Assistant</strong><button className="outs-action" aria-label="Close assistant" disabled={busy} onClick={()=>{toggle(false);ask('');set('')}}><X size={17}/></button></div>
 <p className="text-xs my-3">OUTS11 help only · English / मराठी · No passwords, OTPs or bank details</p>
 {!asked&&<div className="flex flex-wrap gap-2">{['Create task: Design a poster','कमिशन किती आहे?','Payment pending','Restore post','Create ad'].map(x=><button className="outs-action" key={x} onClick={()=>submit(x)}>{x}</button>)}</div>}
 {asked&&<><p className="text-right break-words text-sm py-3">{asked}</p><p role="status" className="p-4 rounded-2xl bg-[#f1ebff] text-sm">{topic?topic[mr?3:2]:mr?'मी फक्त OUTS11 बद्दल मदत करतो. तुमचा प्रश्न Admin कडे पाठवू का?':'I can only help with OUTS11. Shall I forward this question to the admin team?'}</p>
 {(!topic||topic[0]==='help')&&<div className="mt-3"><button type="button" className="outs-action outs-primary" disabled={busy||ticket.startsWith('OUT-')} onClick={()=>void escalate()}>{busy?'Sending…':ticket.startsWith('OUT-')?'Sent to Admin':'Send question to Admin'}</button><p className="text-sm break-words" role="status">{ticket}{ticket.startsWith('OUT-')?' · Save this ticket to check the reply in Support.':''}</p></div>}
 <div className="flex flex-wrap gap-2 py-3">{actions.map(label=><button key={label} disabled={busy} className="outs-action" onClick={()=>{toggle(false);go(label,asked);ask('');set('')}}>{label}<ArrowUpRight size={15}/></button>)}</div></>}
 <form className="mt-4 flex gap-2" onSubmit={e=>{e.preventDefault();submit(q)}}><input aria-label="Ask about OUTS11" className="outs-search" value={q} maxLength={350} onChange={e=>set(e.target.value)} placeholder="Ask about OUTS11…"/><button disabled={!q.trim()} aria-label="Ask" className="outs-action outs-primary"><Send size={18}/></button></form>
 </section></div>}</>;
}

