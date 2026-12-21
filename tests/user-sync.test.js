import {test} from 'node:test';
import assert from 'node:assert/strict';
import {UserSync} from '../src/user-sync.js';
function setup(){
 const server=new Map(),disk=new Map();let offline=false;
 const client=scope=>new UserSync({scope,storage:{getItem:k=>disk.get(k),setItem:(k,v)=>disk.set(k,v)},read:async()=>structuredClone([...server.values()]),write:async(key,value,revision)=>{
  if(offline)throw Error('offline');const old=server.get(key);
  if(old&&(key.startsWith('read:')||old.revision!==revision))return {ok:key.startsWith('read:')||JSON.stringify(old.value)===JSON.stringify(value),row:structuredClone(old)};
  const row={state_key:key,value:structuredClone(value),revision:(old?.revision||0)+1};server.set(key,row);return {ok:true,row:structuredClone(row)};
 }});
 return {client,server,setOffline:v=>offline=v};
}
test('receipts union across devices and legacy imports never erase reads',async()=>{
 const {client}=setup(),phone=client('phone'),pc=client('pc');
 phone.set('read:one',10);pc.set('read:two',20);await Promise.all([phone.flush(),pc.flush()]);
 await Promise.all([phone.load(),pc.load()]);assert.equal(phone.get('read:two'),20);assert.equal(pc.get('read:one'),10);
 pc.set('read:one',99);await pc.flush();assert.equal(pc.get('read:one'),10);
});
test('draft continues on another device and cleared draft propagates',async()=>{
 const {client}=setup(),a=client('a'),b=client('b');a.set('draft:general',{body:'첫 문장',id:'one'});await a.flush();await b.load();
 assert.equal(b.get('draft:general').body,'첫 문장');b.set('draft:general',{body:'다음 문장',id:'two'});await b.flush();await a.load();assert.equal(a.get('draft:general').body,'다음 문장');
 b.set('draft:general',{body:'',id:'clear'});await b.flush();await a.load();assert.equal(a.get('draft:general').body,'');
});
test('simultaneous edits preserve local text and require explicit resolution',async()=>{
 const {client}=setup(),a=client('a'),b=client('b');a.set('draft:t',{body:'base'});await a.flush();await b.load();
 a.set('draft:t',{body:'phone'});b.set('draft:t',{body:'pc'});await a.flush();await b.flush();
 assert.equal(b.get('draft:t').body,'pc');assert.equal(b.conflicts.get('draft:t').value.body,'phone');
 await b.load();assert.equal(b.get('draft:t').body,'pc');await b.resolve('draft:t',true);await a.load();assert.equal(a.get('draft:t').body,'pc');
});
test('offline pending draft survives reload and syncs after reconnect',async()=>{
 const {client,setOffline}=setup(),a=client('a');setOffline(true);a.set('draft:t',{body:'offline'});await a.flush();assert.ok(a.error);
 const restored=client('a');assert.equal(restored.get('draft:t').body,'offline');setOffline(false);await restored.load();assert.equal(restored.pending.size,0);
 const other=client('b');await other.load();assert.equal(other.get('draft:t').body,'offline');
});
test('keystroke during in-flight write is retained with new base revision',async()=>{
 let release;const sync=new UserSync({scope:'a',read:async()=>[],write:(key,value)=>new Promise(resolve=>{release=()=>resolve({ok:true,row:{state_key:key,value,revision:1}});})});
 sync.set('draft:t',{body:'old'});const running=sync.flush();sync.set('draft:t',{body:'new'});release();await running;
 assert.equal(sync.get('draft:t').body,'new');assert.equal(sync.pending.get('draft:t').revision,1);
});
test('other account never loads a pending draft from this account',()=>{
 const {client}=setup();client('user-a:workspace').set('draft:t',{body:'private'});assert.equal(client('user-b:workspace').get('draft:t'),undefined);
});
test('autosaved submission reads the latest revision and preserves both drafts until chosen',async()=>{
 const {client}=setup(),a=client('a'),b=client('b'),key='draft:t';
 const mine={id:'a1',body:'  내 글\n'},theirs={id:'b1',body:'변경된 글'};
 a.set(key,mine);await a.confirmDraft(key,mine);
 await b.load();b.set(key,theirs);await b.flush();
 await assert.rejects(a.confirmDraft(key,mine),/최신 초안/);
 assert.deepEqual(a.get(key),mine);assert.deepEqual(a.conflicts.get(key).value,theirs);
 const restored=client('a');await restored.load();
 assert.deepEqual(restored.get(key),mine);assert.deepEqual(restored.conflicts.get(key).value,theirs);
 b.set(key,{id:'b2',body:''});await b.flush();await restored.load();
 assert.equal(restored.conflicts.get(key).value.body,'');
 await restored.resolve(key,true);await b.load();
 assert.deepEqual(b.get(key),mine);
});
test('a cleared draft or a different ID with identical text must not be resubmitted automatically',async()=>{
 for(const body of ['','글']){
  const {client}=setup(),a=client('a'),b=client('b'),key='draft:general';
  const draft={body:'글',id:'old'};
  a.set(key,draft);await a.flush();await b.load();
  b.set(key,{body,id:'new'});await b.flush();
  await assert.rejects(a.confirmDraft(key,draft),/최신 초안/);
  assert.deepEqual(a.get(key),draft);
  await a.resolve(key,false);assert.equal(a.get(key).id,'new');
 }
});
test('offline draft sync failure never permits submission',async()=>{
 const {client,setOffline}=setup(),a=client('a'),key='draft:event:1',draft={id:'a',body:'작성 중'};
 setOffline(true);a.set(key,draft);
 await assert.rejects(a.confirmDraft(key,draft),/동기화/);
 assert.deepEqual(a.get(key),draft);
});
test('a delayed send check never restores an older draft over a newer local edit',async()=>{
 const {client}=setup(),a=client('a'),key='draft:t';
 const old={body:'이전 글',id:'one'},next={body:'다시 열어 수정한 글',id:'two'};
 a.set(key,old);await a.flush();
 const snapshot=structuredClone(a.remote.get(key));
 let release,started;
 const reading=new Promise(resolve=>{started=resolve;});
 a.read=()=>new Promise(resolve=>{release=resolve;started();});
 const send=a.confirmDraft(key,old);
 await reading;
 a.set(key,next);await a.flush();
 release([snapshot]);
 await assert.rejects(send);
 assert.deepEqual(a.get(key),next);
 assert.equal(a.pending.has(key),false);
 assert.equal(a.conflicts.has(key),false);
});
test('missing or inconsistent draft receipts preserve the pending text for retry',async()=>{
 const key='draft:t',draft={id:'one',body:'한 번만 전송'};
 const row={state_key:key,value:draft,revision:1};
 for(const receipt of [{ok:true},{ok:false,row:null},{ok:true,row:{...row,state_key:'draft:other'}},
   {ok:true,row:{...row,value:{...draft,body:'다른 글'}}},{ok:true,row:{...row,revision:null}}]){
  const {client}=setup(),a=client('a'),write=a.write;
  a.write=async()=>receipt;
  a.set(key,draft);
  await assert.rejects(a.confirmDraft(key,draft));
  assert.deepEqual(a.get(key),draft);
  assert.deepEqual(client('a').get(key),draft);
  assert.equal(a.pending.has(key),true);
  assert.equal(a.conflicts.has(key),false);
  assert.ok(a.error);
  a.write=write;await a.confirmDraft(key,draft);
  assert.equal(a.pending.has(key),false);
  assert.equal(a.error,'');
 }
});
