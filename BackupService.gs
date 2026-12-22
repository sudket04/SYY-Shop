function getOrCreateBackupFolder_() {
  if(BACKUP_FOLDER_ID)return DriveApp.getFolderById(BACKUP_FOLDER_ID);
  var folders = DriveApp.getFoldersByName(BACKUP_FOLDER_NAME);
  if (folders.hasNext()) return folders.next();
  return DriveApp.createFolder(BACKUP_FOLDER_NAME);
}

// Version 3: data-only Full generations and daily deltas. Existing v2 restores remain supported.
var BACKUP_STATE_KEY = 'SYY_BACKUP_STATE_V3';
var BACKUP_TIMEZONE = 'Asia/Bangkok';
var BACKUP_MAX_RUNTIME_MS = 270000;
var BACKUP_SLICE_MS = 180000;
var BACKUP_JOB_KEY = 'SYY_BACKUP_PENDING_V3';
var BACKUP_RETENTION_KEY = 'SYY_BACKUP_RETENTION_V3';
var BACKUP_RETRY_LIMIT = 3;
var BACKUP_SNAPSHOT_MAX_AGE_MS = 3000000;

function backupEndpoint_() {return 'https://firestore.googleapis.com/v1/projects/'+PROJECT_ID+'/databases/(default)/documents';}
function backupCheckResponse_(response,message) {
  var status=response.getResponseCode();
  if(status===200)return;
  var error=new Error(message+' (HTTP '+status+')');
  error.retryable=status===429||status>=500;
  throw error;
}
function backupReadTime_() {
  var response=UrlFetchApp.fetch(backupEndpoint_()+':runQuery',{method:'post',headers:getAuthHeader_(),contentType:'application/json',payload:JSON.stringify({structuredQuery:{from:[{collectionId:'Master_Products'}],limit:1}}),muteHttpExceptions:true});
  backupCheckResponse_(response,'เริ่มเวลา snapshot ของ Backup ไม่สำเร็จ');
  var rows=JSON.parse(response.getContentText()),time=Array.isArray(rows)&&rows.length?rows[rows.length-1].readTime:'';
  if(!time||!isFinite(Date.parse(time)))throw new Error('Backup ไม่มีเวลา snapshot จาก Firestore');return time;
}
function backupChildFolder_(parent,name) {
  assertPrivateBackupFolder_(parent);
  var found=parent.getFoldersByName(name),folder=found.hasNext()?found.next():parent.createFolder(name);
  if(found.hasNext())throw new Error('พบโฟลเดอร์ Backup ชื่อซ้ำ กรุณาตรวจ Drive');
  assertPrivateBackupFolder_(folder);return folder;
}
function backupProjectFolder_() {return backupChildFolder_(getOrCreateBackupFolder_(),PROJECT_ID);}
function backupSingleFile_(folder,name) {
  var files=folder.getFilesByName(name),file=files.hasNext()?files.next():null;
  if(!file||files.hasNext())throw new Error('Backup ไม่มีไฟล์ '+name+' ที่ครบถ้วน');
  assertPrivateBackupItem_(file);return file;
}
function backupFileInFolder_(file,folder) {
  var parents=file.getParents(),found=false;
  while(parents.hasNext())if(parents.next().getId()===folder.getId())found=true;
  if(!found)throw new Error('ไฟล์ Backup อยู่ผิดโฟลเดอร์');
}
function backupParentFolder_(folder) {
  var parents=folder.getParents();if(!parents.hasNext())throw new Error('Backup ไม่มีโฟลเดอร์ต้นทาง');var parent=parents.next();
  if(parents.hasNext())throw new Error('Backup มีโฟลเดอร์ต้นทางซ้ำ');assertPrivateBackupFolder_(parent);return parent;
}
function backupWriteJson_(folder,name,value) {
  var file=folder.createFile(name,JSON.stringify(value),MimeType.PLAIN_TEXT);assertPrivateBackupItem_(file);
  return {id:file.getId(),name:name,bytes:file.getSize(),digest:backupDigest_(file.getBlob().getBytes())};
}
function backupReadJson_(descriptor,folder) {
  if(!descriptor||typeof descriptor.id!=='string'||!/^[a-f0-9]{64}$/.test(descriptor.digest))throw new Error('Backup file descriptor ไม่ถูกต้อง');
  var file=DriveApp.getFileById(descriptor.id);assertPrivateBackupItem_(file);backupFileInFolder_(file,folder);
  var blob=file.getBlob();if(backupDigest_(blob.getBytes())!==descriptor.digest)throw new Error('Backup checksum ไม่ตรง');
  return JSON.parse(blob.getDataAsString());
}
function backupPathValid_(path,document) {
  if(typeof path!=='string'||!path||path.length>6144)return false;
  var segments=path.split('/');return segments.length%2===(document?0:1)&&segments.every(function(x){return x&&x!=='.'&&x!=='..'&&!/^__.*__$/.test(x);});
}
function backupManifest_(folder,sourceProjectId) {
  assertPrivateBackupFolder_(folder);
  var file=backupSingleFile_(folder,'manifest.json'),m=JSON.parse(file.getBlob().getDataAsString());
  var copy=JSON.parse(JSON.stringify(m));delete copy.digest;
  if(m.schemaVersion!==3||m.complete!==true||m.projectId!==(sourceProjectId||PROJECT_ID)||m.databaseId!=='(default)'||
     ['full','incremental'].indexOf(m.kind)<0||m.folderId!==folder.getId()||!Array.isArray(m.parts)||!Array.isArray(m.collections)||
     !m.readTime||!isFinite(Date.parse(m.readTime))||m.imagesIncluded!==false||backupJsonDigest_(copy)!==m.digest)throw new Error('Backup v3 ไม่ครบถ้วนหรือผิดโปรเจกต์');
  if(m.collections.some(function(c){return !backupPathValid_(c.path,false)||!Number.isInteger(c.count)||c.count<0;}))throw new Error('Backup collection ไม่ถูกต้อง');
  var dateFolder=backupParentFolder_(folder),parent=backupParentFolder_(dateFolder),project=null;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(m.backupDay)||dateFolder.getName()!==m.backupDay)throw new Error('Backup อยู่ผิดวันที่');
  if(m.kind==='full'){
    if(m.baseFullId!==folder.getId()||m.previousId||parent.getName()!=='Full')throw new Error('Full Backup อ้างอิงไม่ถูกต้อง');project=backupParentFolder_(parent);
  }else{
    if(typeof m.baseFullId!=='string'||typeof m.previousId!=='string'||!m.previousId||m.previousId===folder.getId())throw new Error('Incremental Backup อ้างอิงไม่ถูกต้อง');
    if(parent.getId()!==m.incrementalGroupId||parent.getName()!==m.baseFullId)throw new Error('Incremental Backup อยู่ผิดรุ่น Full');
    var increments=backupParentFolder_(parent);if(increments.getName()!=='Incremental')throw new Error('Incremental Backup อยู่ผิดโฟลเดอร์');project=backupParentFolder_(increments);
  }
  if(project.getName()!==m.projectId||project.getId()!==m.projectFolderId)throw new Error('Backup folder ผิดโปรเจกต์');
  return m;
}
function backupIndex_(folder,m) {
  var value=backupReadJson_(m.index,folder);
  if(!value||!value.documents||typeof value.documents!=='object'||Array.isArray(value.documents))throw new Error('Backup index ไม่ถูกต้อง');
  Object.keys(value.documents).forEach(function(path){if(!backupPathValid_(path,true)||!/^[a-f0-9]{64}$/.test(value.documents[path]))throw new Error('Backup index path ไม่ถูกต้อง');});
  return value;
}
function backupState_() {
  var raw=PropertiesService.getScriptProperties().getProperty(BACKUP_STATE_KEY);if(!raw)return null;
  var state=JSON.parse(raw);if(state.projectId!==PROJECT_ID||typeof state.lastFolderId!=='string'||typeof state.projectFolderId!=='string')throw new Error('Backup state ไม่ถูกต้อง');return state;
}
function backupCheckDeadline_(start) {if(Date.now()-start>BACKUP_MAX_RUNTIME_MS)throw new Error('Backup เกินเวลาที่ปลอดภัย ไม่เผยแพร่ชุดข้อมูลที่อ่านไม่ครบ');}
function backupDiscoveryBatch_(pending,readTime,start){
  backupCheckDeadline_(start);var part=pending.slice(0,20),result=[],remaining=pending.slice(part.length);
  if(!part.length)return {paths:result,pending:remaining};
  var responses=UrlFetchApp.fetchAll(part.map(function(item){return {url:backupEndpoint_()+(item.path?'/'+item.path.split('/').map(encodeURIComponent).join('/'):'')+':listCollectionIds',method:'post',headers:getAuthHeader_(),contentType:'application/json',payload:JSON.stringify({pageSize:100,readTime:readTime,pageToken:item.token}),muteHttpExceptions:true};}));
  responses.forEach(function(response,i){
    backupCheckResponse_(response,'ค้นหา Collection สำหรับ Backup ไม่สำเร็จ');
    var body=JSON.parse(response.getContentText()),item=part[i],seen=Object.assign(Object.create(null),item.seen);
    (body.collectionIds||[]).forEach(function(id){var path=(item.path?item.path+'/':'')+id;if(!backupPathValid_(path,false))throw new Error('Collection path ไม่ถูกต้อง');result.push(path);});
    if(body.nextPageToken){if(seen[body.nextPageToken])throw new Error('Collection pagination วนซ้ำ');seen[body.nextPageToken]=true;remaining.push({path:item.path,token:body.nextPageToken,seen:seen});}
  });
  return {paths:result,pending:remaining};
}
function backupCollectionIds_(parents,readTime,start) {
  var result=[],pending=parents.map(function(path){return {path:path,token:'',seen:Object.create(null)};});
  while(pending.length){
    var batch=backupDiscoveryBatch_(pending,readTime,start);result=result.concat(batch.paths);pending=batch.pending;
  }
  return result;
}
function backupCapture_(run,priorIndex,readTime,start,checkpoint) {
  var state=checkpoint&&checkpoint.phase?checkpoint:{phase:'capture',known:Object.create(null),queue:[],discovery:[{path:'',token:'',seen:Object.create(null)}],index:{documents:Object.create(null)},collections:[],parts:[],collectionFolders:Object.create(null),written:0,deleted:0,read:0,requiresAuthKey:false,current:null};
  state.discovery=state.discovery||[]; // Older v1 checkpoints already completed their pending discovery.
  function pause(){backupCheckDeadline_(start);return checkpoint&&Date.now()-start>=BACKUP_SLICE_MS;}
  function writePart(path,upserts,removals){
    if(!upserts.length&&!removals.length)return;
    var folder=Object.prototype.hasOwnProperty.call(state.collectionFolders,path)?DriveApp.getFolderById(state.collectionFolders[path]):null;if(!folder){folder=run.createFolder(path.indexOf('/')<0?path:path.split('/').pop()+'__'+backupJsonDigest_(path).slice(0,12));assertPrivateBackupFolder_(folder);state.collectionFolders[path]=folder.getId();}
    var descriptor=backupWriteJson_(folder,'part-'+String(state.parts.length+1)+'.json',{collection:path,upserts:upserts,deleted:removals});descriptor.folderId=folder.getId();descriptor.collection=path;state.parts.push(descriptor);state.written+=upserts.length;state.deleted+=removals.length;
  }
  while(state.phase==='capture'&&(state.queue.length||state.current||state.discovery.length)){
      if(pause())return {pending:true,state:state};
      if(state.discovery.length){var discovered=backupDiscoveryBatch_(state.discovery,readTime,start);state.queue=state.queue.concat(discovered.paths);state.discovery=discovered.pending;continue;}
      if(!state.current){var next=state.queue.shift();if(Object.prototype.hasOwnProperty.call(state.known,next))continue;state.known[next]=true;state.current={path:next,token:'',seen:Object.create(null),count:0};}
      var current=state.current,path=current.path;
      var url=backupEndpoint_()+'/'+path.split('/').map(encodeURIComponent).join('/')+'?pageSize=100&showMissing=true&readTime='+encodeURIComponent(readTime)+(current.token?'&pageToken='+encodeURIComponent(current.token):'');
      var response=UrlFetchApp.fetch(url,{method:'get',headers:getAuthHeader_(),muteHttpExceptions:true});
      backupCheckResponse_(response,'อ่าน Backup Collection '+path+' ไม่สำเร็จ');
      var body=JSON.parse(response.getContentText()),parents=[],upserts=[];
      (body.documents||[]).forEach(function(doc){
        var prefix='projects/'+PROJECT_ID+'/databases/(default)/documents/',docPath=String(doc.name||'').slice(prefix.length);
        if(String(doc.name||'').indexOf(prefix)!==0||!backupPathValid_(docPath,true)||docPath.slice(0,docPath.lastIndexOf('/'))!==path)throw new Error('Backup document path ไม่ตรง');
        parents.push(docPath);
        // Missing parents have subcollections, but are not themselves stored documents.
        if(!doc.updateTime&&!doc.createTime)return;
        var item={path:docPath,fields:doc.fields||{},updateTime:doc.updateTime||'',createTime:doc.createTime||''},hash=backupJsonDigest_(item);
        if(docPath.split('/')[0]==='Master_Users'&&String(parseFirestoreValue_(item.fields.Totp_Enabled))==='true')state.requiresAuthKey=true;
        if(Object.prototype.hasOwnProperty.call(state.index.documents,docPath))throw new Error('Backup document ซ้ำ');
        state.index.documents[docPath]=hash;current.count++;state.read++;
        if(!priorIndex||priorIndex.documents[docPath]!==hash)upserts.push(item);
      });
      writePart(path,upserts,[]);
      state.discovery=parents.map(function(parent){return {path:parent,token:'',seen:Object.create(null)};});
      current.token=body.nextPageToken||'';if(current.token&&Object.prototype.hasOwnProperty.call(current.seen,current.token))throw new Error('Backup pagination วนซ้ำ');if(current.token)current.seen[current.token]=true;
      if(!current.token){state.collections.push({path:path,count:current.count});state.current=null;}
  }
  if(state.phase==='capture'){state.phase='deletions';state.removals=Object.create(null);if(priorIndex)Object.keys(priorIndex.documents).forEach(function(docPath){if(!Object.prototype.hasOwnProperty.call(state.index.documents,docPath)){var path=docPath.slice(0,docPath.lastIndexOf('/'));(state.removals[path]||(state.removals[path]=[])).push(docPath);}});state.removalPaths=Object.keys(state.removals);}
  while(state.removalPaths.length){if(pause())return {pending:true,state:state};var removedPath=state.removalPaths.shift();writePart(removedPath,[],state.removals[removedPath]);}
  state.collections.sort(function(a,b){return a.path.localeCompare(b.path);});return state;
}
// Verify every source part before starting a new DB snapshot. Keep digests,
// not a second in-memory copy of every business row, in the private checkpoint.
function backupVerifyBase_(folderId,sourceProjectId,start,checkpoint){
  var state=checkpoint||{phase:'chain',next:folderId,seen:Object.create(null),base:'',projectFolderId:'',chain:[],version:0,part:0,lastTime:0,documents:Object.create(null),authUsers:Object.create(null),changes:Object.create(null)};
  function pause(){backupCheckDeadline_(start);return Date.now()-start>=BACKUP_SLICE_MS;}
  while(state.phase==='chain'&&state.next){
    if(pause())return {pending:true,state:state};
    var id=state.next;if(Object.prototype.hasOwnProperty.call(state.seen,id))throw new Error('Incremental chain วนซ้ำ');
    var folder=DriveApp.getFolderById(id),m=backupManifest_(folder,sourceProjectId),date=backupParentFolder_(folder),project=m.kind==='full'?backupParentFolder_(backupParentFolder_(date)):backupParentFolder_(backupParentFolder_(backupParentFolder_(date)));
    state.base=state.base||m.baseFullId;state.projectFolderId=state.projectFolderId||project.getId();
    if(m.baseFullId!==state.base||project.getId()!==state.projectFolderId)throw new Error('Incremental chain ข้ามรุ่น Full หรือโฟลเดอร์');
    state.seen[id]=true;state.chain.push(m);state.next=m.previousId;
  }
  if(state.phase==='chain'){
    state.chain.reverse();if(!state.chain.length||state.chain[0].kind!=='full'||state.chain[0].folderId!==state.base)throw new Error('Incremental ไม่มี Full ต้นทาง');state.phase='parts';
  }
  while(state.version<state.chain.length){
    if(pause())return {pending:true,state:state};
    var manifest=state.chain[state.version],run=DriveApp.getFolderById(manifest.folderId),time=Date.parse(manifest.readTime);
    // A manifest must still be the same version when a paused validator resumes.
    if(backupManifest_(run,sourceProjectId).digest!==manifest.digest)throw new Error('Backup manifest checksum เปลี่ยนระหว่างตรวจ');
    if(time<state.lastTime)throw new Error('Incremental chain มีเวลาย้อนกลับ');
    // The manifest check already walked the run's ancestors. A part folder is
    // checked once per execution, while every individual part is still verified.
    var partFolders=Object.create(null),checkedFolders=Object.create(null);
    checkedFolders[run.getId()]=true;
    while(state.part<manifest.parts.length){
      if(pause())return {pending:true,state:state};
      var part=manifest.parts[state.part],partFolder=partFolders[part.folderId];
      if(!partFolder){
        partFolder=DriveApp.getFolderById(part.folderId);
        assertPrivateBackupFolder_(partFolder,checkedFolders);backupFileInFolder_(partFolder,run);
        partFolders[part.folderId]=partFolder;
      }
      var payload=backupReadJson_(part,partFolder);
      if(!backupPathValid_(payload.collection,false)||payload.collection!==part.collection||!Array.isArray(payload.upserts)||!Array.isArray(payload.deleted))throw new Error('Backup part ไม่ถูกต้อง');
      payload.upserts.forEach(function(doc){
        if(!doc||!backupPathValid_(doc.path,true)||doc.path.slice(0,doc.path.lastIndexOf('/'))!==payload.collection||!doc.fields||typeof doc.fields!=='object'||Array.isArray(doc.fields)||typeof doc.updateTime!=='string'||typeof doc.createTime!=='string'||Object.prototype.hasOwnProperty.call(state.changes,doc.path))throw new Error('Backup document ไม่ถูกต้องหรือซ้ำ');
        state.changes[doc.path]=true;state.documents[doc.path]=backupJsonDigest_(doc);
        if(doc.path.split('/')[0]==='Master_Users')state.authUsers[doc.path]=String(parseFirestoreValue_(doc.fields.Totp_Enabled))==='true';
      });
      payload.deleted.forEach(function(path){
        if(manifest.kind==='full'||!backupPathValid_(path,true)||path.slice(0,path.lastIndexOf('/'))!==payload.collection||Object.prototype.hasOwnProperty.call(state.changes,path)||!Object.prototype.hasOwnProperty.call(state.documents,path))throw new Error('Backup deletion ไม่ถูกต้อง');
        state.changes[path]=true;delete state.documents[path];delete state.authUsers[path];
      });
      state.part++;
    }
    if(pause())return {pending:true,state:state};
    var index=backupIndex_(run,manifest),paths=Object.keys(state.documents);
    if(paths.length!==Object.keys(index.documents).length||paths.some(function(path){return state.documents[path]!==index.documents[path];}))throw new Error('Backup chain มีข้อมูลไม่ครบหรือ checksum ไม่ตรง');
    var counts=Object.create(null);paths.forEach(function(path){var collection=path.slice(0,path.lastIndexOf('/'));counts[collection]=(counts[collection]||0)+1;});
    manifest.collections.forEach(function(collection){if((counts[collection.path]||0)!==collection.count)throw new Error('Backup document count ไม่ตรง');delete counts[collection.path];});if(Object.keys(counts).length)throw new Error('Backup ไม่ได้ระบุ Collection ครบ');
    var properties=backupReadJson_(manifest.scriptProperties,run);if(!properties||typeof properties!=='object'||Array.isArray(properties))throw new Error('Backup Properties ไม่ถูกต้อง');
    state.properties=properties;state.lastTime=time;state.version++;state.part=0;state.changes=Object.create(null);
  }
  if(Object.keys(state.authUsers).some(function(path){return state.authUsers[path];})&&!state.properties.AUTH_MASTER_KEY)throw new Error('Backup ไม่มีคีย์สำหรับกู้คืน TOTP');
  return {manifest:state.chain[state.chain.length-1],index:{documents:state.documents},properties:state.properties};
}
function backupPendingJob_(){
  var raw=PropertiesService.getScriptProperties().getProperty(BACKUP_JOB_KEY);if(!raw)return null;
  var job=JSON.parse(raw);if(job.projectId!==PROJECT_ID||typeof job.folderId!=='string'||!job.checkpoint||!Number.isFinite(job.startedAt))throw new Error('Checkpoint ของ Backup ไม่ถูกต้อง กรุณาตรวจสอบก่อนเริ่มใหม่');return job;
}
function backupPendingResult_(job){return {success:true,pending:true,kind:job.kind,phase:job.phase||'capture',folderId:job.folderId,readDocuments:job.readDocuments||0,startedAt:job.startedAt,message:job.phase==='verify'?'กำลังตรวจ checksum ของ Backup ต้นทาง ระบบจะทำต่ออัตโนมัติ':'กำลังสำรองข้อมูลเป็นช่วง ระบบจะทำต่ออัตโนมัติ'};}
function backupContinuationTriggers_(keep){
  if(!ScriptApp.getProjectTriggers)return;
  try{
    ScriptApp.getProjectTriggers().forEach(function(t){if(t.getHandlerFunction()==='continueBackupJob_'&&t.getUniqueId()!==keep)try{ScriptApp.deleteTrigger(t);}catch(e){console.warn('Backup continuation cleanup: '+e.message);}});
  }catch(e){console.warn('Backup continuation inventory: '+e.message);}
}
function backupQueueContinuation_(delay) {
  var trigger=ScriptApp.newTrigger('continueBackupJob_').timeBased().after(delay||60000).create();
  backupContinuationTriggers_(trigger.getUniqueId());
}
function backupDiscardCheckpoint_(folder,descriptor,prefix) {
  if(!descriptor||typeof descriptor.name!=='string'||descriptor.name.indexOf(prefix)!==0)return;
  try{
    var file=DriveApp.getFileById(descriptor.id);
    if(file.getName()!==descriptor.name)return;
    assertPrivateBackupItem_(file);backupFileInFolder_(file,folder);file.setTrashed(true);
  }catch(e){console.warn('Backup checkpoint cleanup: '+e.message);}
}
function backupTransientError_(error) {
  return error.retryable===true || (error.retryable!==false &&
    /ข้อผิดพลาดของเซิร์ฟเวอร์|โปรดรอสักครู่แล้วลองอีกครั้ง|temporar|server error|internal error|timeout|timed out|network|rate limit|unavailable|เกินเวลาที่ปลอดภัย/i.test(error.message));
}
function backupPauseAfterError_(pending,error) {
  var props=PropertiesService.getScriptProperties();
  pending.lastError=String(error.message).slice(0,250);pending.retrying=false;
  if(backupTransientError_(error)&&(pending.retryCount||0)<BACKUP_RETRY_LIMIT){
    pending.retryCount=(pending.retryCount||0)+1;
    try{
      backupQueueContinuation_(60000*Math.pow(2,pending.retryCount-1));
      pending.retrying=true;
    }catch(e){console.warn('Backup retry scheduling: '+e.message);}
  }
  props.setProperty(BACKUP_JOB_KEY,JSON.stringify(pending));
}
function backupSaveJob_(run,context,capture,priorIndex,oldJob){
  var descriptor=backupWriteJson_(run,'checkpoint-'+Utilities.getUuid()+'.json',{schemaVersion:1,context:context,capture:capture,priorIndex:priorIndex});
  var props=PropertiesService.getScriptProperties();
  var job={projectId:PROJECT_ID,folderId:run.getId(),checkpoint:descriptor,kind:context.kind,phase:capture.phase==='verify-base'?'verify':'capture',startedAt:context.startedAt,readDocuments:capture.read,scheduledMarker:oldJob&&oldJob.scheduledMarker||context.scheduledMarker||''};
  props.setProperty(BACKUP_JOB_KEY,JSON.stringify(job));
  if(oldJob)backupDiscardCheckpoint_(run,oldJob.checkpoint,'checkpoint-');
  try{backupQueueContinuation_();return backupPendingResult_(job);}
  catch(e){
    job.lastError='ตั้งรอบทำต่อไม่สำเร็จ: '+e.message;
    try{props.setProperty(BACKUP_JOB_KEY,JSON.stringify(job));}catch(ignored){}
    return {success:false,pending:true,needsResume:true,kind:job.kind,folderId:job.folderId,errors:[job.lastError]};
  }
}
function backupResume_(job){
  var start=Date.now(),result=backupAllDataToBackup_(job?job.kind:'full',false,start,true,{deferRetention:!!(job&&job.scheduledMarker)});
  if(result.success&&!result.pending&&job&&job.scheduledMarker){
    if(result.kind==='full'){var delta=backupAllDataToBackup_('incremental',true,start,false,{cleanupAfter:true,scheduledMarker:job.scheduledMarker});if(!delta.success)return Object.assign({},delta,{errors:['Full สำเร็จ แต่ Daily Incremental ไม่สำเร็จ: '+delta.errors.join('; ')],full:result});if(delta.pending)return delta;if(delta.warnings&&delta.warnings.length)result.warnings=(result.warnings||[]).concat(delta.warnings);}
    PropertiesService.getScriptProperties().setProperty('SYY_BACKUP_LAST_DAY',job.scheduledMarker);
  }
  return result;
}
function continueBackupJob_(){
  var job=backupPendingJob_();if(!job){
    if(backupRetentionJob_())return backupContinueRetention_();
    backupContinuationTriggers_('');return {success:true,skipped:true};
  }
  var result=backupResume_(job);
  if(!result.success){
    if(result.errors.some(function(error){return error==='มี Backup อีกงานกำลังทำงานอยู่';})){
      backupQueueContinuation_();return backupPendingResult_(job);
    }
    throw new Error('Backup ต่อไม่สำเร็จ: '+result.errors.join('; '));
  }
  return result;
}
function backupAllDataToBackup_(kind,reuseSnapshot,jobStart,resume,workflow) {
  kind=kind||'full';var result={success:false,collections:{},errors:[]},run=null,published=false,trustedRun=false,lock=LockService.getUserLock(),start=jobStart===undefined?Date.now():jobStart;
  if(!lock.tryLock(100)){result.errors.push('มี Backup อีกงานกำลังทำงานอยู่');return result;}
  try{
    var pending=backupPendingJob_(),context=null,captureState={},priorIndex=null,properties,readTime,project,previous=null,previousFolder=null,baseFullId='',group=null,day,probeReads=0,manifestExists=false;workflow=workflow||{};
    if(pending&&!resume)return backupPendingResult_(pending);
    if(pending){
      run=DriveApp.getFolderById(pending.folderId);assertPrivateBackupFolder_(run);
      var saved=backupReadJson_(pending.checkpoint,run);context=saved.context;
      var verifying=saved.capture&&saved.capture.phase==='verify-base';
      if(saved.schemaVersion!==1||!context||context.projectId!==PROJECT_ID||context.folderId!==run.getId()||context.startedAt!==pending.startedAt||['full','incremental'].indexOf(context.kind)<0||!verifying&&!isFinite(Date.parse(context.readTime))||!saved.capture||!Array.isArray(saved.capture.queue))throw new Error('Checkpoint ของ Backup ไม่ครบถ้วน');
      project=backupProjectFolder_();if(project.getId()!==context.projectFolderId)throw new Error('โฟลเดอร์ปลายทางเปลี่ยนระหว่าง Backup');
      var dateParent=backupParentFolder_(run),typeParent=backupParentFolder_(dateParent),runProject;
      if(dateParent.getName()!==context.day)throw new Error('Checkpoint ของ Backup อยู่ผิดวันที่');
      if(context.kind==='full'){if(typeParent.getName()!=='Full'||context.baseFullId!==run.getId())throw new Error('Checkpoint ของ Full Backup อยู่ผิดโฟลเดอร์');runProject=backupParentFolder_(typeParent);}
      else{if(typeParent.getId()!==context.groupId||typeParent.getName()!==context.baseFullId)throw new Error('Checkpoint ของ Incremental Backup อยู่ผิดรุ่น');var incrementalParent=backupParentFolder_(typeParent);if(incrementalParent.getName()!=='Incremental')throw new Error('Checkpoint ของ Backup อยู่ผิดโฟลเดอร์');runProject=backupParentFolder_(incrementalParent);}
      if(runProject.getId()!==project.getId())throw new Error('Checkpoint ของ Backup อยู่ผิดโปรเจกต์');
      trustedRun=true;
      manifestExists=run.getFilesByName('manifest.json').hasNext();
      if(!manifestExists&&!verifying&&Date.now()-Date.parse(context.readTime)>BACKUP_SNAPSHOT_MAX_AGE_MS)throw new Error('Snapshot ของ Backup หมดเวลา กรุณาเริ่ม Backup ใหม่');
      kind=context.kind;properties=context.properties;readTime=context.readTime;priorIndex=saved.priorIndex;captureState=saved.capture;previous=context.previous;baseFullId=context.baseFullId;group=context.groupId?DriveApp.getFolderById(context.groupId):null;day=context.day;
      reuseSnapshot=!!context.reuseSnapshot;
    }else{
    if(['full','incremental'].indexOf(kind)<0)throw new Error('ชนิด Backup ไม่ถูกต้อง');
    project=backupProjectFolder_();var state=kind==='incremental'?backupState_():null;
    if(state&&state.projectFolderId!==project.getId())state=null;
    if(state){previousFolder=DriveApp.getFolderById(state.lastFolderId);previous=backupManifest_(previousFolder);if(previous.projectFolderId!==project.getId())throw new Error('Backup ต้นทางอยู่ผิดปลายทาง');captureState={phase:'verify-base',queue:[],verification:null,read:0};}
    else if(kind==='incremental'){kind='full';result.bootstrap=true;}
    properties=previous?null:backupScriptProperties_();readTime=previous?'':backupReadTime_();if(!previous)probeReads++;
    day=Utilities.formatDate(new Date(),BACKUP_TIMEZONE,'yyyy-MM-dd');var suffix=Utilities.formatDate(new Date(),BACKUP_TIMEZONE,'HH-mm-ss')+'_'+Utilities.getUuid();
    if(kind==='full'){run=backupChildFolder_(backupChildFolder_(project,'Full'),day).createFolder('full_'+suffix);baseFullId=run.getId();}
    else{baseFullId=previous.baseFullId;group=backupChildFolder_(backupChildFolder_(project,'Incremental'),baseFullId);run=backupChildFolder_(group,day).createFolder('incremental_'+suffix);}
    assertPrivateBackupFolder_(run);
    trustedRun=true;
    context={projectId:PROJECT_ID,projectFolderId:project.getId(),folderId:run.getId(),kind:kind,readTime:readTime,startedAt:Date.now(),properties:properties,previous:previous,baseFullId:baseFullId,groupId:group?group.getId():'',day:day,reuseSnapshot:!!reuseSnapshot,deferRetention:!!workflow.deferRetention,cleanupAfter:!!workflow.cleanupAfter,scheduledMarker:workflow.scheduledMarker||''};
    }
    var m,descriptor;
    if(manifestExists){
      // The Drive write may have succeeded before the previous execution lost its reply.
      published=true;
      m=backupManifest_(run);
      if(m.kind!==kind||m.baseFullId!==baseFullId||m.previousId!==(previous?previous.folderId:'')||
        (readTime&&m.readTime!==readTime)||(reuseSnapshot&&previous&&m.readTime!==previous.readTime))throw new Error('Checkpoint ไม่ตรงกับ Backup ที่เผยแพร่แล้ว');
      backupIndex_(run,m);
      backupReadJson_(m.scriptProperties,run);
      var existing=backupSingleFile_(run,'manifest.json');
      descriptor={id:existing.getId(),bytes:existing.getSize()};
    } else {
    if(captureState.phase==='verify-base'){
      if(!previous)throw new Error('Checkpoint ไม่มี Backup ต้นทาง');
      var checked=backupVerifyBase_(previous.folderId,PROJECT_ID,start,captureState.verification);
      if(checked.pending){captureState.verification=checked.state;return backupSaveJob_(run,context,captureState,null,pending);}
      if(checked.manifest.digest!==previous.digest)throw new Error('Backup ต้นทาง checksum เปลี่ยน');
      priorIndex=checked.index;properties=reuseSnapshot?checked.properties:backupScriptProperties_();readTime=reuseSnapshot?previous.readTime:backupReadTime_();if(!reuseSnapshot)probeReads++;
      if(Date.parse(readTime)<Date.parse(previous.readTime))throw new Error('เวลา Backup ย้อนกลับจากรุ่นก่อนหน้า');
      context.properties=properties;context.readTime=readTime;captureState={};
    }
    var capture=reuseSnapshot&&previous?{index:priorIndex,collections:previous.collections,parts:[],written:0,deleted:0,read:0}:backupCapture_(run,priorIndex,readTime,start,captureState);
    if(capture.pending)return backupSaveJob_(run,context,capture.state,priorIndex,pending);
    if(capture.requiresAuthKey&&!properties.AUTH_MASTER_KEY)throw new Error('Backup ไม่มีคีย์สำหรับกู้คืน TOTP');
    if(backupJsonDigest_(properties)!==backupJsonDigest_(backupScriptProperties_()))throw new Error('Script Properties เปลี่ยนระหว่าง Backup กรุณาลองใหม่');
    m={schemaVersion:3,complete:true,projectId:PROJECT_ID,projectFolderId:project.getId(),databaseId:'(default)',kind:kind,folderId:run.getId(),baseFullId:baseFullId,previousId:previous?previous.folderId:'',incrementalGroupId:group?group.getId():'',backupDay:day,backupDate:new Date().toISOString(),readTime:readTime,imagesIncluded:false,collections:capture.collections,parts:capture.parts,written:capture.written,deleted:capture.deleted,readDocuments:capture.read,
      index:backupWriteJson_(run,'index.json',capture.index),scriptProperties:backupWriteJson_(run,'script-properties.json',properties)};
    backupCheckDeadline_(start);
    m.digest=backupJsonDigest_(m);
    published=true;
    descriptor=backupWriteJson_(run,'manifest.json',m);
    }
    PropertiesService.getScriptProperties().setProperty(BACKUP_STATE_KEY,JSON.stringify({projectId:PROJECT_ID,projectFolderId:project.getId(),lastFolderId:run.getId(),baseFullId:baseFullId}));
    if(pending){PropertiesService.getScriptProperties().deleteProperty(BACKUP_JOB_KEY);backupContinuationTriggers_('');backupDiscardCheckpoint_(run,pending.checkpoint,'checkpoint-');}
    result.success=true;result.kind=kind;result.folderId=run.getId();result.fileId=descriptor.id;result.fileName=run.getName();result.url=run.getUrl();result.written=m.written;result.deleted=m.deleted;result.readDocuments=m.readDocuments;result.snapshotProbeReads=probeReads;result.fileSizeKB=Math.round((m.parts.reduce(function(n,p){return n+p.bytes;},0)+m.index.bytes+m.scriptProperties.bytes+descriptor.bytes)/1024);
    m.collections.forEach(function(c){result.collections[c.path]=c.count;});
    console.log('Backup published '+JSON.stringify({kind:kind,day:day,documents:m.readDocuments,written:m.written,deleted:m.deleted}));
    if((kind==='full'&&!context.deferRetention)||(kind!=='full'&&(context.cleanupAfter||backupRetentionJob_())))result.warnings=cleanupOldBackups_(project,start);
  }catch(e){result.errors.push(e.message);
    var resumable=pending&&run&&(!published||backupTransientError_(e))&&!/Checkpoint|Snapshot.*หมดเวลา|โฟลเดอร์ปลายทางเปลี่ยน|checksum|Script Properties เปลี่ยน|ส่วนตัว|ผิดโปรเจกต์/.test(e.message);
    if(resumable){result.pending=true;result.folderId=run.getId();try{backupPauseAfterError_(pending,e);}catch(ignored){}result.needsResume=!pending.retrying;}
    else{if(pending&&run)try{PropertiesService.getScriptProperties().deleteProperty(BACKUP_JOB_KEY);backupContinuationTriggers_('');}catch(ignored){}if(trustedRun&&!published){try{run.setTrashed(true);}catch(ignore){}}}
  }
  finally{lock.releaseLock();}return result;
}
function backupAssertTreePrivate_(roots,start,cursor) {
  cursor=cursor||{pending:roots.map(function(folder){return folder.getId();}),phase:'files',token:''};
  while(cursor.pending.length&&Date.now()-start<BACKUP_SLICE_MS){
    var folder=DriveApp.getFolderById(cursor.pending[0]);assertPrivateBackupFolder_(folder);
    if(cursor.phase==='files'){
      var files=cursor.token?DriveApp.continueFileIterator(cursor.token):folder.getFiles();
      while(files.hasNext()){
        if(Date.now()-start>=BACKUP_SLICE_MS){cursor.token=files.getContinuationToken();return cursor;}
        assertPrivateBackupItem_(files.next());
      }
      cursor.phase='folders';cursor.token='';
    }
    var children=cursor.token?DriveApp.continueFolderIterator(cursor.token):folder.getFolders();
    while(children.hasNext()){
      if(Date.now()-start>=BACKUP_SLICE_MS){cursor.token=children.getContinuationToken();return cursor;}
      cursor.pending.push(children.next().getId());
    }
    cursor.pending.shift();cursor.phase='files';cursor.token='';
  }
  return cursor;
}
function backupDateRunFolders_(typeFolder) {
  var result=[],dates=typeFolder.getFolders();while(dates.hasNext()){var date=dates.next();if(!/^\d{4}-\d{2}-\d{2}$/.test(date.getName()))continue;assertPrivateBackupFolder_(date);var runs=date.getFolders();while(runs.hasNext())result.push(runs.next());}return result;
}
function backupRetentionJob_() {
  var value=PropertiesService.getScriptProperties().getProperty(BACKUP_RETENTION_KEY);
  if(!value)return null;
  try{
    var job=JSON.parse(value);
    return job&&typeof job.projectFolderId==='string'&&job.checkpoint?job:null;
  }catch(e){console.warn('Backup retention checkpoint pointer: '+e.message);return null;}
}
function backupContinueRetention_() {
  var lock=LockService.getUserLock();
  if(!lock.tryLock(100)){
    backupQueueContinuation_();
    return {success:true,pending:true};
  }
  try{
    var warnings=cleanupOldBackups_(backupProjectFolder_(),Date.now());
    return {success:true,pending:!!backupRetentionJob_(),warnings:warnings};
  }finally{lock.releaseLock();}
}
function cleanupOldBackups_(project,start) {
  start=start===undefined?Date.now():start;
  var props=PropertiesService.getScriptProperties(),job=backupRetentionJob_(),state=null;
  if(job&&job.projectFolderId!==project.getId())job=null;
  function save(message,delay){
    if(!state)return [message];
    var descriptor=backupWriteJson_(project,'retention-checkpoint-'+Utilities.getUuid()+'.json',state);
    props.setProperty(BACKUP_RETENTION_KEY,JSON.stringify({projectFolderId:project.getId(),checkpoint:descriptor}));
    if(job)backupDiscardCheckpoint_(project,job.checkpoint,'retention-checkpoint-');
    try{backupQueueContinuation_(delay);}
    catch(e){console.warn('Backup retention scheduling: '+e.message);return [message+' · จะตรวจต่อในรอบ Backup ถัดไป'];}
    return [message];
  }
  function finish(){
    if(!job)return;
    props.deleteProperty(BACKUP_RETENTION_KEY);backupDiscardCheckpoint_(project,job.checkpoint,'retention-checkpoint-');backupContinuationTriggers_('');
  }
  try{
    var active=backupState_(),base=active&&active.projectFolderId===project.getId()?active.baseFullId:'';
    if(job)state=backupReadJson_(job.checkpoint,project);
    if(!state||state.base!==base){
      var list=backupDateRunFolders_(backupChildFolder_(project,'Full')).filter(function(folder){return folder.getName().indexOf('full_')===0;});
      if(list.length<=BACKUP_KEEP_COUNT){finish();return [];}
      var candidates=list.map(function(folder){return {id:folder.getId(),created:folder.getDateCreated().getTime()};});
      candidates.sort(function(a,b){return b.created-a.created;});
      state={base:base,candidates:candidates.map(function(item){return item.id;}),next:0,kept:[],verification:null,retire:null};
    }
    var pendingMessage='กำลังตรวจ Full Backup และจำกัดจำนวนรุ่นต่อเป็นช่วง';
    while(state.next<state.candidates.length){
      if(Date.now()-start>=BACKUP_SLICE_MS)return save(pendingMessage);
      var id=state.candidates[state.next];
      if(!state.retire){
        var checked;
        try{checked=backupVerifyBase_(id,PROJECT_ID,start,state.verification);}
        catch(e){
          state.verification=null;
          if(backupTransientError_(e))throw e;
          // Keep damaged or moved folders. They do not qualify as a retained Full.
          state.next++;continue;
        }
        if(checked.pending){state.verification=checked.state;return save(pendingMessage);}
        state.verification=null;
        if(checked.manifest.kind!=='full'||checked.manifest.projectFolderId!==project.getId()){state.next++;continue;}
        if(state.kept.length<BACKUP_KEEP_COUNT){state.kept.push({id:id,digest:checked.manifest.digest});state.next++;continue;}
        if(id===base){state.next++;continue;}
        state.retire={id:id,digest:checked.manifest.digest};
      }
      if(Date.now()-start>=BACKUP_SLICE_MS)return save(pendingMessage);
      var folder=DriveApp.getFolderById(state.retire.id);
      if(backupManifest_(folder).digest!==state.retire.digest)throw new Error('Full Backup เปลี่ยนก่อนจัดเก็บรุ่น');
      // Recheck the retained manifests before moving any older generation to Trash.
      state.kept.forEach(function(entry){
        if(backupManifest_(DriveApp.getFolderById(entry.id)).digest!==entry.digest)throw new Error('Full Backup รุ่นที่จะเก็บไว้เปลี่ยน กรุณาตรวจสอบ');
      });
      var groups=backupChildFolder_(project,'Incremental').getFoldersByName(state.retire.id),group=groups.hasNext()?groups.next():null;
      if(groups.hasNext())throw new Error('พบโฟลเดอร์ Incremental ของ Full รุ่นเดียวกันซ้ำ');
      var groupId=group?group.getId():'';
      if(state.retire.groupId!==groupId){state.retire.groupId=groupId;state.retire.acl=null;}
      state.retire.acl=backupAssertTreePrivate_(group?[folder,group]:[folder],start,state.retire.acl);
      if(state.retire.acl.pending.length||Date.now()-start>=BACKUP_SLICE_MS)return save(pendingMessage);
      if(group){assertPrivateBackupFolder_(group);group.setTrashed(true);}
      var date=backupParentFolder_(folder);folder.setTrashed(true);
      if(!date.getFolders().hasNext()&&!date.getFiles().hasNext())date.setTrashed(true);
      state.retire=null;state.next++;
    }
    finish();
    return [];
  }catch(e){
    var warning='Backup สำเร็จ แต่การจำกัดจำนวนรุ่นยังไม่เสร็จ: '+e.message;
    console.warn(warning);
    // No short retry loop for permanent errors; a later Backup can resume with fresh Drive state.
    if(state&&backupTransientError_(e)&&Date.now()-start>=BACKUP_SLICE_MS){
      try{return save(warning);}catch(ignored){}
    }
    return [warning];
  }
}
function backupNow_() {return backupResume_(backupPendingJob_());}
function weeklyBackupJob_() {var result=backupAllDataToBackup_('full');if(!result.success)throw new Error('Full Backup ไม่สำเร็จ: '+result.errors.join('; '));return result;}
function dailyBackupJob_() {
  var start=Date.now(),day=Utilities.formatDate(new Date(),BACKUP_TIMEZONE,'yyyy-MM-dd'),properties=PropertiesService.getScriptProperties(),project=backupProjectFolder_();
  var marker=JSON.stringify({day:day,projectFolderId:project.getId()});
  if(properties.getProperty('SYY_BACKUP_LAST_DAY')===marker)return {success:true,skipped:true,reason:'สำรองตามตารางวันนี้สำเร็จแล้ว'};
  var pending=backupPendingJob_();
  if(pending){
    var resumed=backupResume_(pending);
    // A missed continuation is retried by the daily schedule. An expired snapshot is discarded before starting a fresh one.
    if(!resumed.success&&!(resumed.errors.some(function(e){return /Snapshot.*หมดเวลา/.test(e);})&&!backupPendingJob_()))throw new Error('Backup ต่อไม่สำเร็จ: '+resumed.errors.join('; '));
    if(resumed.pending||resumed.success&&pending.scheduledMarker===marker)return resumed;
  }
  var sunday=Utilities.formatDate(new Date(),BACKUP_TIMEZONE,'u')==='7';
  var result=backupAllDataToBackup_(sunday?'full':'incremental',false,start,false,{deferRetention:true,scheduledMarker:marker});if(!result.success)throw new Error('Backup ไม่สำเร็จ: '+result.errors.join('; '));
  if(result.pending)return result;
  // Sunday and first-run bootstrap share the Full snapshot: daily delta is a valid empty delta, with no second scan.
  if(result.kind==='full'){var delta=backupAllDataToBackup_('incremental',true,start,false,{cleanupAfter:true,scheduledMarker:marker});if(!delta.success)throw new Error('Daily Incremental ไม่สำเร็จ: '+delta.errors.join('; '));if(delta.pending)return delta;properties.setProperty('SYY_BACKUP_LAST_DAY',marker);return {full:result,incremental:delta};}properties.setProperty('SYY_BACKUP_LAST_DAY',marker);return result;
}
function setupBackupSchedule_() {
  var lock=LockService.getUserLock();if(!lock.tryLock(100))throw new Error('กำลังสำรองข้อมูล กรุณาลองใหม่');
  try{
    assertPrivateBackupFolder_(getOrCreateBackupFolder_());
    // Create the replacement first; an authorization/quota failure must retain the previous schedule.
    var old=ScriptApp.getProjectTriggers().slice(),created=ScriptApp.newTrigger('dailyBackupJob_').timeBased().everyDays(1).atHour(22).nearMinute(0).inTimezone(BACKUP_TIMEZONE).create();
    old.forEach(function(t){if(['weeklyBackupJob','weeklyBackupJob_','dailyBackupJob','dailyBackupJob_'].indexOf(t.getHandlerFunction())>=0)ScriptApp.deleteTrigger(t);});
    return {success:true,timezone:BACKUP_TIMEZONE,hour:22,fullKeep:BACKUP_KEEP_COUNT,triggerId:created.getUniqueId()};
  }finally{lock.releaseLock();}
}
function setupWeeklyBackupTrigger_() {return setupBackupSchedule_();}
function removeWeeklyBackupTrigger_() {ScriptApp.getProjectTriggers().forEach(function(t){if(['weeklyBackupJob','weeklyBackupJob_','dailyBackupJob','dailyBackupJob_'].indexOf(t.getHandlerFunction())>=0)ScriptApp.deleteTrigger(t);});}
function getBackupOverview_(options) {
  var triggers=ScriptApp.getProjectTriggers().filter(function(t){return ['weeklyBackupJob','weeklyBackupJob_','dailyBackupJob','dailyBackupJob_'].indexOf(t.getHandlerFunction())>=0;});
  var job=backupPendingJob_(),overview={retentionPending:!!backupRetentionJob_(),activeJob:job?{kind:job.kind,phase:job.phase||'capture',readDocuments:job.readDocuments,startedAt:job.startedAt,lastError:job.lastError||'',retrying:!!job.retrying}:null,schedule:{enabled:triggers.length===1&&triggers[0].getHandlerFunction()==='dailyBackupJob_',duplicate:triggers.length>1,timezone:BACKUP_TIMEZONE,hour:22,fullKeep:BACKUP_KEEP_COUNT}};
  if(!(options&&options.statusOnly===true))overview.files=listBackupFiles_();
  return overview;
}
function listBackupFiles_() {
  var list=[],project=backupProjectFolder_(),full=backupChildFolder_(project,'Full'),bases=[];
  function add(folder){try{var m=backupManifest_(folder);list.push({id:backupSingleFile_(folder,'manifest.json').getId(),folderId:folder.getId(),name:folder.getName(),date:m.backupDate,kind:m.kind,written:m.written,deleted:m.deleted,sizeKB:Math.round((m.parts.reduce(function(n,p){return n+p.bytes;},0)+m.index.bytes+m.scriptProperties.bytes)/1024),url:folder.getUrl()});return m;}catch(ignore){return null;}}
  backupDateRunFolders_(full).forEach(function(folder){if(folder.getName().indexOf('full_')===0){var m=add(folder);if(m)bases.push(m.baseFullId);}});
  var increments=backupChildFolder_(project,'Incremental');bases.forEach(function(id){var groups=increments.getFoldersByName(id);while(groups.hasNext())backupDateRunFolders_(groups.next()).forEach(add);});
  // Historical v2 files are listed and remain readable; their image folders are not modified.
  var files=getOrCreateBackupFolder_().getFilesByType(MimeType.PLAIN_TEXT);while(files.hasNext()){var f=files.next();if(f.getName().indexOf('syy-shop-backup_')===0){assertPrivateBackupItem_(f);list.push({id:f.getId(),name:f.getName(),date:f.getDateCreated().toISOString(),kind:'legacy',sizeKB:Math.round(f.getSize()/1024),url:f.getUrl()});}}
  list.sort(function(a,b){return Date.parse(b.date)-Date.parse(a.date);});return list;
}


