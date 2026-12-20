const {test}=require('node:test'),assert=require('node:assert/strict');
const {setup,plain}=require('./support/services.cjs');
function fixture(){const s=setup();s.seed();s.c.validatedGatewaySession_={session:{role:'admin',username:'admin'},token:'test'};const sale=s.c.issueStock_({requestId:'original-sale-0001',reason:'ขายหน้าร้าน',items:[{productCode:'P1',qty:5}]},'admin');assert.equal(sale.success,true,sale.message);return {...s,sale};}
function draft(s,patch={}){return {requestId:'correction-request-0001',docNo:s.sale.docNo,revision:0,action:'replace',correctionReason:'แก้ไขจำนวนที่บันทึกผิด',reason:'ขายหน้าร้าน',refNo:patch.action==='amend'?'REF':'',note:patch.action==='amend'?'corrected':'',items:[{productCode:'P1',qty:3,unitPrice:200}],...patch};}
function preview(s,d){const p=s.c.getStockIssueCorrectionPreview_(d,'admin');return {...d,previewToken:p.previewToken};}
test('backdated replacement and cancellation keep the business day, balance current stock and respect closed periods',()=>{
 const s=setup();s.seed();
 s.c.validatedGatewaySession_={session:{role:'admin',username:'admin'}};
 const day=s.c.addCalendarDays_(s.c.businessDate_(),-10),prefix='SI-'+day.replaceAll('-','')+'-';
 s.sale=s.c.issueStock_({requestId:'late-issue-0001',businessDate:day,backdateReason:'ระบบขัดข้อง',reason:'ขายหน้าร้าน',items:[{productCode:'P1',qty:5}]},'admin');
 assert.equal(s.sale.billNo,prefix+'0001');
 const change=preview(s,draft(s));
 s.props.STOCK_CLOSED_THROUGH=day;
 assert.equal(s.c.correctStockIssue_(change,'admin').success,false);
 assert.equal(s.commits.length,1);
 delete s.props.STOCK_CLOSED_THROUGH;
 const replaced=s.c.correctStockIssue_(change,'admin');
 assert.equal(replaced.replacementBillNo,prefix+'0002',replaced.message);
 assert.equal(s.value('Master_Products/P1','Current_Stock'),7);
 const cancel=preview(s,draft(s,{requestId:'cancel-late-0002',action:'cancel',docNo:replaced.replacementDocNo,items:[]}));
 const result=s.c.correctStockIssue_(cancel,'admin');
 assert.equal(result.success,true,result.message);
 assert.equal(s.value('Master_Products/P1','Current_Stock'),10);
 const rows=[...s.docs].filter(([key])=>key.startsWith('Stock_Movements/')).map(([,doc])=>s.c.stockMovementDto_(doc));
 assert.equal(rows.length,4);
 assert.ok(rows.every(row=>row.businessDate===day&&row.backdateReason==='ระบบขัดข้อง'));
 assert.equal(rows.reduce((sum,row)=>sum+row.qty,0),0);
});
test('5 to 3 correction uses current stock, atomically preserves original values and creates replacement + negative OUT',()=>{
 const s=fixture();s.put('Master_Products/P1',{Product_Name:'Part',Current_Stock:12,Cost_Price:999,Selling_Price:999,Min_Stock:2});const d=preview(s,draft(s)),before=plain(s.docs.get('Stock_Movements/'+s.sale.docNo+'-1').fields);
 const r=s.c.correctStockIssue_(d,'admin');assert.equal(r.success,true,r.message);assert.equal(s.value('Master_Products/P1','Current_Stock'),14);assert.equal(s.value('Stock_Movements/'+s.sale.docNo+'-1','Qty'),5);assert.equal(s.value('Stock_Movements/'+s.sale.docNo+'-1','Committed_At'),s.c.parseFirestoreValue_(before.Committed_At));
 assert.equal(s.value('Stock_Movements/'+r.replacementDocNo+'-1','Cost_Price'),100);assert.equal(s.value('Stock_Movements/SC_correction-request-0001-1','Type'),'OUT');assert.equal(s.value('Stock_Movements/SC_correction-request-0001-1','Qty'),-5);assert.equal(s.commits.length,2);
 assert.equal(s.c.correctStockIssue_(d,'admin').replayed,true);assert.equal(s.value('Master_Products/P1','Current_Stock'),14);assert.equal(s.commits.length,2);
});
test('editing notes with the reference field removed leaves each recorded reference intact',()=>{
 const s=fixture(),prefix='Stock_Movements/'+s.sale.docNo;
 const first=s.docs.get(prefix+'-1');
 first.fields.Ref_No={stringValue:'LEGACY-A'};
 s.put(prefix+'-2',{Doc_No:s.sale.docNo,Bill_No:s.sale.billNo,Type:'OUT',Reason:'ขายหน้าร้าน',Qty:1,Product_Code:'P1',Unit_Price:200,Cost_Price:100,Ref_No:'LEGACY-B'});
 const input=draft(s,{action:'amend'});
 delete input.refNo;
 const result=s.c.correctStockIssue_(preview(s,input),'admin');
 assert.equal(result.success,true,result.message);
 assert.equal(s.value(prefix+'-1','Ref_No'),'LEGACY-A');
 assert.equal(s.value(prefix+'-2','Ref_No'),'LEGACY-B');
 assert.equal(s.value(prefix+'-1','Note'),'corrected');
});
test('cancel returns stock once and cannot cancel the original again under a new request',()=>{
 const s=fixture(),d=preview(s,draft(s,{action:'cancel',items:[]})),r=s.c.correctStockIssue_(d,'admin');assert.equal(r.success,true,r.message);assert.equal(s.value('Master_Products/P1','Current_Stock'),10);
 assert.equal(s.c.correctStockIssue_(d,'admin').replayed,true);assert.throws(()=>preview(s,draft(s,{action:'cancel',requestId:'new-cancel-0002',revision:1,items:[]})));assert.equal(s.commits.length,2);
});
test('metadata amendment is audited, keeps stock/timestamps/quantities and increments revision',()=>{
 const s=fixture(),d=preview(s,draft(s,{action:'amend',items:[]})),before=s.value('Stock_Movements/'+s.sale.docNo+'-1','Timestamp');const r=s.c.correctStockIssue_(d,'admin');assert.equal(r.success,true,r.message);assert.equal(s.value('Master_Products/P1','Current_Stock'),5);assert.equal(s.value('Stock_Movements/'+s.sale.docNo+'-1','Note'),'corrected');assert.equal(s.value('Stock_Movements/'+s.sale.docNo+'-1','Timestamp'),before);assert.equal(s.value('Stock_Movements/'+s.sale.docNo+'-1','Issue_Revision'),1);assert(s.value('Doc_No_Reservations/SC_correction-request-0001','Before_JSON'));
});
test('preview reads only, rejects new insufficient stock and stale/changed preview before writing',()=>{
 for(const mode of ['stock','payload','revision']){const s=fixture(),d=preview(s,draft(s));if(mode==='stock')s.put('Master_Products/P1',{Product_Name:'Part',Current_Stock:0,Cost_Price:100,Selling_Price:200});if(mode==='payload')d.items[0].qty=2;if(mode==='revision')d.revision=1;assert.equal(s.c.correctStockIssue_(d,'admin').success,false);assert.equal(s.commits.length,1);}
 const s=fixture();assert.throws(()=>preview(s,draft(s,{items:[{productCode:'P1',qty:20,unitPrice:200}]})));assert.equal(s.commits.length,1);
});
test('CAS contention rolls back correction, stock, reservation, counter and original status together',()=>{
 const s=fixture(),d=preview(s,draft(s));s.c.beforeCommit=()=>s.put('Master_Products/P1',{Product_Name:'Part',Current_Stock:2,Cost_Price:100,Selling_Price:200});const r=s.c.correctStockIssue_(d,'admin');assert.equal(r.success,false);assert.equal(s.commits.length,1);assert.equal(s.value('Stock_Movements/'+s.sale.docNo+'-1','Issue_Status'),'');assert.equal(s.value('Master_Products/P1','Current_Stock'),2);
});
test('lost correction response reconciles from receipt without a second inventory mutation',()=>{
 const s=fixture(),d=preview(s,draft(s));s.c.loseCommitResponse=true;const first=s.c.correctStockIssue_(d,'admin');assert.equal(first.uncertain,true);const again=s.c.correctStockIssue_(d,'admin');assert.equal(again.success,true);assert.equal(again.replayed,true);assert.equal(s.commits.length,2);assert.equal(s.value('Master_Products/P1','Current_Stock'),7);
});
test('same correction key cannot be reused for different payload or actor, and staff cannot preview/write',()=>{
 const s=fixture(),d=preview(s,draft(s));assert.equal(s.c.correctStockIssue_(d,'admin').success,true);assert.equal(s.c.correctStockIssue_({...d,note:'other'},'admin').success,false);s.c.validatedGatewaySession_={session:{username:'staff',role:'staff'}};assert.throws(()=>s.c.getStockIssueCorrectionPreview_(draft(s),'staff'));assert.equal(s.c.correctStockIssue_(d,'staff').success,false);
});
test('quantity edits and removing existing lines preserve zero and original costs with exact fractional stock deltas',()=>{
 const s=fixture();
 s.put('Master_Products/P2',{Product_Name:'Free',Current_Stock:0.1,Cost_Price:999,Selling_Price:999});
 s.put('Stock_Movements/'+s.sale.docNo+'-2',{Doc_No:s.sale.docNo,Product_Code:'P2',Product_Name:'Recorded free item',Qty:0.3,Unit_Price:0,Cost_Price:50,Type:'OUT',Reason:'ขายหน้าร้าน'});
 const d=draft(s,{items:[{productCode:'P2',qty:0.1,unitPrice:0}]}),p=s.c.getStockIssueCorrectionPreview_(d,'admin');
 assert.equal(p.oldAmount,1000);assert.equal(p.newAmount,0);assert.equal(p.changes.find(x=>x.productCode==='P2').after,0.3);
 const r=s.c.correctStockIssue_({...d,previewToken:p.previewToken},'admin');assert.equal(r.success,true,r.message);
 assert.equal(s.value('Master_Products/P1','Current_Stock'),10);assert.equal(s.value('Master_Products/P2','Current_Stock'),0.3);
 const replacement='Stock_Movements/'+r.replacementDocNo+'-1';
 assert.equal(s.value(replacement,'Unit_Price'),0);assert.equal(s.value(replacement,'Cost_Price'),50);
 assert.equal(s.value(replacement,'Product_Name'),'Recorded free item');assert.equal(s.value('Master_Products/P2','Selling_Price'),999);
});
test('legacy missing prices cannot be silently replaced by current prices',()=>{
 const s=fixture();delete s.docs.get('Stock_Movements/'+s.sale.docNo+'-1').fields.Unit_Price;assert.throws(()=>preview(s,draft(s)));assert.equal(s.commits.length,1);
});
test('retrying the original sale after replacement/cancel never posts stock again',()=>{
 for(const action of ['replace','cancel']){const s=fixture(),r=s.c.correctStockIssue_(preview(s,draft(s,{action})),'admin');assert.equal(r.success,true);const stock=s.value('Master_Products/P1','Current_Stock');const replay=s.c.issueStock_({requestId:'original-sale-0001',reason:'ขายหน้าร้าน',items:[{productCode:'P1',qty:5}]},'admin');assert.equal(replay.success,true,replay.message);assert.equal(replay.issueStatus,action==='replace'?'replaced':'cancelled');assert.equal(s.value('Master_Products/P1','Current_Stock'),stock);assert.equal(s.commits.length,2);}
});
test('amendments chain audit snapshots and detail exposes audit without replay secrets',()=>{
 const s=fixture();assert.equal(s.c.correctStockIssue_(preview(s,draft(s,{action:'amend'})),'admin').success,true);
 const second=draft(s,{action:'amend',revision:1,requestId:'correction-request-0002',note:'second note'});assert.equal(s.c.correctStockIssue_(preview(s,second),'admin').success,true);
 const audit=JSON.parse(s.value('Doc_No_Reservations/SC_correction-request-0002','Before_JSON'));assert.equal(audit[0].correctionId,'SC_correction-request-0001');assert.equal(audit[0].note,'corrected');
 const detail=s.c.getStockMovementDetail_(s.sale.docNo);assert.equal(detail.correction.previousNote,'corrected');assert(!JSON.stringify(detail).includes('Request_Fingerprint'));assert.equal(s.value('Master_Products/P1','Current_Stock'),5);
});
test('cancelling one of several quote issues preserves the active marker, or picks the latest remaining bill',()=>{
 for(const marker of ['SI-kept','missing']){const s=fixture();s.docs.get('Stock_Movements/'+s.sale.docNo+'-1').fields.Quote_Id={stringValue:'Q1'};s.put('Quotations/Q1',{Stock_Issued:'true',Stock_Issue_Doc:marker});
  for(const [id,time] of [['SI-kept','2026-10-01'],['SI-newer','2026-10-20']])s.put('Stock_Movements/'+id+'-1',{Doc_No:id,Bill_No:id+'-bill',Quote_Id:'Q1',Type:'OUT',Reason:'ขายหน้าร้าน',Qty:1,Timestamp:time});
  assert.equal(s.c.correctStockIssue_(preview(s,draft(s,{action:'cancel'})),'admin').success,true);assert.equal(s.value('Quotations/Q1','Stock_Issued'),'true');assert.equal(s.value('Quotations/Q1','Stock_Issue_Doc'),marker==='SI-kept'?marker:'SI-newer');
 }
});
test('quote mutation between validation and commit rejects the entire correction without a misleading uncertain state',()=>{
 const s=fixture();s.docs.get('Stock_Movements/'+s.sale.docNo+'-1').fields.Quote_Id={stringValue:'Q1'};s.put('Quotations/Q1',{Stock_Issued:'true'});const d=preview(s,draft(s));s.c.beforeCommit=()=>s.put('Quotations/Q1',{Stock_Issued:'true',Note:'another operator'});
 const result=s.c.correctStockIssue_(d,'admin');assert.equal(result.success,false);assert.equal(result.uncertain,false);assert.equal(s.commits.length,1);assert.equal(s.value('Master_Products/P1','Current_Stock'),5);assert(!s.docs.has('Doc_No_Reservations/SC_correction-request-0001'));
});
test('malformed quantities/prices, mixed reasons and oversized UTF-8 audit fail before committing',()=>{
 for(const item of [{qty:0,unitPrice:5},{qty:-1,unitPrice:5},{qty:NaN,unitPrice:5},{qty:1,unitPrice:Infinity},{qty:1,unitPrice:-1},{qty:Number.MAX_SAFE_INTEGER,unitPrice:2}]){const s=fixture();assert.throws(()=>preview(s,draft(s,{items:[{productCode:'P1',...item}]})));assert.equal(s.commits.length,1);}
 const s=fixture();s.docs.get('Stock_Movements/'+s.sale.docNo+'-1').fields.Product_Name={stringValue:'ท'.repeat(310000)};const result=s.c.correctStockIssue_(preview(s,draft(s,{action:'amend'})),'admin');assert.equal(result.success,false);assert.equal(result.uncertain,false);assert.equal(s.commits.length,1);
});
test('concurrent admins previewing the same revision cannot both commit',()=>{
 const s=fixture(),a=preview(s,draft(s)),b=preview(s,draft(s,{requestId:'correction-request-0002'}));assert.equal(s.c.correctStockIssue_(a,'admin').success,true);const second=s.c.correctStockIssue_(b,'admin');assert.equal(second.success,false);assert.equal(s.value('Master_Products/P1','Current_Stock'),7);assert.equal(s.commits.length,2);
});
test('audit drilldown is bounded, signed, revision-bound and never exposes receipt fingerprints',()=>{
 const s=fixture();for(let i=0;i<7;i++){const d=preview(s,draft(s,{action:'amend',revision:i,requestId:'correction-page-'+String(i).padStart(4,'0'),note:'revision '+i}));assert.equal(s.c.correctStockIssue_(d,'admin').success,true);}
 const count=s.calls.length,first=s.c.getStockIssueCorrectionHistory_(s.sale.docNo,{});assert.equal(first.entries.length,5);assert(first.nextCursor);assert(s.calls.length-count<=6);assert(!JSON.stringify(first).includes('Request_Fingerprint'));assert.equal(first.entries[0].previousNote,'revision 5');
 const second=s.c.getStockIssueCorrectionHistory_(s.sale.docNo,{cursor:first.nextCursor});assert.equal(second.entries.length,2);assert.equal(second.nextCursor,'');assert.throws(()=>s.c.getStockIssueCorrectionHistory_(s.sale.docNo,{cursor:first.nextCursor+'x'}));assert.throws(()=>s.c.getStockIssueCorrectionHistory_('another-doc',{cursor:first.nextCursor}));
 assert.equal(s.c.correctStockIssue_(preview(s,draft(s,{action:'amend',revision:7,requestId:'correction-page-0007'})),'admin').success,true);assert.throws(()=>s.c.getStockIssueCorrectionHistory_(s.sale.docNo,{cursor:first.nextCursor}));
});
test('corrupt legacy numeric strings and mixed-line reasons never turn into a financial correction',()=>{
 for(const [field,value] of [['Qty','5x'],['Unit_Price',' '],['Unit_Price','1oops'],['Cost_Price',-1]]){const s=fixture();s.docs.get('Stock_Movements/'+s.sale.docNo+'-1').fields[field]={stringValue:String(value)};assert.throws(()=>preview(s,draft(s)));assert.equal(s.commits.length,1);}
 const s=fixture();s.put('Stock_Movements/'+s.sale.docNo+'-2',{Doc_No:s.sale.docNo,Type:'OUT',Qty:1,Product_Code:'P1',Unit_Price:200,Cost_Price:100,Reason:'สินค้าชำรุด'});assert.throws(()=>preview(s,draft(s)));assert.equal(s.commits.length,1);
});
test('correction at Bangkok midnight keeps the original day and starts the replacement day counter atomically',()=>{
 const s=setup();let now=Date.parse('2026-10-18T16:59:59Z');s.c.Date=class extends Date{constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}};s.c.readTime=new Date(now).toISOString();s.seed();s.c.validatedGatewaySession_={session:{role:'admin',username:'admin'}};
 s.sale=s.c.issueStock_({requestId:'original-sale-0001',reason:'ขายหน้าร้าน',items:[{productCode:'P1',qty:5}]},'admin');assert.equal(s.sale.billNo,'SI-20261018-0001');const d=preview(s,draft(s));now=Date.parse('2026-10-18T17:00:00Z');s.c.readTime=new Date(now).toISOString();
 const r=s.c.correctStockIssue_(d,'admin');assert.equal(r.success,true,r.message);assert.equal(r.replacementBillNo,'SI-20261019-0001');assert.equal(s.value('Stock_Movements/'+s.sale.docNo+'-1','Timestamp'),'2026-10-18T16:59:59.000Z');assert.equal(s.value('Stock_Movements/'+r.replacementDocNo+'-1','Timestamp'),'2026-10-18T17:00:00.000Z');
 const next=s.c.issueStock_({requestId:'midnight-new-sale-0002',reason:'ขายหน้าร้าน',items:[{productCode:'P1',qty:1}]},'admin');assert.equal(next.billNo,'SI-20261019-0002');assert.equal(s.value('Master_Products/P1','Current_Stock'),6);
});
test('price, SKU, bill metadata, empty and unchanged replacement are rejected before any write',()=>{
 const s=fixture(),d=preview(s,draft(s));
 for(const patch of [
  {items:[{productCode:'P1',qty:3,unitPrice:125}]},{items:[{productCode:'P2',qty:3,unitPrice:200}]},
  {reason:'เบิกใช้ภายใน'},{refNo:'REF'},{note:'new note'},{items:[]},{items:[{productCode:'P1',qty:5,unitPrice:200}]}
 ]){
  assert.throws(()=>s.c.getStockIssueCorrectionPreview_({...d,...patch},'admin'));
  const result=s.c.correctStockIssue_({...d,...patch},'admin');
  assert.equal(result.success,false);assert.equal(result.uncertain,false);
 }
 assert.equal(s.commits.length,1);assert.equal(s.value('Master_Products/P1','Current_Stock'),5);
});
test('committed legacy correction receipts still replay without applying their prices again',()=>{
 const s=fixture(),legacy=draft(s,{items:[{productCode:'P1',qty:5,unitPrice:125}]});
 const receipt=s.c.stockCorrectionReceipt_(s.c.stockCorrectionDraft_(legacy,'admin'),'admin');
 s.put('Doc_No_Reservations/'+receipt.id,{Request_Fingerprint:receipt.fingerprint,Request_Result_JSON:JSON.stringify({success:true,docNo:s.sale.docNo,productStocks:[]})});
 const result=s.c.correctStockIssue_(legacy,'admin');
 assert.equal(result.replayed,true);assert.equal(s.commits.length,1);
});
test('Full backup and empty-target restore retain correction audit, counters and replay protection without changing the source data',()=>{
 const s=fixture(),d=preview(s,draft(s)),corrected=s.c.correctStockIssue_(d,'admin');assert(corrected.success);s.c.readTime=new Date().toISOString();const before=plain([...s.docs]),backup=s.c.backupAllDataToBackup_('full');assert.equal(backup.success,true,JSON.stringify(backup.errors));assert.deepEqual(plain([...s.docs]),before);
 s.c.PROJECT_ID='staging-shop';const restored=s.c.restoreFromBackup_(backup.fileId,'all',{sourceProjectId:'syy-shop',targetProjectId:'staging-shop',confirmRestore:true,confirmStagingScript:true,restoreProperties:true});assert.equal(restored.success,true,JSON.stringify(restored.errors));assert.equal(s.value('staging-shop::Master_Products/P1','Current_Stock'),7);assert(s.value('staging-shop::Doc_No_Reservations/SC_correction-request-0001','Before_JSON'));
 const count=s.commits.length;s.c.validatedGatewaySession_={session:{role:'admin',username:'admin'}};const replay=s.c.issueStock_({requestId:'original-sale-0001',reason:'ขายหน้าร้าน',items:[{productCode:'P1',qty:5}]},'admin');assert.equal(replay.replayed,true);assert.equal(replay.issueStatus,'replaced');assert.equal(s.c.correctStockIssue_(d,'admin').success,false,'source-project preview/receipt cannot be replayed across projects');assert.equal(s.commits.length,count);
 const fresh={...draft(s),docNo:corrected.replacementDocNo,action:'cancel',requestId:'restored-cancel-0002'};const cancelled=s.c.correctStockIssue_(preview(s,fresh),'admin');assert.equal(cancelled.success,true,cancelled.message);assert.equal(s.value('staging-shop::Master_Products/P1','Current_Stock'),10);
 const next=s.c.issueStock_({requestId:'restored-new-sale-0003',reason:'ขายหน้าร้าน',items:[{productCode:'P1',qty:1}]},'admin');assert.equal(next.success,true,next.message);assert.match(next.billNo,/-0003$/);assert.equal(s.value('staging-shop::Master_Products/P1','Current_Stock'),9);assert.deepEqual(plain([...s.docs].filter(([key])=>!key.startsWith('staging-shop::'))),before);
});
