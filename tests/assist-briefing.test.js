import test from 'node:test';
import assert from 'node:assert/strict';
import {addDays,currentBriefing,day,escapeHTML,kstTime} from '../src/model.js';
import {briefing} from '../src/assist-briefing.js';

const today=day(),tomorrow=addDays(today,1);
const task=(id,patch={})=>({id,title:'업무 '+id,status:'doing',remaining_action:'남은 범위 확인',...patch});
const event=(id,patch={})=>({id,title:'일정 '+id,start_at:today+'T09:00:00+09:00',end_at:today+'T10:30:00+09:00',...patch});
const options={count:3,messageCount:1,summary:t=>t.id==='one'?'메신저 · 초안 준비 · 미발송':''};

test('retains current ordering, exclusions, dates and links the exact task despite identical titles',()=>{
 const tasks=[task('one',{due_date:today}),task('two',{title:'업무 one',next_review_on:today,remaining_action:'두 번째 작업'}),task('deferred',{next_review_on:tomorrow}),task('done',{status:'done'})];
 const html=briefing({tasks,runs:[{generated_at:today+'T07:00:00+09:00'}]},options);
 assert.match(html,/data-open-ai="requests"/);
 assert.match(html,/AI에 맡긴 일 3건/);
 assert.match(html,/메신저 1건/);
 assert.match(html,/원본 조회 .*07:00/);
 assert.match(html,/data-open-record="one".*?초안 준비 · 미발송.*?data-open-record="two".*?두 번째 작업/s);
 assert.doesNotMatch(html,/deferred|done/);
 for(const line of currentBriefing(tasks,[]).split('\n'))assert.ok(html.includes('data-briefing-hide="'+escapeHTML(line)+'"'));
 assert.ok(html.includes('마감 '+today)&&html.includes('확인일 '+today));
});
test('keeps pending messenger shortcut even if all three visible rows belong to other tasks',()=>{
 const html=briefing({tasks:[task('one',{next_review_on:tomorrow}),task('a'),task('b'),task('c')]},options);
 assert.match(html,/메신저 1건/);
 assert.doesNotMatch(html,/data-open-record="one"|초안 준비/);
 assert.equal(html.match(/data-open-record=/g).length,3);
});
test('never links collapsed duplicates to an arbitrary recipient or task',()=>{
 const tasks=[task('one'),task('two',{title:'업무 one'})];
 const html=briefing({tasks},options);
 assert.doesNotMatch(html,/data-open-record|초안 준비/);
 assert.equal(html.match(/data-briefing-hide/g).length,1);
});
test('links the actual calendar event, honors tentative and all-day times, and excludes cancellations',()=>{
 const events=[event('hidden',{excluded:true}),event('canceled',{status:'cancelled'}),event('visible',{status:'tentative'}),event('full',{all_day:true,start_at:tomorrow,end_at:addDays(tomorrow,1)})];
 const html=briefing({events});
 assert.match(html,/data-event="visible".*?참석 확인 필요/s);
 assert.ok(html.includes(kstTime(events[2].start_at)));
 assert.ok(html.includes(tomorrow+' 종일'));
 assert.doesNotMatch(html,/data-event="hidden"|canceled|data-open-record/);
});
test('preserves hidden lines and busy/error semantics without leaking draft/status across hidden rows',()=>{
 const tasks=[task('one')];
 const briefingDismissals=[{line_key:'x',line_text:currentBriefing(tasks,[]),hidden_at:today}];
 const html=briefing({tasks,briefingDismissals},options);
 assert.match(html,/모두 숨겼습니다/);
 assert.doesNotMatch(html,/남은 범위 확인|초안 준비/);
 const restored=briefing({tasks,briefingDismissals,showHiddenBriefing:true,briefingBusy:true},options);
 assert.match(restored,/data-briefing-restore="x"[^>]*disabled/);
 assert.match(restored,/aria-expanded="true" disabled/);
 assert.match(restored,/현재 안내에 있는 내용만 다시 표시/);
 assert.doesNotMatch(restored,/data-open-record/);
 const error=briefing({tasks,briefingError:'연결 <실패>'},options);
 assert.match(error,/role="status">연결 &lt;실패&gt;/);
 assert.match(error,/data-briefing-hide="[^"]+"[^>]*disabled/);
});
test('escapes task content, identity, action summary and counts',()=>{
 const bad='<img onerror="test">';
 const html=briefing({tasks:[task(bad,{title:bad,remaining_action:bad})]},{count:bad,summary:()=>bad});
 assert.doesNotMatch(html,/<img/);
 assert.match(html,/&lt;img onerror=&quot;test&quot;&gt;/);
});
