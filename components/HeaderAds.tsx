'use client';

import React, {useEffect, useRef, useState} from 'react';
import {ChevronLeft, ChevronRight, ExternalLink, Pause, Play} from 'lucide-react';
import type {AdCampaignRecord} from './AdsCampaignModal';

export async function checkHeaderFile(file: File, video: boolean) {
  const url = URL.createObjectURL(file);
  const el = video ? document.createElement('video') : new Image();
  try {
    const [width,height] = await new Promise<[number,number]>((resolve,reject)=>{
      const timer = window.setTimeout(()=>reject(new Error()),15000);
      const fail = () => { clearTimeout(timer); reject(new Error()); };
      el.onerror = fail;
      if (el instanceof HTMLVideoElement) {
        el.preload='metadata';
        el.muted=true;
        el.onloadedmetadata=()=>{clearTimeout(timer); resolve([el.videoWidth,el.videoHeight]);};
      } else {
        el.onload=()=>{clearTimeout(timer);resolve([el.naturalWidth,el.naturalHeight]);};
      }
      el.src=url;
    });
    return width>0 && height>0 && Math.abs(width-4*height)<=1 ? '' :
      'Your file is '+width+' × '+height+' px. Export a wide 4:1 header, for example 1600 × 400 px, then try again.';
  } catch {
    return 'Cannot read this media. Choose a playable 4:1 video or image.';
  } finally {
    el.onerror=null;
    el.removeAttribute('src');
    if (el instanceof HTMLVideoElement) el.load();
    URL.revokeObjectURL(url);
  }
}

function destination(value: string) {
  try {
    const url=new URL(value);
    if (url.protocol==='https:' && !url.username && !url.password) return url;
  } catch { /* Keep invalid links inactive. */ }
  return null;
}

export function HeaderAds({ads}:{ads:AdCampaignRecord[]}) {
  const [index,setIndex]=useState(0);
  const [paused,setPaused]=useState(false);
  const [failed,setFailed]=useState('');
  const video=useRef<HTMLVideoElement>(null);
  const total=ads.length;
  const pos=index%Math.max(1,total);
  const ad=ads[pos];
  const creative=ad?.mediaAttachments?.[0];
  const src=creative && /^\/api\/uploads\/[\w-]+$/.test(creative.url) && failed!==ad.id ? creative.url : '';
  const movie=!!src && creative?.kind==='video';
  useEffect(()=>{
    if (typeof window==='undefined' || !window.matchMedia) return;
    const mq=window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply=(matches:boolean)=>{
      if (matches) window.setTimeout(()=>setPaused(true),0);
    };
    apply(mq.matches);
    const onChange=(e:MediaQueryListEvent)=>apply(e.matches);
    mq.addEventListener?.('change',onChange);
    return ()=>mq.removeEventListener?.('change',onChange);
  },[]);
  useEffect(()=>{
    const el=video.current;
    if (!el) return;
    el.muted=true;
    if (paused) el.pause();
    else void el.play().catch(()=>{if (el===video.current && el.paused && !el.error) setPaused(true);});
  },[src,paused,movie]);
  useEffect(()=>{
    if (paused || total<2) return;
    const timer=window.setTimeout(()=>setIndex((pos+1)%total),movie?30000:9000);
    return ()=>window.clearTimeout(timer);
  },[ad?.id,total,pos,paused,movie]);
  if (!ad) return null;
  const preview=ad.paymentMode==='razorpay_test' || ad.paymentMode==='payu_test';
  const url=preview?null:destination(ad.destinationUrl);
  const btn="grid h-9 w-9 place-items-center rounded-full bg-white/10 hover:bg-white/25 focus-visible:outline-2";
  const banner=src ? (movie ?
    <video key={src} ref={video} src={src} muted autoPlay={!paused} playsInline loop={total===1}
      disablePictureInPicture disableRemotePlayback onVolumeChange={e=>{e.currentTarget.muted=true;}}
      onError={()=>setFailed(ad.id)} onEnded={()=>{if(!paused && total>1)setIndex((pos+1)%total);}}
      className="absolute inset-0 h-full w-full object-cover object-center" /> :
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={ad.title} referrerPolicy="no-referrer" onError={()=>setFailed(ad.id)}
      className="absolute inset-0 h-full w-full object-cover object-center" />) :
    <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#6025E8] px-5 text-center">
      <strong className="line-clamp-1 text-lg md:text-3xl">{ad.title}</strong>
      <p className="line-clamp-2 text-sm">{ad.offerText}</p>
    </div>;
  return <section aria-label="Sponsored header" className="w-full shrink-0 overflow-hidden bg-[#191522] border-b-2 border-[#191522] text-white">
    <div className="relative w-full aspect-[4/1] overflow-hidden">
      {url ? <a className="absolute inset-0" aria-label={'Visit '+url.hostname+' · '+ad.title}
        href={url.href} rel="sponsored noopener noreferrer" target="_blank">{banner}</a> : banner}
    </div>
    <div className="flex items-center gap-2 px-3 py-1.5 md:px-6">
      <span className="shrink-0 rounded-full bg-[#FF8500] px-2.5 py-0.5 text-[10px] font-extrabold text-[#191522]">{ad.official?'OUTS11 · Official':preview?'Ad · Private test':'Ad · Sponsored'}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-xs font-bold">{ad.title}</p>
        <p className="hidden truncate text-xs text-white/80 md:block">{preview?'Test payment · Visible only to you':ad.offerText}</p>
      </div>
      {url && <a href={url.href} target="_blank" rel="sponsored noopener noreferrer" aria-label={'Visit '+url.hostname}
        className="flex min-h-9 max-w-[26%] items-center gap-1 text-xs font-bold"><span className="hidden truncate sm:inline">{url.hostname}</span><ExternalLink size={16} /></a>}
      {total>1 && <button type="button" className={btn} aria-label="Previous ad" onClick={()=>setIndex((pos+total-1)%total)}><ChevronLeft size={16}/></button>}
      {(movie || total>1) && <button type="button" className={btn} aria-label={paused?'Play ad':'Pause ad'} onClick={()=>setPaused(!paused)}>{paused?<Play size={15}/>:<Pause size={15}/>}</button>}
      {total>1 && <button type="button" className={btn} aria-label="Next ad" onClick={()=>setIndex((pos+1)%total)}><ChevronRight size={16}/></button>}
    </div>
  </section>;
}

