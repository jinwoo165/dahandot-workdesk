import test from 'node:test';
import assert from 'node:assert/strict';
import {freshKey} from '../src/freshness.js';
import {visibleAgenda,visibleFiles} from '../src/item-visibility.js';
import {panelReceipt,isPanelAddition,seedPanelReads} from '../src/panel-unread.js';
import {UserSync} from '../src/user-sync.js';

const today='2026-12-29';
const event=(id,fields={})=>({id,start_at:today+'T09:00:00+09:00',end_at:today+'T11:00:00+09:00',...fields});
const file=(id,item_id,stamp,drive_id='drive')=>({id,drive_id,item_id,changed_at:stamp});
const stamp='2026-12-28T11:00:00Z',next='2026-12-29T11:00:00Z';
function device(rows){
 return new UserSync({scope:'test',read:async()=>[...rows.values()],write:async(key,value)=>{
  if(!rows.has(key))rows.set(key,{state_key:key,value,revision:1});
  return {ok:true,row:rows.get(key)};
 }});
}
const unread=(sync,kind,item)=>isPanelAddition(kind,item,sync)&&!sync.get('read:'+freshKey(...panelReceipt(kind,item)));
test('first complete lists set a shared baseline, without creating individual read receipts',async()=>{
 const rows=new Map(),one=device(rows);
 await seedPanelReads(one,[event('old')],[file(3,'old',stamp)]);
 assert.equal(rows.size,2);
 const two=device(rows);await two.load();
 await seedPanelReads(two,[event('old'),event('new')],[file(4,'old',next)]);
 assert.equal(unread(two,'event',event('old',{source_at:next})),false);
 assert.equal(unread(two,'file',file(3,'old',stamp)),false);
 assert.equal(unread(two,'event',event('new')),true);
 assert.equal(unread(two,'file',file(4,'old',next)),true);
});
test('failed file read defers its baseline, empty and retry are distinct',async()=>{
 const rows=new Map(),sync=device(rows);
 await seedPanelReads(sync,[],null);
 assert.equal(rows.size,1);
 assert.equal(unread(sync,'file',file(9,'item',stamp)),false);
 await seedPanelReads(sync,[],[]);
 assert.equal(rows.size,2);
 assert.equal(unread(sync,'file',file(9,'item',stamp)),true);
});
test('opening one event or file is private to its ID and revision and persists across devices',async()=>{
 const rows=new Map(),a=device(rows);await seedPanelReads(a,[],[]);
 const first=file(1,'doc',stamp);
 assert.deepEqual(panelReceipt('file',first),['file','drive:doc',stamp]);
 a.set('read:'+freshKey(...panelReceipt('event',event('E'))),1);
 a.set('read:'+freshKey(...panelReceipt('file',first)),1);
 await a.flush();
 const b=device(rows);await b.load();
 assert.equal(unread(b,'event',event('E',{start_at:next,source_at:next})),false);
 assert.equal(unread(b,'event',event('F')),true);
 assert.equal(unread(b,'file',{...first,observed_at:next}),false);
 assert.equal(unread(b,'file',file(2,'doc',stamp,'other')),true);
 assert.equal(unread(b,'file',file(3,'doc',next)),true);
});
test('count only visible agenda rows and latest file revisions',async()=>{
 const sync=device(new Map());await seedPanelReads(sync,[],[]);
 const events=[event('a'),event('b'),event('c',{excluded:true}),event('d',{status:'cancelled'}),event('e',{start_at:'2027-03-01T10:00:00Z',end_at:'2027-03-01T12:00:00Z'})];
 const hidden=[{kind:'agenda',item_id:'b',hidden_at:stamp},{kind:'file',drive_id:'drive',item_id:'other',hidden_at:stamp}];
 assert.deepEqual(visibleAgenda(events,hidden,today).filter(e=>unread(sync,'event',e)).map(e=>e.id),['a']);
 const files=[file(1,'doc',stamp),file(2,'doc',next),file(3,'other',stamp)];
 assert.deepEqual(visibleFiles(files,hidden,new Date(next)).filter(f=>unread(sync,'file',f)).map(f=>f.id),[2]);
});
