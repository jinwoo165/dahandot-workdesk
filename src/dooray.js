// The companion runs on the user's approved PC. The page never sees a Dooray token.
export const extensionId='hjpofhidppfemhnbbmpjadkjoggonpim';
export const noConnection='미발송 · 회사 PC의 Chrome에서 두레이 발송 연결을 확인해 주세요.';
export const uncertain='발송 여부 확인 필요 · 중복 발송을 막았습니다. 두레이에서 보낸 내역을 확인해 주세요.';

export function openDoorayReview({row,patch,notify,active,connect=()=>globalThis.chrome.runtime.connect(extensionId,{name:'teaming-dooray-v1'}),uuid=()=>crypto.randomUUID()}){
 if(row.kind!=='message'||row.state!=='ready'||!active())return null;
 const requestId=uuid();
 let port,held=null,phase='opening',timer;
 function finish(note){
  if(phase==='closed')return;
  phase='closed';clearTimeout(timer);
  try{port?.disconnect();}catch{}
  notify(note,true);
 }
 async function settle(status){
  if(phase!=='claimed')return;
  phase='settling';clearTimeout(timer);
  const change=status==='sent'?{state:'sent'}:status==='failed'?{state:'ready',dispatch_id:null,recipient_key:null}:{state:'unknown'};
  try{
   await patch(held,change);
   finish(status==='sent'?'두레이 발송 완료 · 상대방의 읽음 여부는 별도입니다.':status==='failed'?'미발송 · 전송이 중단되었습니다. 두레이 연결과 수신자를 확인해 주세요.':uncertain);
  }catch{finish(status==='sent'?'두레이가 발송을 확인했으나 보드 기록이 지연됐습니다. 다시 발송하지 마세요.':uncertain);}
 }
 const close=()=>{
  if(phase==='claimed')void settle('unknown');
  else if(phase!=='settling')finish(phase==='opening'?noConnection:phase==='claiming'?uncertain:'미발송 · 발송 전 확인을 종료했습니다.');
 };
 async function receive(m){
  if(!m||m.requestId!==requestId||phase==='closed')return;
  if(m.type==='ready'&&phase==='opening'){
   phase='review';clearTimeout(timer);timer=setTimeout(close,610000);
   notify('두레이 확인 창에서 받는 사람과 문안을 확인해 주세요. 아직 발송하지 않았습니다.');return;
  }
  if(m.type==='claim'&&phase==='review'){
   const person=m.recipient;
   if(!active()||!person?.id||!person.name||!m.sender?.id||m.text!==row.draft||typeof person.id!=='string'||typeof m.sender.id!=='string'){
    finish('미발송 · 수신자와 문안을 다시 확인해 주세요.');return;
   }
   phase='claiming';
   try{
    const key=JSON.stringify([person.id,person.name,person.email||'',m.sender.id]);
    held=await patch(row,{state:'sending',dispatch_id:requestId,recipient_key:key});
    if(phase!=='claiming'||!active()||held.dispatch_id!==requestId||held.state!=='sending'||held.draft!==row.draft||held.recipient_key!==key){
     if(held.dispatch_id===requestId)await patch(held,{state:'ready',dispatch_id:null,recipient_key:null});
     finish('미발송 · 현재 업무를 다시 열어 확인해 주세요.');return;
    }
    phase='claimed';clearTimeout(timer);timer=setTimeout(close,110000);
    port.postMessage({type:'claimed',requestId,ok:true});
   }catch{
    if(phase==='claimed'){void settle('unknown');return;}
    try{port.postMessage({type:'claimed',requestId,ok:false});}catch{}
    finish('발송을 시작하지 않았습니다. 최신 요청 상태를 확인해 주세요.');
   }
   return;
  }
  if(m.type==='result'){
   if(phase==='claimed')await settle(m.status==='sent'&&!['accepted','verified'].includes(m.code)?'unknown':m.status);
   else if(phase==='review'||phase==='opening')finish(m.status==='cancelled'?'미발송 · 발송을 취소했습니다.':noConnection);
  }
 }
 try{
  port=connect();port.onDisconnect.addListener(()=>{void globalThis.chrome?.runtime?.lastError;close();});
  port.onMessage.addListener(receive);
  timer=setTimeout(close,7500);
  port.postMessage({type:'review',requestId,recipient:row.recipient,text:row.draft});
 }catch{finish(noConnection);}
 return close;
}
