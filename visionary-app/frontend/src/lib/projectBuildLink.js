import { validSketch } from './buildSketch.js';
import { validProjectFiles } from './agentFiles.js';

// A project link is only a reference. Build independently rereads the item
// and checks the current account, edit capability and actual saved source.
export function projectBuildLink(workspace,account,itemId,capabilities,content) {
  const {ctx,active,status,stale,selectionLost}=workspace;
  if (ctx?.role==='teacher') {
    if (account?.identity!=='teacher' || !account.id || ctx.personId!==account.id ||
        status!=='ready' || stale || selectionLost || !active?.isPersonal || active.role!=='OWNER' ||
        !active.id || active.id!==ctx.workspaceId || capabilities?.edit!==true) return null;
  } else if (ctx?.role!=='student') return null;
  const id=encodeURIComponent(itemId);
  if (capabilities?.edit!==false && validProjectFiles(content?.buildFiles) && content.buildFiles['index.html']?.trim()) {
    return '/dashboard/build?buildApp='+id;
  }
  return validSketch(content?.build)?'/dashboard/build?app='+id:null;
}
