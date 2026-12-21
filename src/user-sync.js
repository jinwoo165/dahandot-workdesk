// Optimistic revisions prevent a stale device from replacing another draft.
const validDraftRow=(key,row)=>row?.state_key===key&&Number.isSafeInteger(row.revision)&&row.revision>0&&typeof row.value?.body==='string';
const sameDraft=(a,b)=>a?.id===b.id&&a?.body===b.body;

export class UserSync {
 constructor({read,write,storage,scope,changed=()=>{}}){
  Object.assign(this,{read,write,storage,scope,changed});this.remote=new Map();this.pending=new Map();this.conflicts=new Map();this.running=null;this.error='';
  this.draftEdits=new Map();
  try{for(const [k,v] of JSON.parse(storage?.getItem(scope)||'[]'))this.pending.set(k,v);}catch{}
 }
 persist(){try{this.storage?.setItem(this.scope,JSON.stringify([...this.pending]));}catch{}}
 get(key){return this.pending.get(key)?.value??this.remote.get(key)?.value;}
 keys(){return new Set([...this.remote.keys(),...this.pending.keys()]);}
 set(key,value){
  const previous=this.pending.get(key),token=crypto.randomUUID();
  if(key.startsWith('draft:'))this.draftEdits.set(key,token);
  this.pending.set(key,{value,revision:previous?.revision??this.remote.get(key)?.revision??0,token});
  this.persist();this.changed();
 }
 remember(row){
  const key=row.state_key,previous=this.remote.get(key);
  if(previous&&row.revision<previous.revision)return;
  this.remote.set(key,row);
  if(this.conflicts.has(key))this.conflicts.set(key,row);
 }
 async load(){
  const rows=await this.read();for(const row of rows)this.remember(row);
  this.changed();await this.flush();
 }
 async confirmDraft(key,draft){
  const changed='최신 초안과 작성한 글이 다릅니다. 초안 비교에서 사용할 글을 선택해 주세요.';
  const waiting='초안이 아직 동기화되지 않았습니다. 연결을 확인하고 다시 보내주세요.';
  const edit=this.draftEdits.get(key);
  const check=()=>{
   // The user may have reopened the composer and saved a new edit while we waited.
   if(this.draftEdits.get(key)!==edit)throw Error('작성 중인 글이 바뀌었습니다. 입력창을 확인한 뒤 다시 보내주세요.');
   if(this.conflicts.has(key))throw Error(changed);
   if(this.pending.has(key))throw Error(waiting);
  };
  const saving=this.pending.has(key);
  await this.flush();
  check();
  // A successful revision-checked write already returned the saved row. For
  // autosaved drafts check this key again without waiting for the next poll.
  if(!saving){
   const rows=await this.read(key);
   const latest=rows.find(row=>row.state_key===key);
   if(!validDraftRow(key,latest))throw Error('저장된 초안을 확인할 수 없습니다. 입력한 글을 보존했습니다. 다시 시도해 주세요.');
   this.remember(latest);
   check();
  }
  const row=this.remote.get(key);
  if(sameDraft(row?.value,draft))return;
  if(!row)throw Error(waiting);
  // The server may have changed or cleared a previously saved draft mid-send.
  // Revision 0 is insert-only. After a reload, this forces another comparison
  // with the existing row until the user explicitly chooses which copy to keep.
  this.conflicts.set(key,row);
  this.pending.set(key,{value:draft,revision:0,token:crypto.randomUUID()});
  this.persist();this.changed();
  throw Error(changed);
 }
 async flush(){
  if(this.running){await this.running;return this.flush();}
  this.running=this.drain();try{await this.running;}finally{this.running=null;}
 }
 async drain(){
  for(const [key,entry] of this.pending){
   if(this.conflicts.has(key))continue;
   try{
    const result=await this.write(key,entry.value,entry.revision);
    if(key.startsWith('draft:')&&(!validDraftRow(key,result?.row)||typeof result.ok!=='boolean'||
      (result.ok&&!sameDraft(result.row.value,entry.value)))){
     this.error='초안 저장을 확인하지 못했습니다. 입력한 글을 유지합니다. 다시 시도해 주세요.';
     this.changed();break;
    }
    this.error='';
    if(result.row)this.remember(result.row);
    if(!result.ok){if(key.startsWith('pref:')){this.pending.delete(key);this.persist();}else this.conflicts.set(key,this.remote.get(key));this.changed();continue;}
    const latest=this.pending.get(key);
    if(latest?.token===entry.token)this.pending.delete(key);
    else if(latest)latest.revision=result.row.revision;
    this.persist();this.changed();
   }catch{this.error='연결을 확인해 주세요. 변경 내용은 이 기기에 보관 중이며 다시 연결하면 동기화합니다.';this.changed();break;}
  }
 }
 resolve(key,useLocal){const remote=this.conflicts.get(key);if(!remote)return;this.conflicts.delete(key);if(useLocal){const entry=this.pending.get(key);if(entry)entry.revision=remote.revision;}else this.pending.delete(key);this.persist();this.changed();return this.flush();}
}
