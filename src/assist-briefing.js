import {currentBriefing,day,escapeHTML as esc,kstTime} from './model.js';
import {briefingItems,briefingListHTML,normalizeBriefingLine} from './briefing.js';

function recordRow(line,entry,summary,disabled){
 const {task,event}=entry||{};
 const record=task||event;
 let body=`<span class="ai-brief-text">${esc(line)}</span>`;
 if(record?.id){
  const status=task?String(summary(task)||''):'';
  const messenger=status.startsWith('메신저 · ');
  const tag=event?'일정':messenger?'메신저':status.startsWith('회의 안건')?'회의':task.status==='partial'?'남은 일':task.status==='review'||task.pending_review?'확인':'업무';
  const due=task?.due_date?'마감 '+task.due_date:task?.next_review_on?'확인일 '+task.next_review_on:'';
  const note=event?(event.status==='tentative'?'참석 확인 필요':''): [task.remaining_action||task.next_action,status&&due].filter(Boolean).join(' · ');
  const action=event?(event.all_day?day(event.start_at)+' 종일':kstTime(event.start_at))
   :messenger?status.slice('메신저 · '.length):status||due||'업무 기록';
  const target=task?'data-open-record':'data-event';
  body=`<button type="button" class="ai-brief-open" ${target}="${esc(record.id)}" title="${esc(line)}" aria-label="${esc([line,status].filter(Boolean).join(' · '))}">
   <span class="ai-tag">${tag}</span><span class="ai-line-title">${esc(record.title)}${note?`<span class="brief-next"> · ${esc(note)}</span>`:''}</span>
   <span class="ai-indicator">${esc(action)} <span aria-hidden="true">›</span></span></button>`;
 }
 return `<div class="ai-today-row" role="listitem">${body}<button type="button" class="briefing-line-action briefing-dismiss" data-briefing-hide="${esc(line)}" title="주요 내용 숨기기" aria-label="${esc(line)} 숨기기"${disabled?' disabled':''}>×</button></div>`;
}

export function briefing(state,{count=0,messageCount=0,summary=()=>''}={}){
 const {tasks=[],events=[],runs=[],briefingDismissals=[],briefingError='',briefingBusy=false,showHiddenBriefing:show=false}=state;
 const disabled=briefingBusy||Boolean(briefingError);
 const sources=new Map();
 const text=currentBriefing(tasks,events,day(),entry=>{
  const key=normalizeBriefingLine(entry.text);
  // Identical summaries collapse to a single row. Never guess which record to open.
  sources.set(key,sources.has(key)?null:entry);
 });
 const items=briefingItems(text,briefingDismissals);
 const rows=show||!items.visible.length?briefingListHTML(items,{showHidden:show,disabled}):
  `<div class="briefing-lines ai-lines" role="list" tabindex="0" data-scroll-key="briefing-visible" aria-label="주요 내용 목록">${items.visible.map(line=>recordRow(line,sources.get(line),summary,disabled)).join('')}</div>`;
 const heading=show?'숨긴 주요 내용':'오늘의 주요 내용';
 const hint=show?'현재 안내에 있는 내용만 다시 표시됩니다.':runs[0]?.generated_at?'원본 조회 '+kstTime(runs[0].generated_at):'';
 const messages=messageCount>0?`<span class="ai-pending">메신저 ${esc(messageCount)}건</span> `:'';
 return `<section class="briefing briefing-expanded ai-brief" aria-label="${heading}"><span class="briefing-icon" aria-hidden="true">✦</span>
  <div class="briefing-content"><div class="briefing-heading"><b>${heading}</b>
   <button type="button" class="ai-link" data-open-ai="requests">${messages}AI에 맡긴 일 ${esc(count)}건 <span aria-hidden="true">→</span></button></div>
   ${briefingError?`<p class="briefing-error" role="status">${esc(briefingError)}</p>`:''}${rows}
   <div class="briefing-tools"><small>${esc(hint)}</small><button type="button" id="showHiddenBriefing" aria-expanded="${Boolean(show)}"${briefingBusy?' disabled':''}>${show?'주요 내용으로':'숨긴 항목 '+items.hidden.length}</button></div>
  </div></section>`;
}
