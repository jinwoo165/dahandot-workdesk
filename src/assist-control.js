import {overview,assistPanel,listHTML} from './assist.js';
import {openDoorayReview,noConnection} from './dooray.js';
import {withDeadline} from './connection.js';

export function assistance({db,demo,state,rows,render,openTask,openEvent,openMessage,openNext,openConversation,toast}){
 const history=document.querySelector('#historyDetail'),detail=document.querySelector('#detail');
 const ui={demo,edit:new Map(),confirm:new Map(),notice:new Map(),busy:new Set()};
 let sequence=0,scope='',flight=null;
 const task=id=>state.tasks.find(t=>t.id===id);
 const event=id=>state.events.find(t=>t.id===id);
 const message=id=>state.messages.find(m=>m.id===id);
 const row=id=>state.assists?.find(a=>a.id===id);
 const panel=target=>assistPanel(state,ui,target);
 const current=()=>detail.querySelector('.action-area');
 const target=()=>{
  const d=detail.querySelector('#itemDetailContent')?.dataset||{};
  return {task:task(d.taskId),event:event(d.eventId),message:message(detail.querySelector('[data-ai-source]')?.dataset.aiSource)};
 };
 function reset(){
  sequence++;scope='';state.assists=[];state.assistError=false;
  ui.edit.clear();ui.confirm.clear();ui.notice.clear();ui.busy.clear();
  flight?.();flight=null;
 }
 async function load(){
  const workspace=state.workspace?.id;
  if(!workspace||demo)return;
  if(scope!==workspace){reset();scope=workspace;}
  const seq=++sequence;
  try{
   const found=await rows('workdesk_assists',q=>q.eq('workspace_id',workspace).order('updated_at',{ascending:false}).order('id'));
   if(seq!==sequence||workspace!==state.workspace?.id)return;
   state.assists=found.map(a=>row(a.id)?.revision>a.revision?row(a.id):a);
   state.assistError=false;
  }catch{if(seq===sequence)state.assistError=true;}
 }
 function showList(mode,refresh=false){
  const old=history.querySelector('.help-pane');
  if(refresh&&(!history.open||!old))return;
  const html=listHTML(state,mode);
  if(refresh&&html===history.innerHTML)return;
  const top=refresh?old.querySelector('.dialog-body').scrollTop:0;
  const expanded=refresh&&old.querySelector('details')?.open;
  history.innerHTML=html;
  if(!history.open)history.showModal();
  else if(!refresh)history.querySelector('[aria-pressed=true]').focus({preventScroll:true});
  if(expanded&&history.querySelector('details'))history.querySelector('details').open=true;
  history.querySelector('.dialog-body').scrollTop=top;
 }
 function refreshList(){
  const list=history.querySelector('.help-pane');
  if(history.open&&list)showList(list.dataset.listMode,true);
 }
 function repaint(id,selector=''){
  render();
  const p=current(),item=target();
  if(!detail.open||!p||(!item.task&&!item.event&&!item.message))return;
  const before=detail.querySelector('.dialog-body'),top=before.scrollTop;
  p.outerHTML=panel(item);
  before.scrollTop=top;
  const card=Array.from(detail.querySelectorAll('[data-assist-for]')).find(b=>b.dataset.assistFor===id);
  if(card?.querySelector('.ai-copy-status')?.textContent===noConnection){const help=card.querySelector('.ai-confirm details');if(help)help.open=true;}
  const el=selector&&card?.querySelector(selector);
  if(el){el.focus({preventScroll:true});el.scrollIntoView({block:'nearest'});}
 }
 async function patch(a,change){
  if(!state.workspace||state.workspace.id!==a.workspace_id||state.assistError||!navigator.onLine)
   throw Error('저장소 연결을 확인해 주세요.');
  let saved;
  if(demo)saved={...a,...change,revision:a.revision+1};
  else {
   let query=db.from('workdesk_assists').update(change).eq('workspace_id',a.workspace_id).eq('id',a.id).eq('revision',a.revision).eq('state',a.state);
   if(a.dispatch_id)query=query.eq('dispatch_id',a.dispatch_id);
   const {data,error}=await withDeadline(query.select('*').single());
   if(error||!data||data.id!==a.id||data.workspace_id!==a.workspace_id||data.revision!==a.revision+1||
    Object.entries(change).some(([k,v])=>JSON.stringify(data[k])!==JSON.stringify(v)))throw Error('다른 기기에서 변경됐거나 저장을 확인하지 못했습니다.');
   saved=data;
  }
  if(state.workspace?.id!==saved.workspace_id)throw Error('업무 공간이 바뀌었습니다.');
  state.assists=state.assists.map(x=>x.id===saved.id&&x.revision<saved.revision?saved:x);
  return saved;
 }
 async function modify(a,change,focus){
  if(ui.busy.has(a.id))return;
  ui.busy.add(a.id);
  ui.notice.delete(a.id);ui.confirm.delete(a.id);
  const field=current()?.querySelectorAll('fieldset');
  field?.forEach(n=>n.disabled=true);
  try{
   await patch(a,change);ui.edit.delete(a.id);
   if(change.draft)ui.notice.set(a.id,'수정한 문안을 저장했습니다. 아직 발송하지 않았습니다.');
  }catch{
   await load();
   ui.notice.set(a.id,'저장을 확인하지 못했습니다. 최신 내용을 다시 불러왔습니다.'+(ui.edit.has(a.id)?' 작성한 문안을 복사한 뒤 취소를 눌러 최신 문안을 확인하세요.':''));
   focus='.ai-copy-status';
  }finally{ui.busy.delete(a.id);repaint(a.id,focus);}
 }
 function connect(a){
  if(!navigator.onLine){toast('미발송 · 인터넷 연결 후 다시 시도해 주세요.');return;}
  if(ui.busy.size){toast('열어 둔 요청을 먼저 확인해 주세요.');return;}
  if(demo||ui.confirm.get(a.id)!==a.revision||a.state!=='ready'||state.assistError)return;
  const workspace=state.workspace.id;
  ui.busy.add(a.id);ui.notice.set(a.id,'두레이 발송 도우미 연결 중…');repaint(a.id);
  const close=openDoorayReview({row:a,patch,
   active:()=>state.workspace?.id===workspace&&detail.open&&ui.confirm.get(a.id)===a.revision&&
    !!Array.from(detail.querySelectorAll('[data-assist-for]')).find(n=>n.dataset.assistFor===a.id),
   notify:(note,end)=>{
    if(state.workspace?.id!==workspace)return;
    ui.notice.set(a.id,note);
    if(end){flight=null;ui.busy.delete(a.id);if(note!==noConnection)ui.confirm.delete(a.id);toast(note);}
    repaint(a.id,'.ai-copy-status');
    if(end&&!demo)void load().then(()=>repaint(a.id));
   }});
  if(ui.busy.has(a.id))flight=close;
 }
 detail.addEventListener('close',()=>{if(!detail.open)ui.confirm.clear();});
 document.addEventListener('input',event=>{
  const section=event.target.closest('[data-assist-for]');if(!section)return;
  const edit=ui.edit.get(section.dataset.assistFor);
  if(edit){edit.recipient=section.querySelector('#recipientText').value;edit.draft=section.querySelector('#draftText').value;}
 });
 document.addEventListener('change',ev=>{
  const box=ev.target.closest('[data-ai-check]');if(!box)return;
  const section=box.closest('[data-assist-for]'),a=row(section.dataset.assistFor);
  if(!a||String(a.revision)!==section.dataset.revision){toast('최신 목록을 확인해 주세요.');repaint(a?.id);return;}
  const i=Number(box.dataset.aiCheck);
  const checked=box.checked?[...new Set([...a.checked,i])]:a.checked.filter(x=>x!==i);
  void modify(a,{checked,state:checked.length===a.items.length?'done':'ready'},'[data-ai-check="'+i+'"]');
 });
 document.addEventListener('click',async ev=>{
  const el=ev.target.closest('button');if(!el||el.disabled)return;
  const d=el.dataset;
  if('helpClose' in d){history.close();return;}
  if(d.openAi){showList(d.openAi);return;}
  if(d.openNext){history.close();openNext(d.openNext);return;}
  if(d.openRecord||d.openAppointment||d.openSource){
   if(history.open)history.close();
   const t=task(d.openRecord),v=event(d.openAppointment),m=message(d.openSource);
   if(t)await openTask(t);else if(v)await openEvent(v);else if(m)openMessage(m,true);else{toast('연결된 기록을 찾지 못했습니다.');return;}
   const node=d.focusAssist&&Array.from(detail.querySelectorAll('[data-assist-for]')).find(n=>n.dataset.assistFor===d.focusAssist);
   if(node&&detail.querySelectorAll('[data-assist-for]').length>1)node.scrollIntoView({block:'nearest'});
   return;
  }
  if('requestAssist' in d){
   const {task:t,event:v}=target();if(!t&&!v)return;
   await openConversation(t?{task_id:t.id}:{event_id:v.id});
   const input=detail.querySelector('#conversationText');if(input){input.focus();input.placeholder='예시 · 남은 일에 맞춰 현장 검수표를 준비해 줘. 메신저는 받는 분과 용건을 적어 주세요.';}
   return;
  }
  if(!d.helpAction)return;
  const section=el.closest('[data-assist-for]'),a=row(section?.dataset.assistFor);
  if(!a||ui.busy.has(a.id))return;
  const id=a.id,edit=ui.edit.get(id),note=msg=>{ui.notice.set(id,msg);section.querySelector('.ai-copy-status').textContent=msg;};
  if(d.helpAction==='undo'){ui.edit.delete(id);ui.notice.delete(id);await load();repaint(id);return;}
  if(String(a.revision)!==section.dataset.revision||(edit&&edit.revision!==a.revision)){note('최신 문안이 변경되었습니다. 작성한 내용을 복사한 뒤 취소를 눌러 비교해 주세요.');return;}
  switch(d.helpAction){
   case 'prepare': await modify(a,{state:'ready'},'[data-ai-check]');break;
   case 'edit':
    ui.edit.set(id,{recipient:a.recipient,draft:a.draft,revision:a.revision});ui.notice.delete(id);ui.confirm.delete(id);repaint(id,'#draftText');break;
   case 'save': {
    const draft=edit.draft.trim(),recipient=edit.recipient.trim();
    if(!draft||!recipient){note('받는 사람과 문안을 모두 입력해 주세요.');break;}
    await modify(a,{draft,recipient},'[data-help-action=confirm]');break;
   }
   case 'copy':{
    const value=a.draft||a.items.map((x,i)=>(i+1)+'. '+x).join('\n');
    try{await navigator.clipboard.writeText(value);note(a.draft?'문안만 복사했습니다.':'검토 항목을 복사했습니다.');}
    catch{const area=document.createElement('textarea');area.value=value;area.setAttribute('aria-label','복사할 내용');section.querySelector('.ai-copy-status').replaceChildren(area);area.focus();area.select();}
    break;
   }
   case 'confirm':{
    const expanded=ui.confirm.get(id)!==a.revision;
    ui.confirm.clear();ui.notice.delete(id);
    if(expanded)ui.confirm.set(id,a.revision);
    repaint(id,expanded?'.ai-confirm':'[data-help-action=confirm]');break;
   }
   case 'connect': if(ev.isTrusted)connect(a);break;
  }
 });
 return {load,reset,showList,refreshList,panel,overview:()=>overview(state),editing:()=>Boolean(detail.querySelector('#draftText'))};
}