function readFolderBackup_(folderId,sourceProjectId,start) {
  var chain=[],seen=Object.create(null),id=folderId,base='',projectFolderId='';start=start===undefined?Date.now():start;
  while(id){
    backupCheckDeadline_(start);if(seen[id])throw new Error('Incremental chain วนซ้ำ');seen[id]=true;
    var folder=DriveApp.getFolderById(id),m=backupManifest_(folder,sourceProjectId);base=base||m.baseFullId;
    var dateParent=backupParentFolder_(folder),projectFolder=m.kind==='full'?backupParentFolder_(backupParentFolder_(dateParent)):backupParentFolder_(backupParentFolder_(backupParentFolder_(dateParent)));
    projectFolderId=projectFolderId||projectFolder.getId();
    if(m.baseFullId!==base||projectFolder.getId()!==projectFolderId)throw new Error('Incremental chain ข้ามรุ่น Full หรือโฟลเดอร์');
    chain.push({folder:folder,m:m});id=m.previousId;
  }
  chain.reverse();if(!chain.length||chain[0].m.kind!=='full'||chain[0].m.folderId!==base)throw new Error('Incremental ไม่มี Full ต้นทาง');
  var documents=Object.create(null),properties=null,lastTime=0,lastIndex=null;
  chain.forEach(function(version){
    backupCheckDeadline_(start);var m=version.m,folder=version.folder,time=Date.parse(m.readTime),changes=Object.create(null);
    if(time<lastTime)throw new Error('Incremental chain มีเวลาย้อนกลับ');lastTime=time;
    m.parts.forEach(function(part){
      backupCheckDeadline_(start);
      var partFolder=DriveApp.getFolderById(part.folderId);assertPrivateBackupFolder_(partFolder);backupFileInFolder_(partFolder,folder);
      var payload=backupReadJson_(part,partFolder);
      if(!backupPathValid_(payload.collection,false)||payload.collection!==part.collection||!Array.isArray(payload.upserts)||!Array.isArray(payload.deleted))throw new Error('Backup part ไม่ถูกต้อง');
      payload.upserts.forEach(function(doc){
        if(!doc||!backupPathValid_(doc.path,true)||doc.path.slice(0,doc.path.lastIndexOf('/'))!==payload.collection||!doc.fields||typeof doc.fields!=='object'||Array.isArray(doc.fields)||typeof doc.updateTime!=='string'||typeof doc.createTime!=='string'||changes[doc.path])throw new Error('Backup document ไม่ถูกต้องหรือซ้ำ');
        changes[doc.path]=true;documents[doc.path]=doc;
      });
      payload.deleted.forEach(function(path){if(m.kind==='full'||!backupPathValid_(path,true)||path.slice(0,path.lastIndexOf('/'))!==payload.collection||changes[path]||!documents[path])throw new Error('Backup deletion ไม่ถูกต้อง');changes[path]=true;delete documents[path];});
    });
    backupCheckDeadline_(start);var index=backupIndex_(folder,m),paths=Object.keys(documents);
    lastIndex=index;
    if(paths.length!==Object.keys(index.documents).length||paths.some(function(path){return backupJsonDigest_(documents[path])!==index.documents[path];}))throw new Error('Backup chain มีข้อมูลไม่ครบหรือ checksum ไม่ตรง');
    var counts=Object.create(null);paths.forEach(function(path){var col=path.slice(0,path.lastIndexOf('/'));counts[col]=(counts[col]||0)+1;});
    m.collections.forEach(function(col){if((counts[col.path]||0)!==col.count)throw new Error('Backup document count ไม่ตรง');delete counts[col.path];});if(Object.keys(counts).length)throw new Error('Backup ไม่ได้ระบุ Collection ครบ');
    backupCheckDeadline_(start);properties=backupReadJson_(m.scriptProperties,folder);if(!properties||typeof properties!=='object'||Array.isArray(properties))throw new Error('Backup Properties ไม่ถูกต้อง');
  });
  if(Object.keys(documents).some(function(path){return path.split('/')[0]==='Master_Users'&&String(parseFirestoreValue_(documents[path].fields.Totp_Enabled))==='true';})&&!properties.AUTH_MASTER_KEY)throw new Error('Backup ไม่มีคีย์สำหรับกู้คืน TOTP');
  return {manifest:chain[chain.length-1].m,documents:documents,index:lastIndex,scriptProperties:properties};
}
function restoreFolderBackup_(folderId,restoreMode,options) {
  var result={success:false,dryRun:options.confirmRestore!==true,restored:{},errors:[],imagesIncluded:false};
  var lock=null,started=Date.now();
  try{
    var backup=readFolderBackup_(folderId,options.sourceProjectId),all=Object.keys(backup.documents),paths=all;
    if(restoreMode&&restoreMode!=='all'){
      if(!backupPathValid_(restoreMode,false)||!backup.manifest.collections.some(function(c){return c.path===restoreMode;}))throw new Error('ชุดข้อมูลที่จะกู้คืนไม่ถูกต้อง');
      paths=all.filter(function(path){return path.indexOf(restoreMode+'/')===0;});
    }
    paths.forEach(function(path){var col=path.slice(0,path.lastIndexOf('/'));if(!result.restored[col])result.restored[col]={planned:0,restored:0};result.restored[col].planned++;});
    if(result.dryRun){result.success=true;return result;}
    var target=String(options.targetProjectId||'');
    if(!/^[a-z][a-z0-9-]{4,62}$/.test(target)||target===backup.manifest.projectId||target!==PROJECT_ID||options.confirmStagingScript!==true)throw new Error('ต้องกู้คืนจากสคริปต์ Staging ไปยัง DB ว่างเท่านั้น');
    if(paths.some(function(path){return path.split('/')[0]==='Master_Users';})&&!options.restoreProperties)throw new Error('กู้คืนบัญชีต้องกู้คืน Script Properties ใน Staging ด้วย');
    var restoreLock=LockService.getScriptLock();
    if(!restoreLock.tryLock(1000))throw new Error('มีงานกู้คืนกำลังทำงาน กรุณาลองใหม่');
    lock=restoreLock;
    var properties=PropertiesService.getScriptProperties(),key='SYY_BACKUP_RESTORE_V3';
    var signature=backupJsonDigest_([target,folderId,backup.manifest,restoreMode||'all',!!options.restoreProperties]);
    var saved=properties.getProperty(key),job=saved?JSON.parse(saved):null;
    if(job&&job.signature!==signature)throw new Error('มีงานกู้คืนค้างอยู่ กรุณาใช้ Backup และตัวเลือกเดิม');
    if(job&&(!Number.isSafeInteger(job.next)||job.next<0||job.next>paths.length||typeof job.seed!=='string'||typeof job.pending!=='boolean'))throw new Error('สถานะงานกู้คืนไม่ถูกต้อง กรุณาตรวจสอบ Staging');
    if(!job){
      if(backupCollectionIds_([''],backupReadTime_(),started).length)throw new Error('Staging ต้องว่างก่อนกู้คืน');
      job={signature:signature,seed:Utilities.getUuid(),next:0,pending:false};
    }
    function checkpoint(){properties.setProperty(key,JSON.stringify(job));}
    paths.sort();
    var restoresGallery = !restoreMode || restoreMode === 'all';
    var writes=paths.map(function(path){
      var fields=JSON.parse(JSON.stringify(backup.documents[path].fields)), collection=path.split('/')[0];
      if(collection==='Master_Users') fields.Session_Version={stringValue:backupJsonDigest_([job.seed,path])};
      if(collection==='Master_Products' && !restoresGallery) delete fields.Has_Image;
      return {update:{name:'projects/'+target+'/databases/(default)/documents/'+path,fields:fields},currentDocument:{exists:false}};
    });
    function count(part){part.forEach(function(w){var path=w.update.name.split('/documents/')[1],col=path.slice(0,path.lastIndexOf('/'));result.restored[col].restored++;});}
    function reconcile(part){
      var expected=Object.create(null),found=0,seen=new Set();
      part.forEach(function(w){expected[w.update.name]=w.update.fields;});
      var response=UrlFetchApp.fetch(backupEndpoint_()+':batchGet',{method:'post',headers:getAuthHeader_(),contentType:'application/json',payload:JSON.stringify({documents:Object.keys(expected)}),muteHttpExceptions:true});
      if(response.getResponseCode()!==200)throw new Error('ตรวจสอบชุดกู้คืนค้างไม่สำเร็จ กรุณาลองใหม่');
      JSON.parse(response.getContentText()).forEach(function(row){
        var name=row.found&&row.found.name||row.missing;
        if(!expected[name]||seen.has(name))throw new Error('ผลตรวจสอบชุดกู้คืนไม่ครบ');
        seen.add(name);
        if(row.found){if(backupJsonDigest_(row.found.fields||{})!==backupJsonDigest_(expected[name]))throw new Error('ข้อมูล Staging ต่างจาก Backup กรุณาตรวจสอบก่อนทำต่อ');found++;}
      });
      if(seen.size!==part.length||found&&found!==part.length)throw new Error('ผลตรวจสอบชุดกู้คืนไม่ครบ กรุณาตรวจสอบ Staging');
      return found===part.length;
    }
    count(writes.slice(0,job.next));
    for(var i=job.next;i<writes.length;){
      backupCheckDeadline_(started);
      var part=[],bytes=13;
      while(i<writes.length&&part.length<450){var size=Utilities.newBlob(JSON.stringify(writes[i])).getBytes().length;if(size+13>8*1024*1024)throw new Error('Backup document ใหญ่เกินขนาดกู้คืน');if(part.length&&bytes+size+1>8*1024*1024)break;bytes+=size+1;part.push(writes[i++]);}
      if(!job.pending||!reconcile(part)){
        job.pending=true;checkpoint();
        var response=UrlFetchApp.fetch(backupEndpoint_()+':commit',{method:'post',headers:getAuthHeader_(),contentType:'application/json',payload:JSON.stringify({writes:part}),muteHttpExceptions:true});
        if(response.getResponseCode()!==200)throw new Error('กู้คืนยังไม่ครบ กรุณาเรียกด้วย Backup และตัวเลือกเดิมเพื่อทำต่อ');
        if(!reconcile(part))throw new Error('ยังยืนยันข้อมูลชุดที่กู้คืนไม่ได้ กรุณาเรียกด้วย Backup และตัวเลือกเดิมเพื่อทำต่อ');
      }
      count(part);job.next=i;job.pending=false;checkpoint();
    }
    if(options.restoreProperties){var props=JSON.parse(JSON.stringify(backup.scriptProperties));Object.keys(props).forEach(function(key){if(/^SYY_BACKUP_/.test(key))delete props[key];});PropertiesService.getScriptProperties().setProperties(props,false);}
    Object.keys(result.restored).forEach(function(col){clearCollectionCache_(col.split('/')[0]);});properties.deleteProperty(key);result.success=true;
  }catch(e){result.errors.push(e.message);}finally{if(lock)lock.releaseLock();}return result;
}
function restoreFromBackup_(fileId, restoreMode, options) {
  options=options||{};
  var result={success:false,dryRun:options.confirmRestore!==true,restored:{},errors:[]};
  try{
    var file=DriveApp.getFileById(fileId);assertPrivateBackupItem_(file);
    var bundle=JSON.parse(file.getBlob().getDataAsString());
    if(bundle.schemaVersion===3){var parents=file.getParents();if(!parents.hasNext())throw new Error('Backup manifest ไม่มีโฟลเดอร์');var run=parents.next();if(parents.hasNext()||file.getName()!=='manifest.json'||bundle.folderId!==run.getId())throw new Error('Backup manifest อยู่ผิดโฟลเดอร์');return restoreFolderBackup_(run.getId(),restoreMode,options);}
    var assets=validateBackupBundle_(bundle,options.sourceProjectId);
    var names=restoreMode && restoreMode!=="all" ? [restoreMode] : BACKUP_COLLECTIONS.slice();
    if(names.some(function(n){return BACKUP_COLLECTIONS.indexOf(n)<0;}))throw new Error("ชุดข้อมูลที่จะกู้คืนไม่ถูกต้อง");
    names.forEach(function(n){result.restored[n]={planned:bundle.collections[n].length,restored:0};});
    if(result.dryRun){result.success=true;return result;}
    // Recovery rehearsal writes only to an explicitly selected empty staging database.
    var target=String(options.targetProjectId||"");
    if(!/^[a-z][a-z0-9-]{4,62}$/.test(target)||target===bundle.projectId || target!==PROJECT_ID || options.confirmStagingScript!==true)throw new Error("ต้องระบุโปรเจกต์ Staging ที่ว่างสำหรับกู้คืน; Production ต้องใช้แผนที่อนุมัติแยกต่างหาก");
    var endpoint="https://firestore.googleapis.com/v1/projects/"+target+"/databases/(default)/documents";
    names.forEach(function(n){var res=UrlFetchApp.fetch(endpoint+"/"+n+"?pageSize=1",{method:"get",headers:getAuthHeader_(),muteHttpExceptions:true});
      if(res.getResponseCode()!==200 || (JSON.parse(res.getContentText()).documents||[]).length)throw new Error("Staging ต้องว่างและเข้าถึงได้ก่อนกู้คืน");});
    if(names.indexOf("Master_Users")>=0 && !options.restoreProperties)throw new Error("กู้คืนบัญชีต้องกู้คืน Script Properties ในสคริปต์ Staging ด้วย");
    if(options.restoreProperties && options.confirmStagingScript!==true)throw new Error("ต้องยืนยันว่าเรียกจากสคริปต์ Staging ก่อนกู้คืน Properties");
    var remap={},copies=[];
    if(names.indexOf("Product_Images")>=0){
      var imageFolder=DriveApp.createFolder("SYY Shop - Recovery Images "+Utilities.getUuid());
      assertPrivateBackupFolder_(imageFolder);
      Object.keys(assets).forEach(function(id){var source=DriveApp.getFileById(assets[id].backupId),copy=imageFolder.createFile(source.getBlob()).setName(source.getName());copies.push(copy.getId());
        if(backupDigest_(copy.getBlob().getBytes())!==assets[id].digest)throw new Error("รูปที่กู้คืน checksum ไม่ตรง");
        copy.setSharing(DriveApp.Access.ANYONE_WITH_LINK,DriveApp.Permission.VIEW);remap[id]=copy.getId();});
    }
    var writes=[];
    names.forEach(function(n){bundle.collections[n].forEach(function(doc){
      var fields=JSON.parse(JSON.stringify(doc.fields));
      if(n==='Master_Products' && names.indexOf(PRODUCT_IMAGES_COLLECTION)<0) delete fields.Has_Image;
      if(n==="Product_Images"){
        var data=imageDataFromFields_(fields),ids=data.ids.map(function(id){return remap[id];}),urls=ids.map(function(id){return "https://lh3.googleusercontent.com/d/"+id;});
        var imageFields=mapToFirestoreFields_({Image_Url:urls[data.primaryIndex]||"",Drive_File_Id:ids[data.primaryIndex]||"",Image_Urls:urls,Drive_File_Ids:ids,Primary_Index:data.primaryIndex,Images_JSON:JSON.stringify(urls.map(function(url,i){return {url:url,fileId:ids[i]};}))});
        Object.keys(imageFields).forEach(function(key){fields[key]=imageFields[key];});
      }
      if(n==="Master_Users")fields.Session_Version={stringValue:Utilities.getUuid()};
      writes.push({update:{name:"projects/"+target+"/databases/(default)/documents/"+n+"/"+doc.id,fields:fields},currentDocument:{exists:false}});
    });});
    // Keep below Firestore's request limit even when documents contain large UTF-8 fields.
    for(var i=0;i<writes.length;){
      var part=[],bytes=13,maxBytes=8*1024*1024;
      while(i<writes.length && part.length<450){
        var writeBytes=Utilities.newBlob(JSON.stringify(writes[i])).getBytes().length;
        if(writeBytes+13>maxBytes)throw new Error("เอกสารใน Backup ใหญ่เกินขนาดคำขอกู้คืน");
        if(part.length && bytes+1+writeBytes>maxBytes)break;
        bytes+=writeBytes+(part.length?1:0);part.push(writes[i++]);
      }
      var res=UrlFetchApp.fetch(endpoint+":commit",{method:"post",headers:getAuthHeader_(),payload:JSON.stringify({writes:part}),muteHttpExceptions:true});
      if(res.getResponseCode()!==200)throw new Error("กู้คืนไม่ครบ: หยุดก่อนชุดถัดไป กรุณาตรวจ Staging");
      part.forEach(function(w){var n=w.update.name.split('/documents/')[1].split('/')[0];result.restored[n].restored++;});}
    if(options.restoreProperties){
      var props=JSON.parse(JSON.stringify(bundle.scriptProperties));
      props[PRODUCT_IMAGE_FOLDER_PROP_KEY]=imageFolder ? imageFolder.getId() : PropertiesService.getScriptProperties().getProperty(PRODUCT_IMAGE_FOLDER_PROP_KEY)||"";
      PropertiesService.getScriptProperties().setProperties(props,false);
    }
    if(imageFolder)PropertiesService.getScriptProperties().setProperty(PRODUCT_IMAGE_FOLDER_PROP_KEY,imageFolder.getId());
    names.forEach(clearCollectionCache_);result.imageFileMap=remap;result.success=true;
  }catch(e){result.errors.push(e.message);}
  return result;
}
