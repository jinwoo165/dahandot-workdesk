import {test} from 'node:test';
import assert from 'node:assert/strict';
import {draftTarget,nextActions,nextActionsHTML} from '../src/next-actions.js';
import {workProgress} from '../src/work-progress.js';

const today='2026-12-20';
const a={id:'a',title:'모의 견적',status:'todo',next_action:'새 견적 요청',remaining_action:'새 견적 요청',due_date:today};
const candidate={id:'c',title:'별도 문의',status:'review',remaining_action:'회신 준비',next_action:'요금 확인',next_review_on:'2026-12-23'};
const closed={id:'d',title:'지난 회의',status:'done',next_action:'이전 단계'};
const archived={...closed,id:'x',status:'doing',archived:true};
const event={id:'e:1',title:'협의회'};
const message={id:'m',created_at:'2026-12-20T01:00:00Z',resolution_status:'pending',body:'모의 견적',changes:[]};
const state={tasks:[candidate,a,closed,archived,a],events:[event],messages:[message]};

test('include review candidates with actions, keep the denominator and exclude completed or archived items',()=>{
 const data=structuredClone(state),original=structuredClone(data);
 const groups=nextActions(data,new Map(),today);
 assert.deepEqual(groups.unfinished.map(r=>r.task.id),['a','c']);
 assert.equal(groups.unfinished[1].today,false);
 const text=nextActionsHTML(groups);
 assert.match(text,/확정 업무 1건 · 확인 후보 1건/);
 assert.match(text,/회신 준비/);assert.match(text,/요금 확인/);assert.match(text,/2026-12-23/);
 assert.equal(text.split('새 견적 요청').length,2);
 assert.doesNotMatch(text,/지난 회의|이전 단계/);
 assert.deepEqual(data,original);
 assert.equal(workProgress(data.tasks).remaining,1);
});
test('explicit task IDs and changes connect records without guessing from a matching title',()=>{
 const linked={...message,id:'f',resolution_status:'applied',reply:'처리',changes:[{kind:'new_task',id:'c'}]};
 const related={...message,id:'e',event_id:event.id,resolution_status:'applied',reply:'자료를 검토할 예정입니다.'};
 const question={...message,id:'q',task_id:closed.id,resolution_status:'clarification'};
 const data=nextActions({...state,messages:[message,linked,related,question,question]});
 assert.equal(data.unfinished.find(x=>x.task.id==='a').last,undefined);
 assert.equal(data.unfinished.find(x=>x.task.id==='c').last.id,'f');
 assert.equal(data.conversations.length,3);
 assert.equal(data.conversations.at(-1).title,event.title);
 const text=nextActionsHTML(data,'conversations');
 assert.match(text,/자유 대화/);assert.match(text,/협의회/);assert.match(text,/자료를 검토할 예정/);assert.match(text,/확인 대기/);
 assert.doesNotMatch(text,/발송 완료/);
});
test('reply-only and pending records are not turned into confirmed tasks',()=>{
 const data=nextActions({...state,messages:[{...message,task_id:'a',resolution_status:'applied',reply:'후속 확인을 제안합니다.'}]});
 assert.equal(data.conversations.length,1);
 assert.equal(data.unfinished.length,2);
 assert.match(nextActionsHTML(data,'conversations'),/답변 기록/);
});
test('draft IDs map to exact targets, and content stays text even if the target is missing',()=>{
 const body='<img src=x onerror=alert(1)>';
 const data=nextActions(state,new Map([['event:e:1',{body}],['general',{body:'\n'}],['task:missing',{body:'사라진 업무 초안'}],['task:a',{body:'업무 입력'}]]));
 assert.deepEqual(draftTarget('event:e:1'),{event_id:'e:1'});
 assert.deepEqual(draftTarget('general'),{});assert.equal(draftTarget('task:'),null);
 assert.equal(data.unsent.length,3);
 const html=nextActionsHTML(data,'unsent');
 assert.match(html,/&lt;img/);assert.doesNotMatch(html,/<img|data-next-draft="task:missing"/);
 assert.match(html,/사라진 업무 초안/);assert.match(html,/data-next-draft="task:a"/);
 assert.match(html,/data-next-draft="event:e:1"/);
});
test('connection errors and empty lists are distinguished',()=>{
 const data=nextActions({});
 assert.match(nextActionsHTML(data),/업무가 없습니다/);
 assert.match(nextActionsHTML(data,'unfinished',true),/최신 상태를 확인하지 못했습니다/);
 assert.doesNotMatch(nextActionsHTML(data,'unfinished',true),/업무가 없습니다/);
});
test('a message mentioning a messenger remains visible even with a task change, with no dispatch claim',()=>{
 const request={...message,id:'r',task_id:'c',body:'담당자에게 메신저로 문의해 주세요.',resolution_status:'applied',reply:'문의 준비만 남겼습니다.',changes:[{kind:'task',id:'c',before:candidate,after:{...candidate,remaining_action:'문의 준비'}}]};
 const data=nextActions({...state,messages:[message,request]});
 assert.equal(data.conversations[0].message.id,request.id);
 assert.equal(data.unfinished.length,2);
 const text=nextActionsHTML(data,'conversations');
 assert.match(text,/메신저 언급/);assert.match(text,/보드 반영 완료/);
 assert.doesNotMatch(text,/발송 완료|전송 완료|발송 예정/);
});
