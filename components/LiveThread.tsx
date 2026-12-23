'use client';
import React,{useEffect,useRef,useState} from 'react';
import {Paperclip,Send,X} from 'lucide-react';
import type {User} from 'firebase/auth';
import {doc,onSnapshot,collection,query,orderBy,limit,serverTimestamp,Bytes,writeBatch,getDocFromServer,updateDoc,Timestamp} from 'firebase/firestore';
import {db} from '@/lib/firebase';
import {detectOffPlatformPaymentSignal,OFF_PLATFORM_WARNING_COPY,checkActionRateLimit} from '@/lib/safety';

const max=700*1024;
async function validate(file:File){
 if(!file.size||file.size>max||file.name.length>130||/[\\/\u0000-\u001f\u202a-\u202e]/.test(file.name))throw Error();
 const head=new Uint8Array(await file.slice(0,12).arrayBuffer());
 const ext=file.name.toLowerCase().split('.').pop();
 const has=(...bytes:number[])=>bytes.every((b,i)=>head[i]===b);
 if(ext==='png'&&has(137,80,78,71,13,10,26,10))return 'image/png';
 if((ext==='jpg'||ext==='jpeg')&&has(255,216,255))return 'image/jpeg';
 if(ext==='pdf'&&has(37,80,68,70,45))return 'application/pdf';
 if(ext==='txt'&&!head.includes(0))return 'text/plain';
 throw Error();
}
type Header={id:string;sender:string;sent:number;seen:number};
type Content={text:string;file?:File};
const day=86400000;
const expires=(m:Header)=>Math.min(m.sent+7*day,m.seen?m.seen+day:Infinity);
function SharedFile({file}:{file:File}){
 const ref=useRef<HTMLAnchorElement>(null);
 useEffect(()=>{
   const a=ref.current;if(!a)return;
   const url=URL.createObjectURL(file);a.href=url;
   const image=a.querySelector('img');if(image)image.src=url;
   return()=>URL.revokeObjectURL(url);
 },[file]);
 return <a ref={ref} download={file.name} className="block text-xs underline break-all py-2">
 {file.type.startsWith('image/')&&<img alt="Shared reference" className="max-h-48 rounded-xl mb-2"/>}
 Download {file.name} · {Math.ceil(file.size/1024)} KB</a>
}
async function shrink(f:File){
 if(f.size<=max)return f;
 if(!/\.(png|jpe?g)$/i.test(f.name)||f.size>12*1024*1024)throw Error();
 const image=await createImageBitmap(f);
 try{
  const canvas=document.createElement('canvas'),scale=Math.min(1,1400/Math.max(image.width,image.height));
  canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));
  const ctx=canvas.getContext('2d');if(!ctx)throw Error();
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
  for(const quality of [.84,.65,.45]){
   const blob=await new Promise<Blob|null>(r=>canvas.toBlob(r,'image/jpeg',quality));
   if(blob&&blob.size<=max)return new File([blob],'reference.jpg',{type:'image/jpeg'});
  }
  throw Error();
 }finally{image.close()}
}
function Bubble({room,m,uid}:{room:string;m:Header;uid:string}){
 const ref=useRef<HTMLDivElement>(null);
 const [body,setBody]=useState<Content>(),[failed,setFailed]=useState(false);
 const mine=m.sender===uid;
 useEffect(()=>{
  let active=true;
  getDocFromServer(doc(db,'conversations',room,'contents',m.id)).then(async snap=>{
   const data=snap.data();if(!data)throw Error();
   let file:File|undefined;
   if(data.bytes?.length||data.bytes instanceof Bytes){
     const blob=new File([data.bytes.toUint8Array()],data.name);
     file=new File([blob],blob.name,{type:await validate(blob)});
   }
   if(active)setBody({text:data.text,file});
  }).catch(()=>{if(active)setFailed(true)});
  return()=>{active=false};
 },[room,m.id]);
 useEffect(()=>{
  if(!body||mine||m.seen||!ref.current)return;
  let visible=false,done=false;
  const check=()=>{
   if(!visible||done||document.visibilityState!=='visible'||!document.hasFocus())return;
   done=true;
   void updateDoc(doc(db,'conversations',room,'receipts',m.id),{seenAt:serverTimestamp()}).catch(()=>{done=false});
  };
  const observer=new IntersectionObserver(([e])=>{visible=e.isIntersecting&&e.intersectionRatio>=0.15;check()},{threshold:[0,0.15]});
  observer.observe(ref.current);window.addEventListener('focus',check);document.addEventListener('visibilitychange',check);
  return()=>{observer.disconnect();window.removeEventListener('focus',check);document.removeEventListener('visibilitychange',check)};
 },[body,mine,m.id,m.seen,room]);
  if (!body) return <p className="text-xs text-center text-[#191522]/55">{failed ? 'Message unavailable. Reopen this conversation to retry.' : 'Loading…'}</p>;
  return (
    <div
      ref={ref}
      className={
        'max-w-[86%] w-fit rounded-2xl px-4 py-2.5 break-words text-sm ' +
        (mine
          ? 'ml-auto bg-[#6025E8] text-white border-2 border-[#191522] shadow-[2px_2px_0_#191522] font-medium rounded-br-sm'
          : 'bg-white text-[#191522] border-2 border-[#191522] shadow-[2px_2px_0_#191522] rounded-bl-sm')
      }
    >
      {/^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(body.text) ? (
        <a href={body.text} target="_blank" rel="noopener noreferrer" className="font-bold underline">
          Join Google Meet ↗
        </a>
      ) : (
        <span className="whitespace-pre-wrap">{body.text}</span>
      )}
      {body.file && <SharedFile file={body.file} />}
      {detectOffPlatformPaymentSignal(body.text).flagged && (
        <p className={`text-xs font-semibold mt-1 ${mine ? 'text-[#FEF08A]' : 'text-[#92400E]'}`}>{OFF_PLATFORM_WARNING_COPY}</p>
      )}
      <p className={`mt-1 text-[10px] font-medium text-right ${mine ? 'text-white/80' : 'text-[#191522]/55'}`}>
        {new Date(m.sent).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}{' '}
        {mine && (m.seen ? '· ✓✓ Seen' : '· ✓ Sent')}
      </p>
    </div>
  );
}
export function LiveThread({ room, user }: { room: string; user: User }) {
  const [messages, setMessages] = useState<Header[]>([]),
    [text, setText] = useState(''),
    [file, setFile] = useState<File>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [count, setCount] = useState(25);
  const box = useRef<HTMLDivElement>(null);
  const last = messages.at(-1)?.id;
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [last]);
  useEffect(() => {
    let all: Header[] = [];

    const refresh = () => {
      const now = Date.now();
      setMessages(all.filter((m) => expires(m) > now));
    };
    const stop = onSnapshot(
      query(collection(db, 'conversations', room, 'receipts'), orderBy('sentAt', 'desc'), limit(count)),
      { includeMetadataChanges: true },
      (snap) => {
        if (snap.metadata.fromCache) return;
        all = snap.docs
          .flatMap((d) => {
            const x = d.data();
            return x.sentAt instanceof Timestamp ? [{ id: d.id, sender: x.sender, sent: x.sentAt.toMillis(), seen: x.seenAt?.toMillis() || 0 }] : [];
          })
          .reverse();
        refresh();
      },
      () => {
        all = [];
        setMessages([]);
        setError('Unable to open chat. Check your access.');
      }
    );
    const tick = setInterval(refresh, 5000);
    return () => {
      stop();
      clearInterval(tick);
    };
  }, [room, count]);
  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (busy || (!text.trim() && !file)) return;
    if (!navigator.onLine) {
      setError('Reconnect to send. Your recipient can be offline.');
      return;
    }
    if (!checkActionRateLimit('live_' + user.uid, 15000, 8).allowed) {
      setError('Wait a few seconds before sending again.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const parent = doc(db, 'conversations', room),
        meta = doc(collection(parent, 'receipts')),
        batch = writeBatch(db);
      batch.set(meta, { sender: user.uid, sentAt: serverTimestamp(), seenAt: null });
      batch.set(doc(parent, 'contents', meta.id), {
        text: text.trim(),
        name: file?.name || '',
        bytes: file ? Bytes.fromUint8Array(new Uint8Array(await file.arrayBuffer())) : null,
      });
      batch.update(parent, { updatedAt: serverTimestamp() });
      await batch.commit();
      setText('');
      setFile(undefined);
    } catch {
      setError('Not sent. Check your connection and conversation access.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[#FFF9EE] text-[#191522]">
      <p className="text-[11px] font-medium text-center p-2 bg-[#EDE2FF]/70 border-b border-[#191522]/15 text-[#191522]/75">
        Visible for 24 hours after Seen, up to 7 days from sending. Recipients can save copies.
      </p>
      <div ref={box} role="log" className="flex-1 min-h-0 overflow-auto p-4 space-y-3">
        {messages.length >= count && (
          <button
            type="button"
            className="text-xs font-extrabold text-[#6025E8] hover:underline cursor-pointer"
            onClick={() => setCount((c) => c + 25)}
          >
            Earlier messages
          </button>
        )}
        {!messages.length && (
          <div className="text-center text-sm p-6 text-[#191522]/70">
            <b className="text-[#191522] block mb-1">Discuss the work</b>
            <p className="text-xs">Ask a question or share a reference image. Your message will be waiting when they return.</p>
          </div>
        )}
        {messages.map((m) => (
          <Bubble key={m.id} room={room} m={m} uid={user.uid} />
        ))}
      </div>
      {error && (
        <p role="alert" className="text-xs text-[#991B1B] font-bold px-4 py-1.5 bg-[#FEE2E2] border-t border-[#DC2626]">
          {error}
        </p>
      )}
      {file && (
        <button
          type="button"
          disabled={busy}
          className="text-xs text-[#6025E8] font-bold truncate text-left px-4 py-1 cursor-pointer bg-[#EDE2FF]/60"
          onClick={() => setFile(undefined)}
        >
          {file.name} <X className="inline w-4" /> Remove
        </button>
      )}
      {detectOffPlatformPaymentSignal(text).flagged && (
        <p className="px-3 py-1 text-xs font-semibold text-[#92400E] bg-[#FEF3C7] border-t border-[#D97706]">{OFF_PLATFORM_WARNING_COPY}</p>
      )}
      <form onSubmit={send} className="flex gap-2 items-center border-t-2 p-3 border-[#191522] bg-white">
        <label className="cursor-pointer p-2.5 rounded-xl border-2 border-[#191522] bg-[#FFF9EE] text-[#191522] hover:bg-[#EDE2FF] transition-colors" title="JPG, PNG, PDF, TXT">
          <Paperclip size={18} />
          <input
            type="file"
            className="sr-only"
            aria-label="Attach image or document"
            disabled={busy}
            accept=".jpg,.jpeg,.png,.pdf,.txt"
            onChange={async (e) => {
              const raw = e.target.files?.[0];
              e.target.value = '';
              if (!raw) return;
              setBusy(true);
              try {
                const f = await shrink(raw);
                const type = await validate(f);
                setFile(new File([f], f.name, { type }));
                setError('');
              } catch {
                setFile(undefined);
                setError('Use JPG or PNG up to 12 MB for compression, or PDF/TXT up to 700 KB. Final size must fit 700 KB.');
              } finally {
                setBusy(false);
              }
            }}
          />
        </label>
        <input
          aria-label="Message"
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={busy}
          maxLength={1500}
          placeholder="Message or Google Meet link"
          className="flex-1 min-w-0 rounded-full border-2 border-[#191522] bg-[#FFF9EE] text-[#191522] placeholder:text-[#191522]/45 px-4 py-2.5 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[#6025E8]"
        />
        <button
          disabled={busy || (!text.trim() && !file)}
          aria-label="Send"
          className="bg-[#6025E8] text-white border-2 border-[#191522] shadow-[2px_2px_0_#191522] disabled:opacity-40 rounded-full p-2.5 cursor-pointer hover:bg-[#4F1CC4] transition-colors"
        >
          <Send size={17} />
        </button>
      </form>
    </div>
  );
}
