// Keep the initial inventory separate from actual read receipts. Both are scoped
// to the same private user/workspace. The server keeps the first snapshot.
const initialEvents='read:initial:agenda-v1',initialFiles='read:initial:files-v1';
export async function seedPanelReads(sync,events,files){
 if(!sync)return;
 let pending=false;
 if(sync.get(initialEvents)===undefined){
  sync.set(initialEvents,events.map(e=>e.id));pending=true;
 }
 // file_changes.id is generated only for a new drive/item/change revision.
 if(files&&sync.get(initialFiles)===undefined){
  sync.set(initialFiles,files.reduce((max,file)=>Math.max(max,Number(file.id)||0),0));pending=true;
 }
 if(pending)await sync.flush();
}
export function panelReceipt(kind,item){
 return kind==='event'?['event',item.id,'']:['file',item.drive_id+':'+item.item_id,item.changed_at];
}
export function isPanelAddition(kind,item,sync,demo=false){
 if(demo)return true;
 if(kind==='event'){
  const ids=sync?.get(initialEvents);
  return Array.isArray(ids)&&!ids.includes(item.id);
 }
 const cutoff=sync?.get(initialFiles);
 return Number.isFinite(cutoff)&&Number(item.id)>cutoff;
}
