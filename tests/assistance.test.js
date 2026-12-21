import test from 'node:test';
import assert from 'node:assert/strict';
import {assistPanel,listHTML,overview} from '../src/assist.js';
import {openDoorayReview} from '../src/dooray.js';

const t={id:'review',title:'현장 준비',revision:1,status:'review',remaining_action:'준비',next_action:'일정 확인'};
const row={id:'row',title:'메신저 초안',recipient:'업무 담당',task_id:t.id,kind:'message',state:'ready',draft:'사례 <img src=x>',revision:1,task_revision:1};
const list={id:'list',task_id:'b',state:'suggested',kind:'list',title:'검토표',items:['검토'],checked:[]};
const state={messages:[],events:[],tasks:[t,{id:'b',status:'doing',title:'현장'}],assists:[row,list]};

test('review candidates appear in AI inbox without inflating progress or counting suggestions',()=>{
 const view=overview(state);
 assert.equal(view.count,1);assert.equal(view.messageCount,1);
 assert.match(listHTML(state,'requests'),/data-open-record="review"/);
 assert.match(listHTML(state,'remaining'),/확정 업무 1/);
 assert.doesNotMatch(listHTML(state,'remaining'),/data-open-record="review"/);
 assert.match(view.summary(t),/미발송/);
 const output=assistPanel(state,{}, {task:t});
 assert.match(output,/&lt;img/);assert.doesNotMatch(output,/<img/);
 assert.match(output,/기존 계획 · 일정 확인/);
 assert.doesNotMatch(output,/data-help-action="connect"/);
});
test('a new revision invalidates an earlier notice and demo never offers a real connection',()=>{
 const context={confirm:new Map([[row.id,row.revision]])};
 const confirm=assistPanel(state,context,{task:t});
 assert.match(confirm,/다한닷 · 발송 전 안내/);assert.match(confirm,/data-help-action="connect"/);
 const changed=assistPanel({...state,assists:[{...row,revision:2}]},context,{task:t});
 assert.doesNotMatch(changed,/data-help-action="connect"/);
 assert.doesNotMatch(assistPanel(state,{...context,demo:true},{task:t}),/data-help-action="connect"/);
});
test('delivered and unknown results stay distinct; suggestions and completed work are not outstanding',()=>{
 const view=overview({...state,assists:[{...row,state:'unknown'},{...list,state:'done'}]});
 assert.equal(view.count,1);assert.equal(view.messageCount,0);assert.match(view.summary(t),/확인 필요/);
 const out=assistPanel({...state,assists:[{...row,state:'sent',sent_at:new Date().toISOString()}]}, {},{task:t});
 assert.match(out,/발송 완료/);assert.doesNotMatch(out,/data-help-action="confirm"/);
});
function fixture({fail=false,active=()=>true}={}){
 let receive,close;
 const sent=[],updates=[],notes=[];
 const port={onMessage:{addListener:f=>receive=f},onDisconnect:{addListener:f=>close=f},disconnect:()=>{},postMessage:m=>sent.push(m)};
 const patch=async(a,change)=>{updates.push(change);if(fail)throw Error('stale');return {...a,...change,revision:a.revision+1};};
 const end=openDoorayReview({row,active,connect:()=>port,patch,notify:n=>notes.push(n),uuid:()=>'one'});
 const send=(type,data={})=>receive({requestId:'one',type,...data});
 const claim=(data={})=>send('claim',{recipient:{id:'room:1',name:'담당자',email:''},sender:{id:'sender:2'},text:row.draft,...data});
 return {sent,updates,notes,send,claim,close,end};
}
test('viewing a prepared request never claims a send and a different request cannot confirm',async()=>{
 const f=fixture();
 await f.send('ready');await f.claim({requestId:'other'});await f.send('result',{status:'cancelled'});
 assert.equal(f.sent.length,1);assert.deepEqual(f.updates,[]);
});
test('only a matching confirmation and a single successful revision claim can authorize transmission',async()=>{
 const f=fixture();await f.send('ready');
 await Promise.all([f.claim(),f.claim()]);
 assert.equal(f.sent.filter(m=>m.ok===true).length,1);
 assert.equal(f.updates[0].state,'sending');
 await f.send('result',{status:'sent',code:'verified'});
 await f.send('result',{status:'sent',code:'verified'});
 assert.deepEqual(f.updates.map(x=>x.state),['sending','sent']);
});
test('changed draft, closed board and stale DB version cannot authorize',async()=>{
 const changed=fixture();await changed.send('ready');await changed.claim({text:'변경'});assert.equal(changed.sent.length,1);
 let active=true;const f=fixture({active:()=>active});await f.send('ready');active=false;await f.claim();
 assert.equal(f.updates.length,0);
 const stale=fixture({fail:true});await stale.send('ready');await stale.claim();
 assert.equal(stale.sent.at(-1).ok,false);
});
test('a dropped connection after approval remains unknown, without retry',async()=>{
 const f=fixture();await f.send('ready');await f.claim();f.close();await new Promise(r=>setImmediate(r));
 assert.deepEqual(f.updates.map(x=>x.state),['sending','unknown']);
 assert.equal(f.sent.length,2);
});
test('do not treat unverified success as proof; definite rejection can only be retried after a new request',async()=>{
 for(const [status,expected] of [['sent','unknown'],['unknown','unknown'],['failed','ready']]){
  const f=fixture();await f.send('ready');await f.claim();await f.send('result',{status});
  assert.equal(f.updates.at(-1).state,expected);assert.equal(f.sent.length,2);
 }
});
test('no companion is a visible no-send outcome',()=>{
 let notice;
 openDoorayReview({row,active:()=>true,patch:assert.fail,notify:m=>notice=m,connect:()=>{throw Error('No extension');}});
 assert.match(notice,/미발송/);
});
