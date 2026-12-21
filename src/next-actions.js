import {escapeHTML as esc,statuses,needsAttention,day} from './model.js';
import {messageTargets,mergeSavedMessages} from './conversations.js';
import {messageOutcome,savedTime} from './work-context.js';

export function draftTarget(key){
 if(key==='general')return {};
 if(key.startsWith('task:')&&key.length>5)return {task_id:key.slice(5)};
 if(key.startsWith('event:')&&key.length>6)return {event_id:key.slice(6)};
 return null;
}

// A review candidate can carry a real request without belonging to the
// progress denominator. Never infer a new task or a dispatch from reply text.
export function nextActions({tasks=[],events=[],messages=[]},drafts=new Map(),today=day()){
 const tasksById=new Map(tasks.filter(t=>t.id).map(t=>[t.id,t]));
 const eventsById=new Map(events.map(e=>[e.id,e]));
 const conversations=[],unfinished=[],latest=new Map();
 for(const message of mergeSavedMessages([],messages).reverse()){
  if(!message.id||!message.body?.trim())continue;
  const targets=messageTargets(message,tasks,events);
  const linked=targets.filter(t=>t.kind==='task');
  for(const t of linked)if(!latest.has(t.id))latest.set(t.id,message);
  const needsReview=message.resolution_status!=='applied';
  // Always expose pending questions, even when their original item was closed.
  // Show other unassigned replies only as references, never as commitments.
  const messenger=/메신저|메시지|메세지/.test(message.body);
  if(needsReview||messenger||!linked.length||(!message.changes?.length&&linked.some(t=>{
   const task=tasksById.get(t.id);
   return !task.archived&&task.status!=='done'&&latest.get(t.id)===message;
  }))){
   const fallback=message.task_id?'연결된 업무 미확인':message.event_id?'연결된 일정 미확인':'자유 대화';
   conversations.push({message,needsReview,messenger,title:targets.map(t=>t.title).join(' · ')||fallback});
  }
 }
 conversations.sort((a,b)=>Number(b.messenger)-Number(a.messenger)||Number(b.needsReview)-Number(a.needsReview));
 for(const task of tasksById.values()){
  if(task.archived||task.status==='done')continue;
  const last=latest.get(task.id);
  unfinished.push({task,last,today:needsAttention(task,today)});
 }
 const dateOf=t=>t.next_review_on||t.due_date||'9999';
 unfinished.sort((a,b)=>Number(b.today)-Number(a.today)
  ||Number(Boolean(b.last))-Number(Boolean(a.last))
  ||dateOf(a.task).localeCompare(dateOf(b.task))
  ||String(b.last?.created_at||'').localeCompare(String(a.last?.created_at||''))
  ||a.task.title.localeCompare(b.task.title,'ko'));
 const unsent=[];
 for(const [key,draft] of drafts){
  const target=draftTarget(key);
  if(!target||!draft.body?.trim())continue;
  const item=target.task_id?tasksById.get(target.task_id):target.event_id?eventsById.get(target.event_id):null;
  const missing=!item&&key!=='general';
  unsent.push({key,draft,title:item?.title||(missing?'연결 대상 미확인':'자유 대화'),missing});
 }
 return {unfinished,conversations,unsent};
}

const badge=(text,review=false)=>`<span class="badge${review?' review':''}">${esc(text)}</span>`;
const line=(label,text)=>`<p><b>${esc(label)}</b> ${esc(text)}</p>`;
function taskRow({task:t,last,today}){
 const remaining=t.remaining_action?.trim(),next=t.next_action?.trim();
 const dates=[t.due_date&&'마감 '+t.due_date,t.next_review_on&&'다음 확인 '+t.next_review_on].filter(Boolean);
 const review=t.status==='review'||t.pending_review;
 return `<button type="button" class="next-row" data-next-task="${esc(t.id)}">
  <span class="next-meta">${badge(statuses[t.status]||'상태 확인',review)}${t.pending_review?badge('원본 변경',true):''}${today?badge('오늘 챙길 일'):''}${esc(dates.join(' · '))}</span>
  <strong>${esc(t.title)}</strong>
  ${remaining?line('남은 일',remaining):''}${next&&next!==remaining?line('다음 행동',next):''}
  ${!remaining&&!next?'<p>등록된 다음 행동이 없습니다.</p>':''}
  ${last?`<small>최근 대화 · ${esc(savedTime(last.created_at))} · ${esc(messageOutcome(last).label)}</small>`:''}
 </button>`;
}
function messageRow({message:m,title,needsReview,messenger}){
 return `<button type="button" class="next-row" data-next-message="${esc(m.id)}">
  <span class="next-meta">${badge(messageOutcome(m).label,needsReview)}${messenger?badge('메신저 언급'):''} ${esc(savedTime(m.created_at))}</span>
  <strong>${esc(title)}</strong>${line('남긴 글',m.body)}${m.reply?line('답변',m.reply):''}
 </button>`;
}
function draftRow({key,draft,title,missing}){
 const content=`<strong>${esc(title)}</strong><p>${esc(draft.body)}</p>`;
 return missing?`<article class="next-row">${content}<small>연결 대상을 찾지 못했습니다. 글을 복사해 보관해 주세요.</small></article>`
 :`<button type="button" class="next-row" data-next-draft="${esc(key)}">${content}<small>이어서 작성하기 →</small></button>`;
}

export function nextActionsHTML(data,tab='unfinished',stale=false){
 const {unfinished,conversations,unsent}=data;
 const review=unfinished.filter(row=>row.task.status==='review').length;
 const tabs=[
  ['unfinished','업무',unfinished,taskRow,`확정 업무 ${unfinished.length-review}건 · 확인 후보 ${review}건`,'완료·보관을 제외한 업무가 없습니다.'],
  ['conversations','대화 확인',conversations,messageRow,'메신저를 언급한 글, 확인 대기·질문, 업무와 연결되지 않은 일정·자유 대화와 최근 답변 기록입니다.','별도로 확인할 대화가 없습니다.'],
  ['unsent','미전송 초안',unsent,draftRow,'아직 대화로 남기지 않은 글입니다. 원하는 초안을 눌러 이어서 작성하세요.','작성 중인 초안이 없습니다.']
 ];
 const [,,items,row,note,empty]=tabs.find(([id])=>id===tab)||tabs[0];
 return `<div class="next-actions" data-next-tab="${esc(tab)}">
  <div class="dialog-head"><h2>다음 할 일</h2><button type="button" class="icon-btn" data-next-close aria-label="닫기">×</button></div>
  <div class="next-tabs" role="group" aria-label="다음 할 일 분류">${tabs.map(([id,label,rows])=>`<button type="button" data-next-show="${id}" aria-pressed="${id===tab}">${label} <b>${stale&&!rows.length?'—':rows.length}</b></button>`).join('')}</div>
  <div class="dialog-body" tabindex="0" role="region" aria-label="다음 할 일 목록">
   ${stale?'<p class="widget-alert" role="status">최신 상태를 확인하지 못했습니다. 이전에 불러온 내용입니다.</p>':''}
   <p class="next-note">${stale&&!items.length?'':note}</p>
   ${tab!=='unsent'?'<p class="next-caption">보드에 반영해도 메신저는 자동 발송되지 않습니다.</p>':''}
   ${items.map(row).join('')||(stale?'':`<p class="empty">${empty}</p>`)}
  </div>
 </div>`;
}
