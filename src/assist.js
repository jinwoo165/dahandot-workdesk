import {escapeHTML as e,statuses,kstTime} from './model.js';
import {workProgress} from './work-progress.js';
import {uncertain} from './dooray.js';
const spark='<svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path d="M8.4 1.7C9.7 8.1 10.6 9 17 10.3c-6.4 1.3-7.3 2.2-8.6 8.6C7.1 12.5 6.2 11.6 0 10.3 6.2 9 7.1 8.1 8.4 1.7Z"/><path d="M16 0q.5 3.5 4 4-3.5.5-4 4-.5-3.5-4-4 3.5-.5 4-4"/></svg>';

const pill=(s,warn=false)=>`<span class="ai-status${warn?' warn':''}">${e(s)}</span>`;
export const activeRequest=a=>['ready','sending','unknown'].includes(a.state);
export function stage(a){
 if(a.state==='suggested')return 'AI 제안';
 if(a.kind==='message')return ({ready:'초안 준비 · 미발송',sending:'발송 처리 확인 중',unknown:'발송 여부 확인 필요',sent:'발송 완료',dismissed:'요청 종료'})[a.state]||'상태 확인 필요';
 return a.state==='done'?'검토 완료':a.checked.length?`검토 중 ${a.checked.length}/${a.items.length}`:'검토 대기';
}
const short=a=>(a.kind==='message'?'메신저':a.title)+' · '+stage(a);
const rank=a=>(activeRequest(a)?0:a.state==='suggested'?3:6)+(a.kind==='message'?0:1);
const order=(a,b)=>rank(a)-rank(b)||String(b.updated_at).localeCompare(String(a.updated_at));
export function overview(state){
 const data=(state.assists||[]).filter(a=>a.state!=='dismissed');
 const tasks=new Map(state.tasks.map(t=>[t.id,t])), events=new Map(state.events.map(x=>[x.id,x]));
 const related=(id,key='task_id')=>data.filter(a=>a[key]===id).sort(order);
 const rows=data.filter(a=>activeRequest(a)).sort(order);
 const pending=state.messages.filter(m=>m.resolution_status==='pending'&&/(?:메신저|메세지|메시지|검수표|검토표|체크리스트|회의 안건|비교표|AI 도움)/i.test(m.body)&&!data.some(a=>a.source_message_id===m.id));
 const messages=rows.filter(a=>a.kind==='message'&&a.state==='ready');
 function summary(t){
  const list=related(t.id);
  if(list.length)return short(list[0])+(list.filter(activeRequest).length>1?' 외 '+(list.filter(activeRequest).length-1)+'건':'');
  return pending.some(m=>m.task_id===t.id)?'대화 확인 대기':'';
 }
 return {rows,pending,tasks,events,related,summary,count:state.assistError?'—':rows.length,messageCount:messages.length};
}
export function mini(status){
 return status?`<span class="ai-mini">${spark}<b>AI</b> ${e(status)} →</span>`:'';
}
const btn=(id,text,primary=false)=>`<button type="button" class="btn${primary?' primary':''}" data-help-action="${id}">${text}</button>`;
function card(a,context){
 const msg=a.kind==='message',offer=a.state==='suggested',busy=context.busy?.has(a.id);
 const notice=context.notice?.get(a.id),editor=context.edit?.get(a.id);
 const locked=context.disabled||busy,alert=context.confirm?.get(a.id)===a.revision;
 const stale=context.task&&a.task_revision!=null&&context.task.revision!==a.task_revision;
 let body='';
 if(offer)body=`<p class="ai-caption">업무 기록을 바탕으로 검토할 항목 ${a.items.length}개를 준비했습니다.</p><div class="help-buttons">${btn('prepare',e(a.title)+' 열기',true)}</div>`;
 else if(msg){
  let actual='';
  if(a.recipient_key)try{const [id,name,email]=JSON.parse(a.recipient_key);actual=name+(email?' · '+email:'');}catch{}
  body=editor?`<label class="to-line">받는 사람<input id="recipientText" class="ai-input" value="${e(editor.recipient)}" maxlength="120" autocomplete="off"></label><label>보낼 문안<textarea id="draftText" rows="5" maxlength="1500">${e(editor.draft)}</textarea></label>
    <div class="help-buttons">${btn('undo','취소')}${btn('save','수정 반영',true)}</div>`:
   `<p class="to-line">받는 사람 <strong>${e(actual||a.recipient)}</strong></p><p class="draft-paper">${e(a.draft)}</p>
   <div class="help-buttons">${a.state==='ready'?btn('edit','문안 수정'):''}${btn('copy','복사')}${a.state==='ready'&&!context.inactive?btn('confirm',alert?'안내 접기':'발송 전 확인',true):''}</div>
   ${alert&&a.state==='ready'?`<div class="ai-confirm" role="alert"><strong>다한닷 · 발송 전 안내</strong>
   <p>${e(a.recipient)}에게 위 문안을 두레이 1:1 메시지로 보낼 예정입니다. 회사 PC에서 열어 둔 1:1 대화와 문안을 확인하고 ‘발송 요청’을 누르면 바로 전송됩니다.</p>
   ${context.demo?'<p>체험 화면에서는 발송할 수 없습니다.</p>':`${btn('connect','두레이에서 수신자 확인',true)}
   <details class="ai-why"><summary>두레이 연결 안내</summary><p>회사 PC의 Chrome에 다한닷 발송 도우미를 연결해 주세요. 로그인한 두레이에서 1:1 대화창을 직접 선택합니다. 티밍에 비밀번호를 입력하지 마세요.</p><a href="./dooray-guide.html" target="_blank" rel="noopener">설치 및 사용 방법 ↗</a></details>`}</div>`:''}
   <p class="ai-caption">${a.state==='sent'?'두레이 전송 성공 · '+e(kstTime(a.sent_at)):['sending','unknown'].includes(a.state)?uncertain:context.inactive?'종료된 업무·일정입니다. 발송하지 않습니다.':'아직 보내지 않았습니다. 수정·복사·정기 갱신으로 발송되지 않습니다.'}</p>`;
 }else{
  body=`<div class="ai-checks">${a.items.map((x,i)=>`<label><input type="checkbox" data-ai-check="${i}" ${a.checked.includes(i)?'checked':''}><span>${e(x)}</span></label>`).join('')}</div>
  <div class="help-buttons"><span aria-live="polite">${a.checked.length} / ${a.items.length}개 확인</span>${btn('copy',a.kind==='agenda'?'안건 복사':'목록 복사')}</div>
  <p class="ai-caption">모두 확인하면 검토만 완료됩니다. 업무 진행률은 그대로 유지됩니다.</p>`;
 }
 const head=(offer?'AI 제안 · ':'AI가 준비한 ')+e(a.title);
 return `<div class="ai-ready" data-assist-for="${e(a.id)}" data-revision="${a.revision}">
  <header><h3>${spark} ${head}</h3>${offer?'':pill(stage(a),msg&&a.state!=='sent')}</header>
  ${stale&&a.state!=='sent'?'<p class="ai-caption">준비한 뒤 업무가 변경됐습니다. 현재 내용을 함께 확인해 주세요.</p>':''}
  <fieldset class="assist-controls" ${locked?'disabled':''}>${body}</fieldset>
  <span class="ai-copy-status" tabindex="-1" role="status">${e(notice||'')}</span>
 </div>`;
}
export function assistPanel(state,context,{task,event,message}){
 const info=overview(state);
 const rows=task?info.related(task.id):event?info.related(event.id,'event_id'):info.related(message.id,'source_message_id');
 const inactive=task?task.archived||task.status==='done':event?.status==='cancelled';
 if(!rows.length&&(inactive||message))return '';
 const facts=[];
 if(task?.remaining_action)facts.push(['남은 일',task.remaining_action]);
 if(task?.next_action&&task.next_action!==task.remaining_action)facts.push(['다음 행동',task.next_action]);
 const ready=rows.find(a=>a.kind==='message'&&a.state==='ready');
 if(ready&&task){
  facts.splice(facts[0]?.[0]==='남은 일'?1:0,1,['다음 행동','두레이 수신자와 문안을 확인하고 발송 여부 결정']);
 }
 const pending=info.pending.filter(m=>task?m.task_id===task.id:event&&m.event_id===event.id);
 const source=state.messages.find(m=>m.id&&m.id===rows[0]?.source_message_id);
 return `<section class="action-area">
 ${facts.length?`<dl class="ai-facts">${facts.map(([k,v])=>`<dt>${k}</dt><dd>${e(v)}</dd>`).join('')}</dl>`:''}
 ${state.assistError?'<p class="widget-alert">AI 요청을 새로 확인하지 못했습니다. 다시 불러온 뒤 진행해 주세요.</p>':''}
 ${pending.length?'<p class="ai-info">대화 확인 대기 · 다음 갱신 때 요청을 검토합니다. 자동 발송되지 않습니다.</p>':''}
 ${rows.map(a=>card(a,{...context,task,inactive,disabled:Boolean(state.assistError)})).join('')}
 ${ready&&task?.next_action&&task.next_action!==task.remaining_action?`<p class="ai-info">기존 계획 · ${e(task.next_action)}</p>`:''}
 ${rows.length?`<details class="ai-why"><summary>판단 근거와 처리 기준</summary><p>${source?e(kstTime(source.created_at)+' · '+source.body):'업무에 기록된 남은 일과 다음 행동을 바탕으로 준비한 제안입니다.'}</p>
 <p>${rows.some(a=>a.kind==='message')?'다한닷이 먼저 발송 내용을 안내합니다. 직접 요청한 뒤 두레이에서 성공 응답을 받았을 때만 발송 완료로 표시합니다.':'검토 결과는 원래 업무와 별도로 관리합니다.'}</p></details>`:''}
 ${!inactive&&!message&&!pending.length&&!ready?`<button class="text-btn ai-prompt" type="button" data-request-assist>${rows.length?'다른 AI 도움 요청':'AI에 검토표·회의 안건·메신저 초안 요청'} →</button>`:''}
 </section>`;
}
export function listHTML(state,mode){
 const {rows,pending,tasks,events,count,summary}=overview(state);
 const remaining=workProgress(state.tasks).groups.remaining;
 const ai=mode==='requests',outside=rows.filter(a=>tasks.get(a.task_id)?.status==='review');
 const history=(state.assists||[]).filter(a=>a.state==='sent'||a.state==='done');
 const item=(t,a,ev)=>{
  const target=t?`data-open-record="${e(t.id)}"`:ev?`data-open-appointment="${e(ev.id)}"`:`data-open-source="${e(a.source_message_id)}"`;
  const action=a?.kind==='message'?a.state==='ready'?'수신자와 문안 확인 · '+a.recipient:a.state==='sent'?'두레이 발송 · '+kstTime(a.sent_at):'두레이에서 전송 결과 확인':t?.next_action||t?.remaining_action||ev?.note||a?.title;
  return `<button class="help-task" type="button" ${target} ${a?`data-focus-assist="${e(a.id)}"`:''}>
   <span class="ai-task-meta">${pill(t?t.status==='review'?'확인 후보':statuses[t.status]:ev?'일정':'자유 대화')}${t?.next_review_on?'다음 확인 '+e(t.next_review_on):''}</span>
   <strong>${e(t?.title||ev?.title||a?.title)} <span>›</span></strong><span>${e(ai?action:t?.remaining_action||action||'업무 기록 보기')}</span>
   ${mini(a?short(a):summary(t))}</button>`;
 };
 const row=a=>item(tasks.get(a.task_id),a,events.get(a.event_id));
 return `<div class="help-pane" data-list-mode="${ai?'requests':'remaining'}"><div class="dialog-head"><h2>남은 업무</h2><button class="icon-btn" data-help-close aria-label="닫기">×</button></div>
 <nav class="item-tabs ai-tabs" aria-label="남은 업무 분류"><button type="button" data-open-ai="remaining" aria-pressed="${!ai}">확정 업무 ${remaining.length}</button><button type="button" data-open-ai="requests" aria-pressed="${ai}">AI에 맡긴 일 ${count}</button></nav>
 <div class="dialog-body" tabindex="0">
 ${state.assistError||state.error?'<p class="widget-alert">최신 상태를 확인하지 못했습니다. 다시 불러와 주세요.</p>':''}
 <p class="ai-caption">${ai?'확인 후보에 연결된 요청도 표시합니다. AI 요청은 업무 진행률에 따로 더하지 않습니다.':'확정 업무 중 아직 끝나지 않은 일입니다. 항목을 누르면 업무 기록이 열립니다.'}</p>
 ${!ai&&outside.length?`<button class="ai-callout" data-open-ai="requests">${spark} 확인 후보의 AI 요청 ${outside.length}건 · ${e(short(outside[0]))} <span>→</span></button>`:''}
 ${(ai?rows.map(row):remaining.map(t=>item(t))).join('')||(!state.assistError?'<p class="empty">남은 항목이 없습니다.</p>':'')}
 ${ai&&pending.length?`<button class="ai-callout" data-open-next="conversations">대화 확인 대기 ${pending.length}건 · 아직 요청으로 확정되지 않았습니다 →</button>`:''}
 ${ai&&history.length?`<details class="ai-why"><summary>검토·발송 완료 ${history.length}건</summary>${history.map(row).join('')}</details>`:''}
 <div class="ai-footer"><button class="text-btn" data-open-next="unsent">대화와 미전송 초안 보기 →</button></div>
 </div></div>`;
}
