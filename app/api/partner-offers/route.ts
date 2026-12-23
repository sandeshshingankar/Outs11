import { randomUUID } from 'node:crypto';
import { readObject, throttle } from '@/lib/request-guard';
import { calculateCommissionQuote, validateMarketplaceCompliance } from '@/lib/commission';
import { verifyBearerFirebaseUser, runFirestoreServerTransaction } from '@/lib/server-auth';
import { NextRequest, NextResponse } from 'next/server';

const valid = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v);
export async function POST(req: NextRequest) {
  const user = await verifyBearerFirebaseUser(req.headers.get('authorization'));
  if (!user?.emailVerified) return NextResponse.json({error:'Sign in with a verified email.'},{status:401});
  const limited = throttle(user.uid, 'partner_offers', 30);
  if (limited) return limited;
  const body = await readObject(req);
  if (body instanceof Response) return body;
  const {id, action, amount, version} = body;
  if (!valid(id) || typeof action !== 'string' || !['read','offer','accept','decline','withdraw'].includes(String(action)))
    return NextResponse.json({error:'Invalid request.'},{status:400});
  const result = await runFirestoreServerTransaction(async tx => {
    const t = (await tx.get('transactions/'+id)).data;
    if (!t || t.category !== 'Partner' || t.baseAmountPaise !== 0 || t.state !== 'In Progress' ||
        !valid(t.applicationId) || !valid(t.listingId) || !valid(t.customerId) || !valid(t.providerId) ||
        t.customerId === t.providerId || ![t.customerId,t.providerId].includes(user.uid))
      return {error:'This collaboration is unavailable.'};
    const a = (await tx.get('applications/'+t.applicationId)).data;
    if (!a || a.status !== 'accepted' || a.category !== 'Partner' || a.listingId !== t.listingId ||
        ![a.applicantId,a.listingOwnerId].includes(t.customerId) || ![a.applicantId,a.listingOwnerId].includes(t.providerId))
      return {error:'An accepted Partner request is required.'};
    const path = 'serverPartnerOffers/'+t.applicationId;
    const offer = (await tx.get(path)).data;
    const payer = user.uid === t.customerId;
    if (offer && (offer.parent !== id || offer.payer !== t.customerId || offer.recipient !== t.providerId))
      return {error:'This offer belongs to a different collaboration.'};
    if (action === 'read') {
      if (!offer) return {status:'none'};
      if (offer.status === 'accepted' && valid(offer.order)) {
        const order = (await tx.get('transactions/'+offer.order)).data;
        return {...offer,canPay: payer && order?.state === 'Awaiting Payment' && order.paymentStatus === 'unpaid'};
      }
      return offer;
    }
    if (action === 'offer' && payer && !offer) {
      const work = typeof body.work === 'string' ? body.work.trim() : '';
      if (!Number.isSafeInteger(amount) || typeof amount !== 'number' || amount < 10 || amount > 100000 ||
          work.length < 5 || work.length > 120 || !validateMarketplaceCompliance(work).allowed)
        return {error:'Describe the skill-based work and enter ₹10 to ₹1,00,000.'};
      const data = {parent:id,payer:t.customerId,recipient:t.providerId,work,amount,status:'pending',version:randomUUID()};
      tx.create(path,data);
      return data;
    }
    if (!offer || offer.status !== 'pending' || offer.version !== version)
      return {error:'Offer changed. Refresh to see the latest amount.'};
    if ((action === 'decline' && !payer) || (action === 'withdraw' && payer)) {
      const snap = await tx.get(path);
      if (!snap.updateTime) return {error:'Refresh your offer.'};
      tx.remove(path,snap.updateTime);
      return {status:'none'};
    }
    if (payer || action !== 'accept' || amount !== offer.amount || typeof amount !== 'number')
      return {error:'Only the recipient can accept this exact offer.'};
    const q = calculateCommissionQuote({module:'Partner', baseAmountPaise:amount*100});
    const order = 'partner_'+randomUUID();
    tx.create('transactions/'+order,{
      listingId:t.listingId, applicationId:t.applicationId, category:'Partner',title:offer.work,
      customerId:t.customerId,providerId:t.providerId,customerName:t.customerName,providerName:t.providerName,
      participantIds:[t.customerId,t.providerId],state:'Awaiting Payment',paymentStatus:'unpaid',paymentGateway:'none',
      baseAmountPaise:q.baseAmountPaise,platformRevenuePaise:q.platformRevenuePaise,customerFeePaise:q.customerFeePaise,providerFeePaise:q.providerFeePaise,
      customerTotalPaise:q.customerTotalPaise,providerPayoutPaise:q.providerPayoutPaise,
      workAttachments:[],revisionAttachments:[],handoverPhotos:[],returnPhotos:[],sessionMaterials:[],
      history:[{state:'Awaiting Payment',actorId:user.uid,actorName:t.providerName || 'Partner',timestamp:new Date().toISOString(),note:'Payment offer accepted'}]
    },['createdAt','updatedAt']);
    tx.update(path,{order,status:'accepted'},['order','status']);
    return {...offer,order,status:'accepted'};
  });
  if (!result.ok) return NextResponse.json({error:'Unable to verify the offer. Refresh before retrying.'},{status:503});
  return NextResponse.json(result.result,{status:'error' in result.result ? 409 : 200,headers:{'Cache-Control':'private, no-store'}});
}