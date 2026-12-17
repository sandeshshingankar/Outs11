import { initializeApp } from 'firebase/app';
import {getFirestore,connectFirestoreEmulator,collection,doc,writeBatch,getDocFromServer,updateDoc,query,limit,getDocs,serverTimestamp,setLogLevel,terminate} from 'firebase/firestore';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
setLogLevel('silent');
const key=randomUUID(), dbs=[];
function db(id,verified=true,admin=false){
 const db=getFirestore(initializeApp({projectId:'demo-outs11'},id));dbs.push(db);
 connectFirestoreEmulator(db,'127.0.0.1',18682,{mockUserToken:{sub:id,email_verified:verified,email:admin?readFileSync('firestore.rules','utf8').match(/token.email == '([^']+)'/)[1]:id+'@example.invalid'}});
 return db;
}
const user=db(key),other=db('other'+key),staff=db('staff'+key,true,true),unverified=db('new'+key,false);
const ref=(d,id)=>doc(d,'supportTickets',id);
const id=()=> 'OUT-'+doc(collection(user,'supportTickets')).id;
const code=id();
function file(d,uid,number,consent=true){
 const b=writeBatch(d);b.set(ref(d,number),{owner:uid,createdAt:serverTimestamp(),updatedAt:serverTimestamp(),message:'Test account',status:'Received',kind:'Callback',phone:'9000000000',slot:'10am–1pm',consent,reply:''});
 b.set(doc(d,'supportLimits',uid),{at:serverTimestamp(),ticket:number});return b.commit()
}
const denied=p=>assert.rejects(p,e=>e.code==='permission-denied');
try{
 await denied(file(unverified,'new'+key,id()));await denied(file(user,key,id(),false));await file(user,key,code);
 console.log('PASS verified callback, no consent and unverified denied');
 await denied(file(user,key,id()));await denied(getDocFromServer(ref(other,code)));await denied(getDocs(query(collection(other,'supportTickets'),limit(25))));
 const patch={status:'Resolved',updatedAt:serverTimestamp(),reply:'Done',phone:'',slot:''};await denied(updateDoc(ref(user,code),patch));
 console.log('PASS rate limit, cross-user reads, list and forged status denied');
 assert((await getDocs(query(collection(staff,'supportTickets'),limit(25)))).size>0);
 await updateDoc(ref(staff,code),patch);const t=(await getDocFromServer(ref(user,code))).data();assert.equal(t.phone,'');assert.equal(t.status,'Resolved');console.log('PASS admin queue, response, owner lookup and removal of callback number')
}finally{await Promise.all(dbs.map(d=>terminate(d)))}
