// Local HTML + mocked Apps Script gateway. Never connects to production services.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {evaluateTemplate} = require('./support/templates.cjs');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'test-results');
fs.mkdirSync(output, {recursive:true});
const manualUat = process.argv.includes('--serve-uat')
  ? require('./support/manual-uat.cjs').createManualUat(output) : null;
function render(file, role, channel = '', extra = {}) {
  // Evaluate top-level scriptlets instead of silently replacing missing variables.
  // include_() still returns raw fragments, as it does in the application.
  let html = evaluateTemplate(file, {userRole:role,username:'fixture',userName:'fixture',authToken:'test-token',
    webAppUrl:'http://127.0.0.1:'+server.address().port+'/',frameChannel:channel,resetMode:'',resetToken:'',...extra});
  // Keep remote-script tags if a future regression adds them. External network
  // is blocked by the browser fixture, so dependency failures stay observable.
  return html;
}
const fixture = `<script>
window.apiCalls=[];window.apiRequests=[];window.alerts=[];window.apiFailure='';window.apiHold='';window.apiPending=[];window.fixtureMovements=[];window.fixtureMovementDetails={};
window.Swal={fire:function(o){alerts.push(o);return Promise.resolve({isConfirmed:true});}};
window.fixtureProduct={id:'P1',productCode:'P1',productName:'Test Part',partNumber:'PN1',barcode:'123',sellingPrice:200,costPrice:100,currentStock:10,minStock:2,zoneId:'Z1',zoneName:'A (Rack R1)',status:'Active',imageUrls:[]};
window.fixtureCustomer={id:'C1',Customer_Name:'Buyer',Customer_Type:'ลูกค้าทั่วไป',Address:'Saved address',Branch:'สาขา 2',Tax_ID:'1234567890123'};
window.fixtureInvoice={id:'TX1',invoiceNo:'SYY 0001/10/69',invoiceDate:'2026-10-11',buyerName:'Buyer',buyerAddress:'Saved address',buyerTaxId:'1234567890123',buyerBranch:'สาขา 2',items:[{name:'Test Part',qty:1,unit:'ชิ้น',unitPrice:100}],subtotal:100,vatAmount:7,grandTotal:107};
window.respond=function(fn,args){
 if(fn==='getPageTickets')return Object.fromEntries([...document.querySelectorAll('iframe[data-src]')].map(frame=>[frame.id.slice(7),'fixture-next-'+frame.id]));
 if(fn==='getThaiAddressData')return [['กรุงเทพมหานคร',[['เขตพระนคร',[['พระบรมมหาราชวัง',10200]]]]]];
 if(fn==='getDashboardBootstrap')return {products:[fixtureProduct],movements:[],pendingOrders:[],poVendorMap:{},serverTime:'2026-10-11T05:00:00Z'};
 if(fn==='getDashboardDelta')return {success:true,productStocks:[],movements:[],serverTime:'2026-10-11T05:01:00Z'};
 if(['getBrands','getCategories','getVendorsFull','getCustomersFull','getCarsFull','getAllUsers','getActivityLog'].includes(fn))return [];
 if(fn==='getStockMovements')return fixtureMovements;
 if(fn==='getStockMovementPage'){var offset=Number(args[0].cursor||0),size=args[0].pageSize||50,end=Math.min(offset+size,Math.min(fixtureMovements.length,1000));var candidate=fixtureMovements.slice(offset,end),docs=Array.from(new Set(candidate.map(m=>m.docNo).filter(Boolean)));var rows=args[0].billMode?candidate.concat(docs.flatMap(no=>fixtureMovementDetails[no]?.movements||fixtureMovements.filter(m=>m.docNo===no))):candidate;rows=Array.from(new Map(rows.map(m=>[m.id,m])).values());return {movements:rows,billCompleteness:docs.map(no=>({docNo:no,complete:true})),pageInfo:{loaded:end,hasMore:end<Math.min(fixtureMovements.length,1000),nextCursor:end<Math.min(fixtureMovements.length,1000)?String(end):''}};}
 if(fn==='getStockMovementDetail')return fixtureMovementDetails[args[0]]||{docNo:args[0],complete:true,movements:fixtureMovements.filter(m=>m.docNo===args[0])};
 if(fn==='getPurchaseOrderPageData')return {lowStockItems:[],purchaseOrders:[]};
 if(fn==='saveMasterData')return {success:true,id:'NEW',data:args[3]};
 if(fn==='getQuotationPageData')return {products:[fixtureProduct],customers:[fixtureCustomer],quotations:[],availableYears:[2569],seller:{name:'Seller'},statuses:['ร่าง'],marginMin:15};
 if(fn==='getQuotationListData')return {quotations:window.savedQuote?[window.savedQuote]:[],availableYears:[2569,2568]};
 if(fn==='getTaxInvoicePageData')return {products:[fixtureProduct],customers:[fixtureCustomer],invoices:[fixtureInvoice],availableYears:[2569,2568],seller:{name:'Seller',branch:'สำนักงานใหญ่',address:'Address',taxId:'1234567890123'}};
 if(fn==='getTaxInvoiceListData')return {invoices:window.savedInvoice?[window.savedInvoice]:[fixtureInvoice],availableYears:[2569,2568]};
 if(fn==='saveTaxInvoice'){var d=args[0];window.savedInvoice=Object.assign({},fixtureInvoice,d,{id:d.docId||'TX2',invoiceNo:fixtureInvoice.invoiceNo,buyerBranch:d.buyerBranch||'ไม่ระบุ'});return {success:true,id:savedInvoice.id,invoice:savedInvoice,message:'saved'};}
 if(fn==='saveCustomer')return {success:true,id:'C2',data:{Customer_Name:args[0].customerName,Customer_Type:'ลูกค้าทั่วไป',Branch:args[0].branch,Address:args[0].address||''}};
 if(fn==='getProductImageBatch')return Object.fromEntries(args[0].map(id=>[id,{imageUrl:'',imageUrls:[],primaryImageIndex:0,imageUpdateTime:''}]));
 if(fn==='getProductImageCatalog')return {images:{}};
 if(fn==='getZonesFull')return [{id:'Z1',Area:'A',Build:'โกดัง',Floor:'ชั้น 2',Rack_no:'R1',Rack_Level:''}];
 if(fn==='getAllMasterDropdowns')return {brands:[{id:'B1',Name:'B'}],categories:[{id:'CAT1',Name:'CAT'}],vendors:[{id:'V1',Name:'V'}],zones:[{id:'Z1',Name:'A (Rack R1)'}],cars:[]};
 if(fn==='getAllProducts')return args[0]&&args[0].includeMasters?{products:[fixtureProduct],masters:respond('getAllMasterDropdowns',[])}:[fixtureProduct];
 if(fn==='saveZone')return {success:true,id:args[0].docId||'Z2',data:{Area:args[0].area,Build:args[0].build,Floor:args[0].floor,Rack_no:args[0].rackNo,Rack_Level:args[0].rackLevel}};
 if(fn==='authGetMyProfile')return {success:true,username:'staff',fullName:'Staff',role:'staff',totpEnabled:false,recoveryCodesLeft:0};
 return {success:true};
};
window.google={script:{run:{withSuccessHandler:function(ok){var runner={withFailureHandler:function(fail){runner.fail=fail;return runner;},apiGateway:function(token,fn,args,ua,metadata){apiRequests.push({fn:fn,metadata:metadata});invoke(fn,args,metadata);}};function invoke(fn,args,metadata){apiCalls.push({fn:fn,args:args});var done=function(){if(apiFailure===fn)runner.fail({message:'mock network failure'});else ok(respond(fn,args,metadata));};if(apiHold===fn)apiPending.push(done);else setTimeout(done,5);}['authLogin','authForgotPassword','authVerifyResetToken','authResetPassword','authChangePasswordForced'].forEach(function(fn){runner[fn]=function(){invoke(fn,Array.from(arguments));};});return runner;}}}};
</script>`;
const server = http.createServer((req,res)=>{
  const u = new URL(req.url,'http://localhost');
  if(manualUat && manualUat.route(req,res,u,server.address().port)) return;
  if(!manualUat && u.searchParams.get('fixture')==='login-sandbox'){
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
    res.end('<!DOCTYPE html><html><body><iframe id="loginFrame" title="Apps Script sandbox fixture" sandbox="allow-scripts allow-same-origin allow-forms" src="/?file=login.html" style="width:100%;height:900px;border:0"></iframe></body></html>');return;
  }
  const pages={login:'login.html',home:'index.html',stockissue:'StockIssue.html',products:'Master_Products.html',taxinvoice:'Master_Tax_Invoice.html',quotation:'Quotation.html',orders:'Purchase_Orders.html',brands:'Master_Brands.html',categories:'Master_Categories.html',zones:'Master_Zones.html'};
  const file = u.searchParams.get('file') || pages[u.searchParams.get('page')] || 'Quotation.html';
  if(manualUat && !manualUat.accepts(file)) {res.writeHead(404).end();return;}
  if(!/^[A-Za-z_]+\.html$/.test(file)) {res.writeHead(400).end();return;}
  // A real child route receives its role from the same authenticated session as the shell.
  // Preserve that role in local iframe fixtures instead of silently testing staff under a Viewer shell.
  const referringRole=req.headers.referer?new URL(req.headers.referer,'http://localhost').searchParams.get('role'):null;
  const expired=!manualUat&&u.searchParams.get('ticket')==='expired-fixture';
  const role=manualUat?'staff':u.searchParams.get('role')||referringRole||'staff';
  let html=render(expired?'login.html':file,role,u.searchParams.get('channel')||'',{embeddedSessionExpired:expired}).replace('<head>','<head>'+fixture);
  if(manualUat) {
    const bannerPosition = file==='index.html' ? '<div class="content">' : /<body\b[^>]*>/i;
    html = html.replace('</head>',manualUat.bootstrap+'</head>')
      .replace(bannerPosition, start => start+manualUat.banner);
  }
  if(!manualUat && u.searchParams.get('fixture')==='late-html'){
    const scripts=[];html=html.replace(/<script\b[^>]*>([\s\S]*?)<\/script>/g,(_,code)=>{scripts.push(code);return '';});
    // Model a host that installs app scripts after its document is already ready.
    html=html.replace('</body>','<script>window.addEventListener("load",function(){setTimeout(function(){for(const text of '+JSON.stringify(scripts).replace(/</g,'\\u003c')+'){const script=document.createElement("script");script.textContent=text;document.body.appendChild(script);}},0);});</script></body>');
  }
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(html);
});
let browser, cases=0;
async function main(){
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const port=server.address().port;
  const executable=process.env.BROWSER_EXECUTABLE || ['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>fs.existsSync(p));
  browser=await chromium.launch({headless:true,...(executable?{executablePath:executable}:{}),args:['--disable-gpu']});
  const context=await browser.newContext({viewport:{width:1365,height:950}});
  await context.route('**/*',r=>{const u=new URL(r.request().url());return u.hostname==='127.0.0.1'&&u.port===String(server.address().port)?r.continue():r.abort();});
  async function pageFor(file,role='staff',browserContext=context){
    const page=await browserContext.newPage();page.errors=[];
    page.on('pageerror',e=>page.errors.push(e.message));
    await page.goto('http://127.0.0.1:'+port+'/?file='+file+'&role='+role);
    await page.waitForTimeout(100);
    // Wait for initial mock reads instead of assuming they finish within a
    // fixed delay on a busy host. Held-request tests use their own page setup.
    await page.waitForFunction(()=>(typeof syyUxBusy==='undefined'||syyUxBusy===0)&&(typeof DASH==='undefined'||(!DASH.loading&&!DASH.catalogPreparing))&&(typeof productInitialized==='undefined'||productInitialized&&!productLoading)&&(typeof productGalleryRead==='undefined'||!productGalleryRead));
    return page;
  }
  let encountered=0;async function check(name,fn){encountered++;if(encountered<Number(process.env.BROWSER_TEST_START||1)||process.env.BROWSER_TEST_MATCH&&!name.includes(process.env.BROWSER_TEST_MATCH))return;await fn();cases++;console.log('PASS: '+name);}
  await check('All 15 routed pages load after private include rename',async()=>{
    for(const file of ['index.html','Master_Products.html','StockIssue.html','Purchase_Orders.html','Quotation.html',
      'Master_Tax_Invoice.html','Master_Brands.html','Master_Categories.html','Master_Vendors.html','Master_Customers.html',
      'Master_Zones.html','Master_Cars.html','Profile.html','Manage_Users.html','login.html']) {
      const p=await pageFor(file);assert.deepEqual(p.errors,[],file);assert.doesNotMatch(await p.locator('body').innerText(),/<\?!=\s*include_\(/,file);await p.close();
    }
  });
  await check('Late-installed page scripts initialize all authenticated menus once after the document is ready',async()=>{
    for(const file of ['index.html','Master_Products.html','StockIssue.html','Purchase_Orders.html','Quotation.html','Master_Tax_Invoice.html','Master_Brands.html','Master_Categories.html','Master_Vendors.html','Master_Customers.html','Master_Zones.html','Master_Cars.html','Profile.html','Manage_Users.html']){
      const p=await context.newPage();p.errors=[];p.on('pageerror',e=>p.errors.push(e.message));
      await p.goto('http://127.0.0.1:'+port+'/?file='+file+'&role=admin&fixture=late-html');
      await p.waitForFunction(()=>window.apiCalls?.length>0);await p.waitForFunction(()=>typeof syyUxBusy==='undefined'||syyUxBusy===0);
      const calls=await p.evaluate(()=>apiCalls.map(x=>x.fn));assert.equal(calls.length,new Set(calls).size,file+' duplicated initial requests');
      assert.deepEqual(p.errors,[],file);await p.close();
    }
  });
  await check('Expired menu routes show one actionable session message without a blank frame or asynchronous top navigation',async()=>{
    const p=await pageFor('index.html');await p.evaluate(()=>menuTickets.brands='expired-fixture');
    await p.locator('#menu-brands').click();await p.locator('#syySessionExpired').waitFor({state:'visible'});
    const login=p.locator('#syySessionExpired a');assert.equal(await login.getAttribute('target'),'_top');assert.equal(new URL(await login.getAttribute('href')).search,'?page=login');
    assert.equal(await p.locator('#syySessionExpired').count(),1);assert.equal(await p.evaluate(()=>syyExpiryStarted),true);
    assert.deepEqual(p.errors,[]);await p.screenshot({path:path.join(output,'expired-menu-recovery.png')});await login.click();await p.locator('#loginForm').waitFor({state:'visible'});assert.equal(new URL(p.url()).searchParams.get('page'),'login');await p.close();
  });
  await check('Google-style cross-origin wrappers preserve authenticated menu readiness and frame ownership',async()=>{
    const nested=await browser.newContext({viewport:{width:1365,height:950}});
    const files={brands:'Master_Brands.html',products:'Master_Products.html',profile:'Profile.html',manageusers:'Manage_Users.html',
      categories:'Master_Categories.html',customers:'Master_Customers.html',zones:'Master_Zones.html',cars:'Master_Cars.html',
      vendors:'Master_Vendors.html',stockissue:'StockIssue.html',orders:'Purchase_Orders.html',quotation:'Quotation.html',taxinvoice:'Master_Tax_Invoice.html'};
    await nested.route('**/*',async route=>{
      const u=new URL(route.request().url());if(!['script.google.com','child-script.googleusercontent.com','shell-script.googleusercontent.com'].includes(u.hostname))return route.abort();
      let html;
      if(u.hostname==='script.google.com'){
        const next=new URL('https://child-script.googleusercontent.com/panel');next.search=u.search;
        html='<iframe title="Google sandbox wrapper" src="'+next.href.replace(/&/g,'&amp;')+'"></iframe>';
      }else if(u.pathname==='/panel'){
        const next=new URL(u);next.pathname='/content';html='<iframe title="HtmlService app" src="'+next.href.replace(/&/g,'&amp;')+'"></iframe>';
      }else{
        const file=u.hostname.startsWith('shell-')?'index.html':files[u.searchParams.get('page')];
        html=render(file,'admin',u.searchParams.get('channel')||'',{webAppUrl:'https://script.google.com/exec',frameParentOrigin:u.searchParams.get('parentOrigin')||''}).replace('<head>','<head>'+fixture);
      }
      await route.fulfill({contentType:'text/html; charset=utf-8',body:html});
    });
    const p=await nested.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));await p.goto('https://shell-script.googleusercontent.com/app');
    assert.equal(await p.locator('.form-wrapper iframe').count(),Object.keys(files).length);
    for(const id of Object.keys(files)){
      if(id==='profile')await p.evaluate(()=>switchPage('profile'));else await p.locator('#menu-'+id).click();
      await p.waitForFunction(id=>document.getElementById('iframe-'+id).dataset.ready==='true',id);
      assert.equal(await p.locator('.form-wrapper.active').getAttribute('id'),id+'Form');
      assert.equal(await p.locator('.syy-frame-status .sk,.syy-leaving,.syy-staged').count(),0,id);
      assert.equal(await p.locator('#'+id+'Form .syy-frame-status').isVisible(),false);
      assert.equal(await p.evaluate(id=>document.getElementById('iframe-'+id).syyOrigin,id),'https://child-script.googleusercontent.com');
    }
    assert.deepEqual(errors,[]);await nested.close();
  });
  await check('Loading resilience: a lost first readiness signal is recovered without repeating business reads',async()=>{
    const p=await pageFor('index.html');
    await p.evaluate(()=>{window.droppedReady=false;window.addEventListener('message',function(e){if(!droppedReady&&e.data?.action==='PAGE_READY'){droppedReady=true;e.stopImmediatePropagation();}},{capture:true});});
    await p.locator('#menu-brands').click();await p.waitForFunction(()=>document.getElementById('iframe-brands').dataset.ready==='true');
    const child=p.frames().find(f=>new URL(f.url()).searchParams.get('page')==='brands');assert(child);await child.waitForFunction(()=>apiCalls.some(x=>x.fn==='getBrands')&&syyUxBusy===0);
    assert.equal(await p.evaluate(()=>droppedReady),true);assert.equal(await child.evaluate(()=>apiCalls.filter(x=>x.fn==='getBrands').length),1);
    assert.equal(await p.locator('#brandsForm .syy-frame-status').isVisible(),false);await p.waitForFunction(()=>syyPageDiagnostics.at(-1).dataMs!==null);
    assert.equal(await p.evaluate(()=>syyPageDiagnostics.at(-1).route),'brands');assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Loading resilience: a rendered child reveals its frame when every initial readiness signal is lost',async()=>{
    const p=await pageFor('index.html');
    await p.evaluate(()=>{
      window.addEventListener('message',event=>{if(event.data?.action==='PAGE_READY')event.stopImmediatePropagation();},{capture:true});
    });
    await p.locator('#menu-brands').click();
    await p.waitForFunction(()=>document.getElementById('iframe-brands').dataset.ready==='true'&&syyPageDiagnostics.at(-1).state==='data-ready');
    const child=p.frames().find(f=>new URL(f.url()).searchParams.get('page')==='brands');assert(child);
    assert.equal(await child.evaluate(()=>apiCalls.filter(x=>x.fn==='getBrands').length),1);
    assert.equal(await p.locator('#brandsForm .syy-frame-status').isVisible(),false);
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Loading resilience: a first data failure reveals the actual page and its retry when readiness messages are lost',async()=>{
    const p=await pageFor('index.html');
    await p.evaluate(()=>window.addEventListener('message',event=>{if(event.data?.action==='PAGE_READY')event.stopImmediatePropagation();},{capture:true}));
    await p.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{if(new URL(location.href).searchParams.get('page')==='brands')apiFailure='getBrands';}));
    await p.locator('#menu-brands').click();
    const child=p.frameLocator('#iframe-brands');
    await child.getByRole('button',{name:'ลองอีกครั้ง',exact:true}).waitFor({timeout:5000});
    assert.equal(await p.locator('#brandsForm .syy-frame-status').isVisible(),false);
    assert.equal(await p.evaluate(()=>syyPageDiagnostics.at(-1).state),'data-error');
    const frame=p.frames().find(frame=>new URL(frame.url()).searchParams.get('page')==='brands');
    await frame.evaluate(()=>{apiFailure='';respond=()=>[{id:'B1',Name:'Recovered brand'}];});
    await child.getByRole('button',{name:'ลองอีกครั้ง',exact:true}).click();
    await child.getByText('Recovered brand',{exact:true}).waitFor();
    await p.waitForFunction(()=>syyPageDiagnostics.at(-1).state==='data-ready');
    assert.equal(await frame.evaluate(()=>apiCalls.filter(item=>item.fn==='getBrands').length),2);
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Loading resilience: a trusted first data error reveals an unopened frame immediately',async()=>{
    const p=await pageFor('index.html');
    await p.route('**/*page=brands*',()=>{});await p.locator('#menu-brands').click();
    assert.equal(await p.locator('#iframe-brands').getAttribute('data-ready'),'false');
    await p.evaluate(()=>{
      const frame=document.getElementById('iframe-brands');
      window.dispatchEvent(new MessageEvent('message',{source:frame.contentWindow,origin:location.origin,data:{action:'PAGE_DATA_ERROR',channel:frame.dataset.channel,code:'READ_FAILED',elapsedMs:1300}}));
    });
    assert.equal(await p.locator('#iframe-brands').getAttribute('data-ready'),'true');
    assert.equal(await p.evaluate(()=>syyPageDiagnostics.at(-1).state),'data-error');
    assert.equal(await p.locator('#brandsForm .syy-frame-status').isVisible(),false);
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Loading resilience: all pages open when storage is denied and the browser lacks randomUUID',async()=>{
    const restricted=await browser.newContext();
    await restricted.route('**/*',route=>new URL(route.request().url()).origin==='http://127.0.0.1:'+port?route.continue():route.abort());
    await restricted.addInitScript(()=>{
      for(const name of ['localStorage','sessionStorage','indexedDB'])Object.defineProperty(window,name,{configurable:true,get(){throw new DOMException('Storage denied','SecurityError');}});
      Object.defineProperty(crypto,'randomUUID',{configurable:true,value:undefined});
    });
    for(const file of ['index.html','Master_Products.html','StockIssue.html','Purchase_Orders.html','Quotation.html','Master_Tax_Invoice.html','Master_Brands.html','Master_Categories.html','Master_Vendors.html','Master_Customers.html','Master_Zones.html','Master_Cars.html','Profile.html','Manage_Users.html','login.html']){
      const p=await restricted.newPage(),errors=[];p.on('pageerror',error=>errors.push(error.message));
      await p.goto('http://127.0.0.1:'+port+'/?file='+file+'&role=admin');
      if(file==='login.html')await p.locator('#loginForm').waitFor({timeout:5000});
      else await p.waitForFunction(()=>window.apiCalls?.length>0&&(typeof syyUxBusy==='undefined'||syyUxBusy===0)&&(typeof usersLoading==='undefined'||!usersLoading),null,{timeout:5000}).catch(error=>{throw Error(file+' '+errors.join(' · ')+' '+error.message);});
      if(file==='index.html'){
        await p.waitForFunction(()=>DASH.loaded,null,{timeout:5000});await p.locator('#menu-brands').click();
        await p.waitForFunction(()=>document.getElementById('iframe-brands').dataset.ready==='true',null,{timeout:5000});
        assert.match(await p.locator('#iframe-brands').getAttribute('data-channel'),/^[a-f0-9]{32}$/);
        await p.frameLocator('#iframe-brands').locator('#searchInput').waitFor({state:'visible'});
      }
      assert.deepEqual(errors,[],file);await p.close();
    }
    await restricted.close();
  });
  await check('Loading resilience: Profile and Users stop hanging on timeout and a retry reuses the pending read',async()=>{
    for(const [file,method,retry] of [['Profile.html','authGetMyProfile','ลองโหลดโปรไฟล์อีกครั้ง'],['Manage_Users.html','getAllUsers','ลองโหลดบัญชีอีกครั้ง']]){
      const p=await context.newPage(),errors=[];p.on('pageerror',error=>errors.push(error.message));await p.clock.install();
      await p.addInitScript(method=>document.addEventListener('DOMContentLoaded',()=>{apiHold=method;}),method);
      await p.goto('http://127.0.0.1:'+port+'/?file='+file+'&role=admin');await p.waitForFunction(()=>apiPending.length===1);
      await p.clock.fastForward(45001);
      const retryButton=p.getByRole('button',{name:retry,exact:true});await retryButton.waitFor({state:'visible',timeout:5000});
      assert.equal(await p.locator('.syy-loading-overlay .sk,#userBody .sk').count(),0,file);
      await retryButton.click();assert.equal(await p.evaluate(method=>apiCalls.filter(item=>item.fn===method).length,method),1,file);
      await p.evaluate(()=>{apiHold='';apiPending.shift()();});await retryButton.waitFor({state:'hidden'});
      if(file==='Profile.html'){
        await p.getByText('Staff',{exact:true}).waitFor();
        await p.evaluate(()=>{apiHold='authGetMyProfile';loadProfile();loadProfile(true);});
        await p.waitForFunction(()=>apiPending.length===1);
        await p.clock.fastForward(45001);
        await p.waitForFunction(()=>apiPending.length===2);
        await p.evaluate(()=>{respond=()=>({success:true,username:'staff',fullName:'Updated Staff',role:'staff',totpEnabled:true});apiPending.pop()();});
        await p.getByText('Updated Staff',{exact:true}).waitFor();
        await p.evaluate(()=>{respond=()=>({success:true,username:'staff',fullName:'Old Staff',role:'staff',totpEnabled:false});apiPending.shift()();});
        assert.equal(await p.locator('#profFullName').textContent(),'Updated Staff');
      }
      else {
        await p.waitForFunction(()=>usersLoaded&&!usersLoading);
        await p.evaluate(()=>{apiHold='getAllUsers';loadTable();loadTable(true);});
        await p.waitForFunction(()=>apiPending.length===2);
        await p.evaluate(()=>{respond=()=>[{id:'U1',username:'updated',role:'admin',status:'Active'}];apiPending.pop()();});
        await p.waitForFunction(()=>usersCache[0]?.username==='updated');
        await p.evaluate(()=>{respond=()=>[{id:'U1',username:'old',role:'admin',status:'Active'}];apiPending.shift()();});
        assert.equal(await p.evaluate(()=>usersCache[0].username),'updated');
        await p.evaluate(()=>{apiHold='';respond=()=>({__authError:true,success:false});loadTable();});
        const login=p.getByRole('link',{name:'เข้าสู่ระบบใหม่'});await login.waitFor({state:'visible'});
        assert.equal(new URL(await login.getAttribute('href')).search,'?page=login');
        assert.equal(await p.locator('#userBody tr').count(),0);
      }
      assert.deepEqual(errors,[],file);await p.close();
    }
  });
  await check('Dashboard executive reconciles net sales and partial deliveries, restricts viewer and supports mobile',async()=>{
    const p=await pageFor('index.html','staff');
    assert.equal(await p.locator('#ex-top nav button').count(),4);
    await p.evaluate(()=>{
      const ts=new Date(),timestamp=ts.toISOString();
      const line={type:'OUT',docNo:'OLD',billNo:'SI-original',productCode:'P1',timestamp,ts,qty:3,unitPrice:120,costPrice:75,reason:'ขายหน้าร้าน',issueStatus:'cancelled'};
      const po={poId:'PO-001',status:'PartiallyReceived',vendorName:'Vendor',vendorId:'V',orderDate:businessDate(),items:[{productCode:'P1',qty:8,receivedQty:5,costPrice:60}]};
      DASH.products=[{...fixtureProduct,productName:'<img onerror=alert(1)>',minStock:20,currentStock:10,costPrice:999,vendorName:'Vendor',vendorId:'V'}];
      DASH.pendingOrders=[po];DASH.movements=[line,{...line,docNo:'REV',qty:-3,reversal:true,billCountDelta:-1},
        {...line,issueStatus:'active',docNo:'NEW',billNo:'SI-new',qty:2,reason:'ขาย Online'},
        {...line,docNo:'IN',type:'IN',refNo:'PO-001',costPrice:60,qty:2}];
      const old=respond;respond=(fn,args)=>fn==='getPurchaseOrderPageData'?{purchaseOrders:[po],pageInfo:{hasMore:false}}:old(fn,args);
      apiCalls=[];dashBuildAggregates();dashRenderAll();
    });
    const click=action=>p.locator('#syy-exec [data-do="'+action+'"]').first().click({timeout:3500});
    assert.deepEqual(await p.locator('#syy-exec .big').allTextContents(),['฿\u00a0240','฿\u00a090','37.5%','฿\u00a09,990']);
    assert.equal(await p.locator('#syy-exec img').count(),0);
    await p.locator('#syy-exec [data-field="period"]').selectOption('7');
    await p.locator('#ex-start').fill(await p.evaluate(()=>businessDate()));
    await p.locator('#ex-main button[type="submit"]').click();
    assert.equal(await p.locator('#ex-plot [data-dot]').count(),12);
    await click('slice:0');await click('clear-day');await click('tab:0');
    await click('ranking');await click('product:0');await click('back');await click('back');
    await click('period:0');assert.equal(await p.locator('#ex-plot [data-dot]').count(),12);
    await click('sales');
    assert.match(await p.locator('#ex-table').innerText(),/รายการย้อนผล/);
    assert.match(await p.locator('#ex-table').innerText(),/ยกเลิกแล้ว/);
    await p.locator('#ex-search').fill('SI-new');
    await p.locator('#ex-table button',{hasText:'SI-new'}).click({timeout:3000});
    assert.match(await p.locator('#ex-main').innerText(),/฿\u00a0150/);
    await click('back');await click('tab:2');await click('incoming:0');
    assert.match(await p.locator('#ex-main').innerText(),/เสนอซื้อ 7 ชิ้น/);
    await click('back');await click('tab:0');
    for(const width of [1440,1024,736,390,320]){
      await p.setViewportSize({width,height:900});
      const m=await p.evaluate(()=>{const x=document.getElementById('syy-exec');return [x.scrollWidth,x.clientWidth,document.documentElement.scrollWidth,innerWidth]});
      if(m[0]>m[1]+1||m[2]>m[3]+1)assert.fail(JSON.stringify([m,await p.evaluate(()=>[...document.querySelectorAll('#syy-exec *')].filter(e=>e.getBoundingClientRect().right>innerWidth).map(e=>[e.nodeName,e.className,e.clientWidth]).slice(0,16))]));
    }
    assert.equal(await p.evaluate(()=>apiCalls.length),0);
    await click('tab:3');await p.waitForFunction(()=>document.querySelector('#ex-main').innerText.includes('฿\u00a0120'));
    assert.ok(!(await p.locator('#ex-table th').allTextContents()).includes('สถานะ'));
    assert.match(await p.locator('#ex-table').innerText(),/รับบางส่วน/);
    await click('order:0');assert.match(await p.locator('#ex-main').innerText(),/฿\u00a0180/);
    await click('tab:0');await p.evaluate(()=>{DASH.movements[2].hasCostPrice=false;dashBuildAggregates();dashRenderAll()});
    assert.equal(await p.locator('#syy-exec .big').nth(1).innerText(),'—');
    assert.deepEqual(p.errors,[]);await p.close();
    const viewer=await pageFor('index.html','viewer');
    assert.equal(await viewer.locator('#ex-top nav button').count(),3);
    assert.equal(await viewer.locator('#syy-exec [data-do^="po:"]').count(),0);
    await viewer.locator('#syy-exec [data-do="tab:2"]').click();
    assert.doesNotMatch((await viewer.locator('#ex-table th').allTextContents()).join(' '),/รอรับ|สั่งเพิ่ม|สถานะ/);
    assert.deepEqual(viewer.errors,[]);await viewer.close();
  });
  await check('Dashboard executive tables keep rank, Thai bill aliases and numeric alignment across screen sizes',async()=>{
    const p=await pageFor('index.html','admin');
    await p.evaluate(()=>{
      const ts=new Date(),timestamp=ts.toISOString();
      DASH.products=Array.from({length:12},(_,i)=>({...fixtureProduct,productCode:'SKU'+i,id:'SKU'+i,
        productName:'ชุดผ้าเบรกหน้า รุ่นรถกระบะขับเคลื่อนสี่ล้อ '+i,partNumber:'ABCD-1234567890-'+i,minStock:50}));
      DASH.movements=DASH.products.map(({productCode},i)=>({
        type:'OUT',productCode,docNo:'D'+i,billNo:'SI-20261028-'+String(i+1).padStart(4,'0'),user:'พนักงานขาย',
        ts,timestamp,reason:'ขายหน้าร้าน',qty:i+1,unitPrice:1000000/(i+1)**2,costPrice:20
      }));
      DASH.pendingOrders=[];apiCalls=[];dashBuildAggregates();dashRenderAll();
    });
    const click=k=>p.locator('#syy-exec [data-do="'+k+'"]').first().click({timeout:4000});
    const ranks=()=>p.locator('#ex-table [data-rank]').allTextContents();
    const fit=async width=>{
      await p.setViewportSize({width,height:960});
      const issues=await p.evaluate(()=>[...document.querySelectorAll('#syy-exec, #syy-exec .list, #syy-exec .rank, #syy-exec td, #syy-exec .ranked')]
        .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>[el.className,el.dataset.label,el.scrollWidth,el.clientWidth]));
      assert.deepEqual(issues,[],String(width)+'px: '+JSON.stringify(issues));
    };
    const header=()=>p.locator('#ex-table th').allTextContents();
    assert.deepEqual(await p.locator('#syy-exec .rank [data-rank]').allTextContents(),['1','2','3','4','5']);
    assert.equal(new Set(await p.locator('#syy-exec .rank [data-rank]').evaluateAll(a=>a.slice(0,3).map(x=>getComputedStyle(x).backgroundColor))).size,3);
    for(const w of [1920,1080,820,390,320])await fit(w);
    assert.ok(await p.locator('#syy-exec .ring button').evaluate(el=>el.querySelector('.ic').getBoundingClientRect().height<el.clientHeight/2));
    await click('ranking');
    assert.deepEqual(await ranks(),Array.from({length:12},(_,i)=>String(i+1)));
    assert.equal(await p.locator('#ex-table .pager,#syy-exec [data-do^="page:"]').count(),0);
    await p.locator('#ex-search').fill('SKU9');assert.deepEqual(await ranks(),['10']);
    await p.locator('#ex-search').fill('');
    await p.locator('#syy-exec [data-field="rank"]').selectOption('2');
    assert.match(await p.locator('#ex-table tbody tr').first().innerText(),/SKU11/);
    for(const w of [320,390,768,1024,1080,1440,1920])await fit(w);
    await click('sort:v');assert.equal((await ranks())[0],'12');
    await click('tab:1');
    assert.ok(!(await header()).includes('สถานะ'));
    for(const w of [1440,1080,820,390,320])await fit(w);
    for(const q of ['SI-20261028-0001','SI-25691028-0001']){
      await p.locator('#ex-search').fill(q);assert.equal(await p.locator('#ex-table tbody tr').count(),1);
      assert.match(await p.locator('#ex-table tbody').innerText(),/SI-25691028-0001/);
      assert.deepEqual(await p.locator('#ex-sales-values b').allTextContents(),['฿\u00a01,000,000','฿\u00a020','฿\u00a0999,980','100.0%']);
      assert.match(await p.locator('#ex-sales-count').innerText(),/^1 บิลสุทธิ/);
    }
    await click('bill:0');assert.equal(await p.locator('#ex-main h2').first().innerText(),'SI-25691028-0001');
    assert.equal(await p.evaluate(()=>DASH.movements[0].billNo),'SI-20261028-0001');
    assert.deepEqual(await p.evaluate(()=>['SI-25691028-0001','SI-20260230-0001','SI-old','SI-20240229-10000'].map(billNo=>dashBillLabel({billNo}))),
      ['SI-25691028-0001','SI-20260230-0001','SI-old','SI-25670229-10000']);
    await click('tab:2');assert.ok(!(await header()).some(t=>['สถานะ','ดูข้อมูล'].includes(t)));
    for(const w of [320,390,1024,1080,1440])await fit(w);
    assert.equal(await p.locator('#ex-sort').isVisible(),false);
    assert.equal(await p.locator('.syy-select:has(#ex-sort)').count(),0);
    assert.equal(await p.locator('#ex-table td.end').first().evaluate(x=>getComputedStyle(x).textAlign),'right');
    assert.equal(await p.evaluate(()=>apiCalls.length),0);
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Dashboard XLFilter combines columns before windowing, preserves drilldown and filters document drawers locally',async()=>{
    const p=await pageFor('index.html','staff');
    await p.evaluate(()=>{
      DASH.products=Array.from({length:251},(_,i)=>({...fixtureProduct,productCode:'P'+i,productName:'อะไหล่ & '+i,currentStock:i}));
      const ts=new Date(),timestamp=ts.toISOString();
      DASH.pendingOrders=[{poId:'PO-1',vendorId:'V1',vendorName:'ร้าน A & B',orderDate:businessDate(),items:[{productCode:'P1',qty:3,costPrice:10}]}];
      DASH.movements=[100,250,300].map((unitPrice,i)=>({type:'OUT',productCode:'P1',docNo:'X'+i,billNo:'SI-test-'+i,
        user:i?'สมชาย':'จันทร์',ts,timestamp,reason:'ขายหน้าร้าน',qty:1,unitPrice,costPrice:40}));
      dashBuildAggregates();dashRenderAll();apiCalls=[];
    });
    const click=key=>p.locator('#syy-exec [data-do="'+key+'"]').first().click({timeout:4000});
    const pop=p.locator('.xlf-report');
    const open=async(col,root='#ex-table')=>{
      await p.locator(root+' [data-xlf-col="'+col+'"]').click({timeout:4000});
      await pop.waitFor({timeout:3000});
    };
    const apply=()=>pop.locator('.xlf-btn-ok').click();
    await click('tab:2');await open('qty');
    await pop.locator('.xlf-list button').click();
    assert.equal(await pop.locator('.xlf-item').count(),251);
    await pop.locator('.xlf-search').fill('250');await apply();
    assert.equal(await p.locator('#ex-table tbody tr').count(),1);
    assert.match(await p.locator('#ex-table tbody').innerText(),/อะไหล่ & 250/);
    await click('product:250');await click('back');
    assert.equal(await p.locator('#ex-table tbody tr').count(),1);
    await open('qty');
    await pop.locator('.xlf-check-all').check();
    await pop.locator('.xlf-check-all').uncheck();await apply();
    assert.equal(await p.locator('#ex-table tbody .empty').count(),1);
    await open('qty');
    await pop.locator('.xlf-item').first().locator('input').check();await apply();
    assert.equal(await p.locator('#ex-table tbody tr').count(),1);
    assert.doesNotMatch(await p.locator('#ex-active').innerText(),/ไม่เลือกค่า/);
    await click('remove:xl-qty');
    assert.equal(await p.locator('#ex-table tbody tr').count(),50);
    await click('tab:1');await open('value');
    await pop.locator('.xlf-item').first().locator('input').uncheck();await apply();
    assert.equal(await p.locator('#ex-sales-values b').first().textContent(),'฿\u00a0550');
    await open('user');
    assert.deepEqual(await pop.locator('.xlf-item').allTextContents(),['สมชาย']);
    await pop.locator('[data-dir="asc"]').click();
    await open('value');await pop.locator('[data-dir="desc"]').click();
    assert.match(await p.locator('#ex-table tbody tr').first().innerText(),/฿\u00a0300\.00/);
    await p.locator('#ex-table [data-do^="bill:"]').first().click();
    await open('c0','[data-lines]');
    await p.keyboard.press('Escape');
    assert.equal(await pop.count(),0);await click('back');
    assert.equal(await p.locator('#ex-table tbody tr').count(),2);
    await click('reset');assert.equal(await p.locator('#ex-table tbody tr').count(),3);
    await p.setViewportSize({width:390,height:844});
    await open('user');await pop.locator('.xlf-search').fill('จันทร์');await apply();
    assert.equal(await p.locator('#ex-table tbody tr').count(),1);
    assert.equal(await p.evaluate(()=>apiCalls.length),0);
    await click('tab:3');await open('vendorName');
    assert.ok((await pop.locator('.xlf-item').allTextContents()).includes('ร้าน A & B'));
    await p.keyboard.press('Escape');
    await p.evaluate(()=>{dashOpenDoc('sales');apiCalls=[]});
    await open('user','#dashDrawerRoot');
    await p.keyboard.press('Escape');
    assert.equal(await p.locator('#dashDocsGrid tr').count(),3);
    await open('user','#dashDrawerRoot');
    await pop.locator('.xlf-search').fill('จันทร์');await apply();
    assert.equal(await p.locator('#dashDocsGrid tr').count(),1);
    await open('user','#dashDrawerRoot');await pop.locator('.xlf-btn-clear').click();
    assert.equal(await p.locator('#dashDocsGrid tr').count(),3);
    assert.equal(await p.evaluate(()=>apiCalls.length),0);
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Dashboard virtual window scrolls both ways, restores details and combines local filters without extra reads',async()=>{
    const p=await pageFor('index.html');
    await p.evaluate(()=>{
      DASH.products=Array.from({length:10000},(_,i)=>({...fixtureProduct,id:'K'+i,productCode:'K'+i,
        productName:'ผ้าเบรกหน้า '+(i%7?'รถยนต์':'รุ่นพิเศษ '.repeat(15))+i,currentStock:i,
        brandName:i%2?'หนึ่ง':'สอง',partType:i%3?'แท้':'เทียบ',categoryName:'เบรก & <อุปกรณ์>'}));
      DASH.movements=[];DASH.pendingOrders=[];apiCalls=[];dashBuildAggregates();dashRenderAll();
    });
    const click=key=>p.locator('#syy-exec [data-do="'+key+'"]').first().click({timeout:5000});
    const scroll=p.locator('#ex-table .ex-scroll'),body=p.locator('#ex-table tbody');
    await click('tab:2');
    assert.equal(await body.locator('tr').count(),50);
    assert.equal(await scroll.locator('table').getAttribute('aria-rowcount'),'10001');
    const jump=async fraction=>{
      await scroll.evaluate((el,f)=>el.scrollTop=(el.scrollHeight-el.clientHeight)*f,fraction);
      await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
      const visible=await scroll.evaluate(el=>{
        const clip=el.getBoundingClientRect();
        return [...el.querySelectorAll('tbody tr')].filter(row=>row.getBoundingClientRect().bottom>clip.top+45&&row.getBoundingClientRect().top<clip.bottom).length;
      });
      assert.ok(visible>0,'blank virtual window at '+fraction);
    };
    for(const fraction of [.002,.004,.006,.003,0,.5,1])await jump(fraction);
    assert.equal(await body.locator('tr').count(),50);
    assert.match(await body.locator('tr').last().innerText(),/K9999/);
    const top=await scroll.evaluate(el=>el.scrollTop);
    await click('product:9999');await click('back');
    assert.ok(Math.abs(await scroll.evaluate(el=>el.scrollTop)-top)<4);
    await click('up');await p.waitForFunction(()=>document.querySelector('#ex-table tbody tr')?.textContent.includes('K0 '));
    assert.equal(await p.locator('#ex-facets').isVisible(),false);
    await click('filters');
    assert.equal(await p.locator('#ex-facets [data-field="cat"] option').last().textContent(),'เบรก & <อุปกรณ์>');
    await p.locator('[data-field="brand"]').selectOption({label:'หนึ่ง'});
    await p.locator('[data-field="part"]').selectOption({label:'เทียบ'});
    await p.locator('[data-range="low"]').fill('9900');await p.locator('[data-range="high"]').fill('9910');
    assert.equal(await body.locator('tr').count(),2);assert.match(await body.innerText(),/K9903/);assert.match(await body.innerText(),/K9909/);
    assert.equal(await p.locator('#ex-results').innerText(),'ดูผลลัพธ์ 2 รายการ');
    await click('results');
    assert.equal(await p.locator('#ex-active button').count(),3);
    await click('remove:part');assert.equal(await body.locator('tr').count(),5);
    await click('filters');
    await p.locator('#ex-search').fill('K9909');assert.equal(await body.locator('tr').count(),1);
    await p.locator('[data-range="high"]').fill('80');assert.match(await body.innerText(),/ตรวจสอบช่วง/);
    await click('reset');assert.equal(await scroll.locator('table').getAttribute('aria-rowcount'),'10001');
    await p.setViewportSize({width:390,height:810});
    assert.equal(await p.locator('#ex-sort').isVisible(),true);
    await p.locator('#ex-sort').selectOption('qty:-1');
    assert.match(await body.locator('tr').first().innerText(),/K9999/);
    await click('reset');
    await jump(.4);await jump(1);assert.match(await body.innerText(),/K9999/);await jump(0);
    assert.equal(await p.evaluate(()=>apiCalls.length),0);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Dashboard sales metrics follow local ranges, incomplete input, reset and mobile sorting',async()=>{
    const p=await pageFor('index.html','staff');
    await p.setViewportSize({width:390,height:844});
    await p.evaluate(()=>{
      const ts=new Date(),timestamp=ts.toISOString();
      DASH.products=[fixtureProduct];DASH.pendingOrders=[];
      DASH.movements=[2.31,3.6,6.78].map((unitPrice,i)=>({type:'OUT',productCode:'P1',docNo:'D'+i,billNo:'SI-test-'+i,
        ts,timestamp,reason:'ขายหน้าร้าน',qty:1,unitPrice,costPrice:1}));
      apiCalls=[];dashBuildAggregates();dashRenderAll();
    });
    const click=key=>p.locator('#syy-exec [data-do="'+key+'"]').first().click({timeout:4000});
    const facts=()=>p.locator('#ex-sales-values b').allTextContents();
    await click('tab:1');
    assert.match(await p.locator('#ex-sales-count').innerText(),/3 บิลสุทธิ · เฉลี่ย ฿\u00a04.23/);
    await click('filters');
    await p.locator('#ex-range [data-range="low"]').fill('3');
    await p.locator('#ex-range [data-range="high"]').fill('4');
    assert.deepEqual(await facts(),['฿\u00a03.60','฿\u00a01','฿\u00a02.60','72.2%']);
    await p.locator('#ex-range [data-range="high"]').fill('1');
    assert.deepEqual(await facts(),['—','—','—','—']);
    await click('remove:range');
    await p.locator('#ex-sort').selectOption('value:1');
    assert.equal((await facts())[0],'฿\u00a012.69');
    await click('reset');
    assert.equal(await p.locator('#ex-facets').isVisible(),false);
    assert.equal(await p.evaluate(()=>apiCalls.length),0);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Dashboard virtual window requests only one more PO cursor on reaching the end and keeps the current search',async()=>{
    const p=await pageFor('index.html');
    await p.evaluate(()=>{
      const old=respond;apiCalls=[];
      respond=(fn,args)=>{
        if(fn!=='getPurchaseOrderPageData')return old(fn,args);
        const next=args[0].cursor==='continue';
        return {purchaseOrders:Array.from({length:next?5:100},(_,i)=>({poId:'PO-'+(i+(next?100:0)),orderDate:businessDate(),vendorName:'Vendor',vendorId:'V',
          status:'Received',items:[{productCode:'P1',qty:1,receivedQty:1,costPrice:25}]})),pageInfo:{hasMore:!next,nextCursor:next?null:'continue'}};
      };
    });
    await p.locator('#syy-exec [data-do="tab:3"]').click();
    await p.waitForFunction(()=>document.querySelector('#ex-table table')?.getAttribute('aria-rowcount')==='101');
    await p.locator('#ex-search').fill('PO-');
    await p.evaluate(()=>apiHold='getPurchaseOrderPageData');
    await p.locator('#ex-table .ex-scroll').evaluate(h=>h.scrollTop=h.scrollHeight);
    await p.waitForFunction(()=>apiPending.length===1);
    await p.evaluate(()=>{apiHold='';apiPending.shift()();});
    await p.waitForFunction(()=>document.querySelector('#ex-table table')?.getAttribute('aria-rowcount')==='106');
    assert.equal(await p.locator('#ex-search').inputValue(),'PO-');
    await p.locator('#ex-table .ex-scroll').evaluate(h=>h.scrollTop=h.scrollHeight);
    await p.waitForFunction(()=>document.querySelector('#ex-table tbody').textContent.includes('PO-104'));
    assert.equal(await p.evaluate(()=>apiCalls.filter(a=>a.fn==='getPurchaseOrderPageData').length),2);
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Loading resilience: Dashboard exposes authenticated stock rows while historical analytics are pending',async()=>{
    const p=await pageFor('index.html');await p.evaluate(()=>{
      syyClearReadCache();DASH.loaded=false;DASH.catalogPrepared=false;DASH.restoredCatalogSection=null;DASH.catalogPreview=false;
      const original=respond;
      respond=(fn,args)=>fn==='getAllProducts'?{__syyCache:1,version:'preview-version',data:Array.from({length:120},(_,i)=>({...fixtureProduct,productCode:'PV'+i,productName:'Test Part '+i}))}:original(fn,args);
      apiHold='getDashboardBootstrap';dashLoad();
    });
    await p.waitForFunction(()=>DASH.catalogPreview===true&&apiPending.length>0);
    assert.equal(await p.locator('#dashHealthBody [data-syy-skeleton],#dashHealthCard .syy-loading-overlay').count(),0);
    assert.match(await p.locator('#lastUpdated').innerText(),/สินค้า.*พร้อมแล้ว/);
    assert.match(await p.locator('#dashHealthBody').innerText(),/Test Part/);assert(await p.locator('#dashHealthBody .sk').count()>0);
    assert.equal(await p.evaluate(()=>DASH.loaded),false);assert.equal(await p.locator('#dashHealthBody button').first().isEnabled(),true);
    await p.evaluate(()=>{apiFailure='getDashboardBootstrap';apiPending.splice(0).forEach(fn=>fn());});
    await p.waitForFunction(()=>!DASH.loading);assert.match(await p.locator('#dashHealthBody').innerText(),/Test Part/);assert.match(await p.locator('#dashHealthBody').innerText(),/โหลดประวัติไม่สำเร็จ/);assert.equal(await p.locator('#homeScreen .sk').count(),0);
    const reads=await p.evaluate(()=>apiCalls.length);
    await p.locator('#dashHealthCard .table-wrap').evaluate(h=>h.scrollTop=h.scrollHeight);
    await p.waitForFunction(()=>document.querySelector('#dashHealthBody').textContent.includes('PV119'));
    await p.locator('#dashSearch').fill('PV119');await p.waitForFunction(()=>document.getElementById('dashHealthBody').rows.length===1&&document.getElementById('dashHealthBody').textContent.includes('PV119'));
    assert.equal(await p.locator('#dashHealthBody tr').count(),1);assert.equal(await p.evaluate(()=>apiCalls.length),reads);
    assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getDashboardBootstrap').at(-1).args[0].catalogSection.version),'preview-version');
    const catalogReads=await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getAllProducts').length);
    await p.evaluate(()=>{apiFailure='';apiHold='';dashLoad();});await p.waitForFunction(()=>DASH.loaded&&!DASH.loading);
    assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getAllProducts').length),catalogReads);
    assert.equal(await p.locator('#dashHealthBody').getAttribute('aria-label'),null);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Loading resilience: Dashboard retains preview search scope and scroll position when history arrives',async()=>{
    const p=await pageFor('index.html');
    async function holdHistory(){
      await p.evaluate(()=>{
        syyClearReadCache();DASH.loaded=false;DASH.tab='low';DASH.search='';DASH.healthWindow={};DASH.previewQuery='';DASH.restoredCatalogSection=null;
        document.getElementById('dashSearch').value='';
        const products=Array.from({length:120},(_,i)=>({...fixtureProduct,productCode:'AUDIT'+i,productName:'Audit stock',currentStock:200,minStock:1}));
        respond=fn=>fn==='getAllProducts'?products:{products,movements:[]};apiHold='getDashboardBootstrap';dashLoad();
      });
      await p.waitForFunction(()=>DASH.catalogPreview&&apiPending.length===1);
    }
    await holdHistory();
    await p.locator('#dashSearch').fill('AUDIT119');
    await p.evaluate(()=>{apiHold='';apiPending.shift()();});
    await p.waitForFunction(()=>DASH.loaded&&!DASH.loading);
    assert.equal(await p.locator('#dashSearch').inputValue(),'AUDIT119');assert.match(await p.locator('#dashHealthBody').innerText(),/AUDIT119/);
    assert.equal(await p.evaluate(()=>DASH.tab),'all');
    const calls=await p.evaluate(()=>apiCalls.length);
    await p.locator('#dashHealthTabs button').first().click();assert.match(await p.locator('#dashHealthBody').innerText(),/ไม่พบรายการในเกณฑ์นี้/);
    assert.equal(await p.evaluate(()=>apiCalls.length),calls);
    await holdHistory();await p.locator('#dashHealthCard .table-wrap').evaluate(h=>h.scrollTop=h.scrollHeight);
    await p.waitForFunction(()=>DASH.previewInteracted&&DASH.healthWindow.start===70);
    await p.evaluate(()=>{apiHold='';apiPending.shift()();});await p.waitForFunction(()=>DASH.loaded&&!DASH.loading);
    assert.equal(await p.evaluate(()=>DASH.healthWindow.start),70);assert.match(await p.locator('#dashHealthBody').innerText(),/AUDIT100/);
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Loading resilience: Dashboard preview updates local product changes without reloading history',async()=>{
    const p=await pageFor('index.html');
    await p.evaluate(()=>{syyClearReadCache();DASH.loaded=false;DASH.restoredCatalogSection=null;apiHold='getDashboardBootstrap';dashLoad();});
    await p.waitForFunction(()=>DASH.catalogPreview&&apiPending.length===1);
    const before=await p.evaluate(()=>apiCalls.length);
    await p.evaluate(()=>{applyDashboardProductDelta({...fixtureProduct,productName:'Updated while loading'},false);applyDashboardProductDelta({...fixtureProduct,id:'P2',productCode:'P2',productName:'New while loading'},false);});
    assert.match(await p.locator('#dashHealthBody').innerText(),/Updated while loading/);assert.match(await p.locator('#dashHealthBody').innerText(),/New while loading/);
    await p.evaluate(()=>applyDashboardProductDelta({productCode:'P1'},true));
    assert.doesNotMatch(await p.locator('#dashHealthBody').innerText(),/Updated while loading/);
    assert.equal(await p.evaluate(()=>apiCalls.length),before);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Loading resilience: a queued Dashboard year change survives a failed bootstrap and retains explicit refresh',async()=>{
    const p=await pageFor('index.html');
    await p.evaluate(()=>{apiHold='getDashboardBootstrap';dashOnYearSel(DASH.loadedYear-1);dashOnYearSel(DASH.loadedYear-2);dashLoad(true);});
    await p.waitForFunction(()=>apiPending.length===1);
    const desired=await p.evaluate(()=>DASH.loadedYear-2);
    await p.evaluate(()=>{apiFailure='getDashboardBootstrap';apiPending.shift()();apiFailure='';});
    await p.waitForFunction(()=>apiPending.length===1,null,{timeout:10000});
    assert.deepEqual(await p.evaluate(()=>{const options=apiCalls.filter(item=>item.fn==='getDashboardBootstrap').at(-1).args[0];return [options.year,options.force];}),[desired,true]);
    await p.evaluate(()=>{apiHold='';apiPending.shift()();});await p.waitForFunction(year=>DASH.loadedYear===year&&!DASH.loading,desired);
    assert.equal(await p.evaluate(()=>apiCalls.filter(item=>item.fn==='getDashboardBootstrap').length),3);
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Loading resilience: same-origin menu requests share the shell concurrency pool',async()=>{
    const p=await pageFor('index.html');await p.evaluate(()=>{
      window.poolReplies=[];google.script.run={withSuccessHandler(ok){return {withFailureHandler(){return {apiGateway(){poolReplies.push(ok);}};}};}};
      ['getOne','getTwo','getThree'].forEach(fn=>syyCallApiRaw(fn,[],()=>{},()=>{}));
    });
    await p.locator('#menu-brands').click();await p.waitForFunction(()=>document.getElementById('iframe-brands').dataset.ready==='true');
    const child=p.frames().find(f=>new URL(f.url()).searchParams.get('page')==='brands');await child.waitForFunction(()=>syyUxBusy>0);
    assert.equal(await child.evaluate(()=>apiCalls.length),0);assert.equal(await p.evaluate(()=>syyReadCoordinator().active),3);
    await p.evaluate(()=>poolReplies.shift()([]));await child.waitForFunction(()=>apiCalls.some(c=>c.fn==='getBrands')&&syyUxBusy===0);
    await p.evaluate(()=>poolReplies.splice(0).forEach(ok=>ok([])));assert.equal(await p.evaluate(()=>syyReadCoordinator().active),0);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Loading resilience: oversized catalog keeps its validated version without a stored snapshot',async()=>{
    const p=await pageFor('index.html');await p.evaluate(()=>{
      syyClearReadCache();DASH.loaded=false;DASH.restoredCatalogSection=null;
      const fields=['productCode','productName','partType','partNumber','barcode','barcodeGenerated','brandId','brandName','categoryId','categoryName','vendorId','vendorName','zoneId','zoneName','carIds','carModel','costPrice','sellingPrice','currentStock','minStock','status'];
      const data={catalogFormat:1,fields,rows:Array.from({length:10000},(_,i)=>fields.map((_,j)=>j===0?'BIG'+i:j===1?'Long name '.repeat(36):j===5?false:j===14?[]:j>=16&&j<=19?1:''))};
      if(JSON.stringify(data).length<=3000000)throw Error('Oversized fixture is too small');
      respond=fn=>fn==='getAllProducts'?{__syyCache:1,version:'large-version',data}:{products:undefined,movements:[],catalogSection:DASH.restoredCatalogSection};
      dashLoad();
    });
    await p.waitForFunction(()=>DASH.loaded&&!DASH.loading&&DASH.products.length===10000);
    assert.equal(await p.evaluate(()=>syyReadCache.has(syyRichKey)),false);
    assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getDashboardBootstrap').at(-1).args[0].catalogSection.version),'large-version');
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Loading resilience: invalidation never reuses an older in-flight response for a fresh read',async()=>{
    const p=await pageFor('Master_Brands.html');await p.evaluate(()=>{
      syyClearReadCache();apiHold='getBrands';window.fencedValues=[];window.fencedFailures=[];
      callApi('getBrands',[],rows=>fencedValues.push(rows),err=>fencedFailures.push(err));
    });await p.waitForFunction(()=>apiPending.length===1,null,{timeout:10000});
    await p.evaluate(()=>{
      syyInvalidateReadScopes(['Master_Brands'],false);
      callApi('getBrands',[],rows=>fencedValues.push(rows),err=>fencedFailures.push(err));
    });await p.waitForFunction(()=>apiPending.length===2,null,{timeout:10000});
    await p.evaluate(()=>{respond=()=>[{id:'OLD'}];apiPending[0]();});assert.equal(await p.evaluate(()=>fencedValues.length),0);assert.equal(await p.evaluate(()=>fencedFailures.length),1);
    await p.evaluate(()=>{respond=()=>[{id:'NEW'}];apiPending[1]();});assert.deepEqual(await p.evaluate(()=>fencedValues),[[{id:'NEW'}]]);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Loading resilience: local confirmations work immediately when the dialog CDN is unavailable',async()=>{
    const p=await pageFor('StockIssue.html');await p.evaluate(()=>{delete window.Swal;window.localDecision=null;swyConfirm({title:'ทดสอบการยืนยัน',html:'ยังไม่มีการบันทึกข้อมูล'}).then(value=>localDecision=value);});
    const box=p.getByRole('alertdialog');await box.waitFor({state:'visible'});assert.equal(await p.evaluate(()=>localDecision),null);assert.equal(await box.getByRole('combobox').count(),0);
    assert.equal(await p.evaluate(()=>document.activeElement.textContent),'ยกเลิก');await box.press('F4');assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='issueStock').length),0);
    await box.getByRole('button',{name:'ยกเลิก',exact:true}).click();await p.waitForFunction(()=>localDecision===false);
    await p.evaluate(()=>{localDecision=null;swyConfirm({title:'ยืนยันอย่างชัดเจน'}).then(value=>localDecision=value);});await p.getByRole('alertdialog').getByRole('button',{name:'ยืนยัน',exact:true}).click();await p.waitForFunction(()=>localDecision===true);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Loading resilience: auth infrastructure errors retain the visible product data and session',async()=>{
    const p=await pageFor('Master_Products.html');const before=await p.locator('#productBody').innerText();
    await p.evaluate(()=>{window.transientResult=null;const old=respond;respond=(fn,args,m)=>fn==='getAllProducts'?{success:false,code:'AUTH_UNAVAILABLE',retryable:true,retryAfterMs:2000,message:'ระบบตรวจบัญชีไม่พร้อมชั่วคราว'}:old(fn,args,m);syyCallApiRaw('getAllProducts',[],()=>{throw Error('Unexpected success');},e=>transientResult=e);});
    await p.waitForFunction(()=>transientResult!==null);assert.equal(await p.evaluate(()=>transientResult.code),'AUTH_UNAVAILABLE');assert.equal(await p.evaluate(()=>transientResult.retryAfterMs),2000);assert.equal(await p.locator('#syySessionExpired').count(),0);assert.equal(await p.locator('#productBody').innerText(),before);assert.equal(await p.evaluate(()=>AUTH_TOKEN),'test-token');assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Loading resilience: fallback dialog traps focus above an editor and session expiry cancels it safely',async()=>{
    const p=await pageFor('Master_Products.html');await p.evaluate(()=>{delete window.Swal;openModal('productModal');window.editorDecision=null;swyConfirm({title:'ยืนยันในฟอร์มแก้ไข'}).then(v=>editorDecision=v);});
    const box=p.locator('.syy-dialog-fallback');await box.waitFor({state:'visible'});assert.equal(await p.evaluate(()=>document.activeElement.textContent),'ยกเลิก');await p.keyboard.press('Tab');assert.equal(await p.evaluate(()=>document.activeElement.textContent),'ยืนยัน');await p.keyboard.press('Tab');assert.equal(await p.evaluate(()=>document.activeElement.textContent),'ยกเลิก');
    await p.evaluate(()=>syyShowSessionExpired());await p.waitForFunction(()=>editorDecision===false);assert.equal(await box.count(),0);assert.equal(await p.locator('#syySessionExpired').count(),1);assert.equal(await p.evaluate(()=>document.activeElement.textContent),'เข้าสู่ระบบใหม่');await p.keyboard.press('Tab');assert.equal(await p.evaluate(()=>document.activeElement.textContent),'เข้าสู่ระบบใหม่');assert.equal(await p.evaluate(()=>apiCalls.some(x=>/^(save|delete|issue)/.test(x.fn))),false);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Loading resilience: the bounded read queue prioritizes foreground work and leaves writes unchanged',async()=>{
    const p=await pageFor('Master_Brands.html');
    await p.evaluate(()=>{window.dispatched=[];window.completeQueue={};google.script.run={withSuccessHandler(ok){return {withFailureHandler(fail){return {apiGateway(token,fn){dispatched.push(fn);completeQueue[fn]=()=>ok([]);}};}};}};
      ['getA','getB','getC'].forEach(fn=>syyCallApiRaw(fn,[],()=>{},()=>{}));syyCallApiRaw('getBackground',[],()=>{},()=>{},null,{background:true});syyCallApiRaw('getForeground',[],()=>{},()=>{});syyCallApiRaw('saveBrand',[],()=>{},()=>{});
    });
    assert.deepEqual(await p.evaluate(()=>dispatched),['getA','getB','getC','saveBrand']);assert.equal(await p.evaluate(()=>syyReadCoordinator().active),3);
    await p.evaluate(()=>completeQueue.getA());assert.equal(await p.evaluate(()=>dispatched.at(-1)),'getForeground');
    await p.evaluate(()=>{completeQueue.getB();completeQueue.getC();completeQueue.getForeground();completeQueue.getBackground();completeQueue.saveBrand();});assert.equal(await p.evaluate(()=>syyReadCoordinator().active),0);assert.equal(await p.evaluate(()=>syyReadCoordinator().queue.length),0);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Loading resilience: no routed page needs parser-blocking remote scripts or imported fonts',async()=>{
    for(const file of ['index.html','Master_Products.html','Master_Brands.html','Master_Cars.html','Master_Categories.html','Master_Customers.html','Master_Vendors.html','Master_Zones.html','StockIssue.html','Quotation.html','Purchase_Orders.html','Master_Tax_Invoice.html','Profile.html','Manage_Users.html','login.html']){
      const p=await pageFor(file);assert.equal(await p.locator('script[src]').count(),0,file);assert.equal(await p.evaluate(()=>Array.from(document.querySelectorAll('style')).some(el=>el.textContent.includes('@import'))),false,file);assert.deepEqual(p.errors,[],file);await p.close();
    }
  });
  await check('Loading resilience: deferred Excel loads once, while blocked PDF and QR tools recover without writes',async()=>{
    const po=await pageFor('Purchase_Orders.html');let libraries=0;
    const excelFixture='window.testExcelFiles=[];window.XLSX={utils:{aoa_to_sheet:()=>({}),book_new:()=>({}),book_append_sheet:()=>{}},writeFile:(book,name)=>testExcelFiles.push(name)};';
    const excelDigest='sha384-'+require('node:crypto').createHash('sha384').update(excelFixture).digest('base64');
    await po.evaluate(digest=>{const append=document.head.appendChild;document.head.appendChild=function(node){if(node.dataset?.syyLibrary==='xlsx')node.integrity=digest;return append.call(this,node);};},excelDigest);
    await po.route('https://cdn.sheetjs.com/xlsx-*/package/dist/xlsx.full.min.js',async route=>{libraries++;await route.fulfill({contentType:'application/javascript',headers:{'access-control-allow-origin':'*'},body:excelFixture});});
    await po.evaluate(()=>{const order={poId:'PO-LOCAL',items:[],totalAmount:0};exportOrderToExcel(order);exportOrderToExcel(order);});await po.waitForFunction(()=>typeof testExcelFiles!=='undefined'&&testExcelFiles.length===1&&!poExcelBusy);assert.equal(libraries,1);assert.equal(await po.evaluate(()=>apiCalls.some(x=>/^(save|delete|issue)/.test(x.fn))),false);assert.deepEqual(po.errors,[]);await po.close();
    const invoice=await pageFor('Master_Tax_Invoice.html');await invoice.evaluate(()=>{openViewModal('TX1');downloadInvoiceFile();});await invoice.waitForFunction(()=>!invoicePdfBusy&&alerts.some(x=>x.title==='ไม่สามารถโหลดตัวสร้าง PDF ได้'));assert.equal(await invoice.locator('#viewModal .btn-ghost[onclick="downloadInvoiceFile()"]').isDisabled(),false);assert.equal(await invoice.evaluate(()=>apiCalls.some(x=>/^(save|delete|issue)/.test(x.fn))),false);assert.deepEqual(invoice.errors,[]);await invoice.close();
    const profile=await pageFor('Profile.html','admin');await profile.evaluate(()=>renderQrCode('otpauth://totp/local-fixture?secret=FIXTUREONLY'));await profile.waitForFunction(()=>document.getElementById('qrCanvasHolder').textContent.includes('กรุณาใช้รหัสด้านล่าง'));assert.equal(await profile.evaluate(()=>apiCalls.some(x=>/^(save|delete|issue|authStartTotp)/.test(x.fn))),false);assert.deepEqual(profile.errors,[]);await profile.close();
  });
  await check('Loading resilience: expired queued reads never dispatch and timed-out transports retain capacity until their actual reply',async()=>{
    const p=await pageFor('Master_Brands.html');await p.clock.install();
    await p.evaluate(()=>{window.dispatchNames=[];window.queueReplies={};window.queueFailures=[];window.queueValues=[];
      google.script.run={withSuccessHandler(ok){return {withFailureHandler(fail){return {apiGateway(token,fn){dispatchNames.push(fn);queueReplies[fn]=()=>ok([fn]);}};}};}};
      ['getHeld1','getHeld2','getHeld3','getExpiredQueue'].forEach(fn=>syyCallApiRaw(fn,[],value=>queueValues.push(value),e=>queueFailures.push(fn)));
    });
    await p.clock.fastForward(45001);assert.equal(await p.evaluate(()=>syyReadCoordinator().active),3);assert.equal(await p.evaluate(()=>dispatchNames.includes('getExpiredQueue')),false);assert.equal(await p.evaluate(()=>queueFailures.length),4);
    await p.evaluate(()=>{syyCallApiRaw('getExplicitRetry',[],v=>queueValues.push(v),e=>queueFailures.push('retry'));queueReplies.getHeld1();queueReplies.getExplicitRetry();queueReplies.getHeld2();queueReplies.getHeld3();});
    assert.deepEqual(await p.evaluate(()=>queueValues),[['getExplicitRetry']]);assert.equal(await p.evaluate(()=>syyReadCoordinator().queue.length),0);await p.clock.resume();assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Loading resilience: superseded queued criteria are discarded before issuing an RPC',async()=>{
    const p=await pageFor('Master_Brands.html');await p.evaluate(()=>{window.sentReads=[];window.readReleases={};window.currentCriteria=1;window.skippedRead=null;
      google.script.run={withSuccessHandler(ok){return {withFailureHandler(fail){return {apiGateway(token,fn){sentReads.push(fn);readReleases[fn]=()=>ok([]);}};}};}};
      ['getHoldA','getHoldB','getHoldC'].forEach(fn=>syyCallApiRaw(fn,[],()=>{},()=>{}));
      syyCallApiRaw('getObsolete',[],()=>{},e=>skippedRead=e,null,{mayRun:()=>currentCriteria===1});currentCriteria=2;readReleases.getHoldA();
    });assert.equal(await p.evaluate(()=>sentReads.includes('getObsolete')),false);assert.equal(await p.evaluate(()=>skippedRead.code),'READ_SUPERSEDED');await p.evaluate(()=>{readReleases.getHoldB();readReleases.getHoldC();});assert.equal(await p.evaluate(()=>syyReadCoordinator().active),0);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('SweetAlert confirmations have no generated dropdown, retain native input and draft decisions',async()=>{
    const p=await pageFor('Quotation.html');await p.evaluate(()=>{
      const box=document.createElement('div');box.className='swal2-container';box.innerHTML='<select class="swal2-select" style="display:none"><option value="">เลือก...</option></select><button>ทำร่างต่อ</button>';document.body.appendChild(box);
    });await p.waitForTimeout(30);
    assert.equal(await p.locator('.swal2-container .syy-select').count(),0);
    assert.equal(await p.locator('.swal2-select').isVisible(),false);
    await p.evaluate(()=>{const sel=document.querySelector('.swal2-select');sel.style.display='block';sel.innerHTML='<option value="yes">เลือกจริง</option>';SYYSelect.init(document);});
    assert.equal(await p.locator('.swal2-container .syy-select').count(),0);await p.selectOption('.swal2-select','yes');assert.equal(await p.locator('.swal2-select').inputValue(),'yes');
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Stock buttons share color; arrow navigation retains rows and scrolls selection inside the list',async()=>{
    const p=await pageFor('StockIssue.html');await p.evaluate(()=>{products=Array.from({length:80},(_,i)=>({...fixtureProduct,productCode:'P'+String(i).padStart(3,'0'),productName:'อะไหล่ '+i+' ชื่อสินค้ายาวสำหรับทดสอบ',currentStock:i===79?0:10}));renderResults();window.firstResult=document.querySelector('.res-row');window.readsBefore=apiCalls.length;});
    const colors=await p.locator('.btn-add:not(.is-disabled)').evaluateAll(xs=>xs.map(x=>getComputedStyle(x).backgroundColor));assert.equal(new Set(colors).size,1);
    await p.evaluate(()=>{for(let i=0;i<50;i++)moveSel(1);});
    assert.equal(await p.evaluate(()=>document.querySelector('.res-row')===firstResult),true);
    const geometry=await p.evaluate(()=>{const list=document.getElementById('resultList').getBoundingClientRect(),row=document.querySelector('.res-row.sel').getBoundingClientRect();return {top:row.top-list.top,bottom:list.bottom-row.bottom,scroll:document.getElementById('resultList').scrollTop};});
    assert(geometry.scroll>0);assert(geometry.top>=7&&geometry.bottom>=7,JSON.stringify(geometry));
    await p.evaluate(()=>moveSel(-50));assert.equal(await p.evaluate(()=>selIdx),0);assert.equal(await p.evaluate(()=>apiCalls.length),await p.evaluate(()=>readsBefore));
    await p.screenshot({path:path.join(output,'stock-layout-desktop.png')});
    for(const width of [390,320]){await p.setViewportSize({width,height:844});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'stock '+width);await p.screenshot({path:path.join(output,'stock-layout-'+width+'.png')});}
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Pages center stable widths by information density, with separated sticky headers and contained mobile scroll',async()=>{
    for(const file of ['Master_Brands.html','Master_Categories.html','Master_Cars.html','Master_Zones.html','Master_Vendors.html','Master_Customers.html','StockIssue.html','Quotation.html','Master_Tax_Invoice.html','Purchase_Orders.html','Master_Products.html','Manage_Users.html']) {
      const p=await pageFor(file);await p.setViewportSize({width:1920,height:1080});
      const frame=await p.locator('.page,.app-container,body>.page-body').count();if(frame){const b=await p.locator('.page,.app-container,body>.page-body').first().boundingBox();const expected=await p.evaluate(()=>Number.parseFloat(getComputedStyle(document.body).getPropertyValue('--syy-content-width')));assert(Math.abs(b.width-expected)<2,file+' content width '+JSON.stringify(b));assert(Math.abs(b.x-(1920-b.width)/2)<2,file+' centered frame');}
      for(const table of await p.locator('table.table-compact').all()){const widths=await table.evaluate(t=>[t.getBoundingClientRect().width,t.parentElement.clientWidth]);assert(Math.abs(widths[0]-widths[1])<3,file+' compact table');}
      await p.setViewportSize({width:320,height:844});const overflow=await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);if(!overflow)console.log('OVERFLOW '+file,await p.evaluate(()=>Array.from(document.body.querySelectorAll('*')).filter(x=>{const r=x.getBoundingClientRect();return r.right>innerWidth+1&&r.width>0&&!x.closest('.table-wrap,.table-container,.modal-overlay');}).slice(0,12).map(x=>({tag:x.tagName,id:x.id,class:x.className,right:x.getBoundingClientRect().right,width:x.getBoundingClientRect().width}))));assert.equal(overflow,true,file+' mobile');assert.deepEqual(p.errors,[]);await p.close();
    }
    const p=await pageFor('Master_Brands.html');await p.evaluate(()=>{cache=Array.from({length:100},(_,i)=>({id:'B'+i,Name:'แบรนด์ '+i}));renderRows();});await p.waitForTimeout(30);
    const type=await p.evaluate(()=>({body:getComputedStyle(document.body).fontSize,font:getComputedStyle(document.body).fontFamily,table:getComputedStyle(document.querySelector('table')).fontSize,title:getComputedStyle(document.querySelector('.crumb b')).fontSize}));assert.equal(type.body,'16px');assert.match(type.font,/Noto Sans Thai/);assert.equal(type.table,'14px');assert.equal(type.title,'17px');
    await p.evaluate(()=>{document.querySelector('.table-wrap').scrollTop=400;});
    const sticky=await p.evaluate(()=>{const head=document.querySelector('thead th').getBoundingClientRect(),box=document.querySelector('.table-wrap').getBoundingClientRect();return {gap:box.top-document.querySelector('.page-head').getBoundingClientRect().bottom,top:head.top-box.top};});assert(sticky.gap>=8);assert(Math.abs(sticky.top)<2);
    await p.screenshot({path:path.join(output,'brands-layout-desktop.png')});assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Small master lists keep aligned centered frames at 100 percent zoom, even after filtering or long names',async()=>{
    for(const file of ['Master_Brands.html','Master_Categories.html']){
      const p=await pageFor(file);await p.evaluate(()=>{const examples=['HONDA','Exedy','Volvo','ISUZU','FORD','MITSUBISHI','Nissan'];cache=Array.from({length:140},(_,i)=>({id:'B'+String(i).padStart(4,'0'),Name:i<examples.length?examples[i]:i===139?'ชื่อยาว '.repeat(25):'แบรนด์ '+i}));renderRows();});
      for(const width of [1498,1920,2557]){await p.setViewportSize({width,height:938});
        const bounds=await p.evaluate(()=>{const selectors=['.page-head','#syyDataStatus','.page-body','.page-body>.card'];return selectors.map(s=>{const r=document.querySelector(s).getBoundingClientRect();return {x:r.x,width:r.width};});});
        assert(bounds.every(b=>Math.abs(b.width-880)<2),file+JSON.stringify(bounds));assert(bounds.every(b=>Math.abs(b.x-(width-880)/2)<2));
        assert.equal(await p.evaluate(()=>document.querySelector('table').scrollWidth<=document.querySelector('.table-wrap').clientWidth+1),true);
        const before=bounds[0];await p.locator('#searchInput').fill('HONDA');await p.waitForTimeout(300);assert.equal(await p.locator('#tbodyMain tr').count(),1);const after=await p.locator('.page-head').boundingBox();assert(Math.abs(after.x-before.x)<1&&Math.abs(after.width-before.width)<1);await p.locator('#searchInput').fill('');await p.waitForTimeout(300);
        if(width===1498)await p.screenshot({path:path.join(output,file.replace('.html','')+'-balanced-1498.png')});
      }
      await p.evaluate(()=>{document.querySelector('.table-wrap').scrollTop=400;});const sticky=await p.evaluate(()=>{const box=document.querySelector('.table-wrap').getBoundingClientRect(),head=document.querySelector('thead th').getBoundingClientRect();return head.top-box.top;});assert(Math.abs(sticky)<2);
      for(const width of [390,320]){await p.setViewportSize({width,height:844});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
        assert.equal(await p.evaluate(()=>document.querySelector('table').scrollWidth<=document.querySelector('.table-wrap').clientWidth+1),true);
        const columns=await p.evaluate(()=>{const name=document.querySelector('tbody td:nth-child(3)').getBoundingClientRect(),actions=document.querySelector('tbody td:last-child').getBoundingClientRect();return {nameWidth:name.width,nameRight:name.right,actionsLeft:actions.left};});assert(columns.nameWidth>=60&&columns.nameRight<=columns.actionsLeft+1,file+' at '+width+': '+JSON.stringify(columns));
        assert.equal(await p.evaluate(()=>Array.from(document.querySelectorAll('th.xlf-th')).every(th=>{const label=th.querySelector('.xlf-th-label').getBoundingClientRect(),button=th.querySelector('.xlf-th-btn').getBoundingClientRect();return label.bottom<=button.top&&button.width>=44&&button.height>=44;})),true);
        for(const scrollLeft of [0,100]){await p.evaluate(left=>document.querySelector('.table-wrap').scrollLeft=left,scrollLeft);const positions=await p.evaluate(()=>{const head=document.querySelector('thead th:last-child').getBoundingClientRect(),cell=document.querySelector('tbody td.col-sticky-right').getBoundingClientRect(),wrap=document.querySelector('.table-wrap').getBoundingClientRect();return {head:head.right,cell:cell.right,left:cell.left,min:wrap.left,max:wrap.right};});assert(Math.abs(positions.head-positions.cell)<2,JSON.stringify(positions));assert(positions.left>=positions.min&&positions.cell<=positions.max+1);}
        await p.evaluate(()=>{document.querySelector('.table-wrap').scrollTop=0;document.querySelector('.table-wrap').scrollLeft=0;document.activeElement.blur();});await p.screenshot({path:path.join(output,file.replace('.html','')+'-balanced-'+width+'.png')});}
      // Older templates with no layout attribute are identified by their four-column master table.
      await p.evaluate(()=>{delete document.body.dataset.syyLayout;document.body.classList.remove('syy-compact-list');syyUpgradeIcons(document);renderHead();});await p.waitForFunction(()=>document.body.dataset.syyLayout==='compact'&&document.body.classList.contains('syy-compact-list'));
      assert.deepEqual(p.errors,[]);await p.close();
    }
  });
  await check('Shell/child master pages expose only the child heading and freshness, then restore dashboard chrome',async()=>{
    const p=await pageFor('index.html');for(const name of ['brands','categories']){
      await p.evaluate(name=>switchPage(name),name);const frame=p.frameLocator('#iframe-'+name);await frame.locator('.page-head').waitFor();await frame.locator('#syyDataStatus').waitFor();
      assert.equal(await p.locator('.main>.page-head').isVisible(),false);assert.equal(await p.locator('.main>#syyDataStatus').isVisible(),false);assert.equal(await p.locator('.main>.page-head').getAttribute('hidden'),'');
      assert.equal(await frame.locator('.page-head').isVisible(),true);assert.equal(await frame.locator('#syyDataStatus').isVisible(),true);
      const data=await frame.locator('.page-body>.card').boundingBox();assert(data.width<=881);
      if(name==='brands')await p.screenshot({path:path.join(output,'brands-balanced-shell.png')});
    }
    await p.evaluate(()=>switchPage('home'));assert.equal(await p.locator('.main>.page-head').isVisible(),true);assert.equal(await p.locator('.main>#syyDataStatus').isVisible(),true);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Backup overview separates Full/deltas, reports actual schedule state and installs only after an admin click',async()=>{
    const p=await pageFor('index.html','admin');await p.evaluate(()=>{const respondBefore=respond;window.backupInstalled=false;respond=function(fn,args){if(fn==='getBackupOverview')return {schedule:{enabled:backupInstalled},files:[{id:'test',kind:'incremental',date:'2026-10-13T15:00:00Z',sizeKB:12,written:2,deleted:1,url:'https://drive.google.com/drive/folders/test'}]};if(fn==='setupBackupSchedule'){backupInstalled=true;return {success:true};}return respondBefore(fn,args);};openBackup();});
    await p.waitForFunction(()=>document.getElementById('backupScheduleStatus').textContent.includes('ยังไม่ได้'));assert.equal(await p.evaluate(()=>apiCalls.some(x=>x.fn==='backupNow'||x.fn==='setupBackupSchedule')),false);assert((await p.locator('#backupList').innerText()).includes('Incremental'));assert((await p.locator('#backupList').innerText()).includes('ลบ 1'));
    await p.screenshot({path:path.join(output,'backup-desktop.png')});
    await p.evaluate(()=>{apiHold='setupBackupSchedule';document.getElementById('btnBackupSchedule').click();document.getElementById('btnBackupSchedule').click();});assert.equal(await p.locator('#btnBackupSchedule').isDisabled(),true);assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='setupBackupSchedule').length),1);await p.evaluate(()=>{apiHold='';apiPending.shift()();});await p.waitForFunction(()=>document.getElementById('backupScheduleStatus').textContent.includes('เปิดใช้งาน'));assert.equal(await p.locator('#btnBackupSchedule').isDisabled(),false);
    await p.setViewportSize({width:320,height:844});assert.equal(await p.evaluate(()=>document.getElementById('backupModal').getBoundingClientRect().right<=innerWidth),true);assert((await p.locator('#backupModal').innerText()).includes('ไม่คัดลอกไฟล์รูป'));
    await p.screenshot({path:path.join(output,'backup-mobile.png')});
    await p.evaluate(()=>{apiFailure='getBackupOverview';loadBackupList();});await p.waitForFunction(()=>document.getElementById('backupScheduleStatus').textContent.includes('ไม่สำเร็จ'));assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='backupNow').length),0);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Viewer opens Products on desktop/mobile and reads details without edit, delete or draft controls',async()=>{
    const shell=await pageFor('index.html','viewer');assert.equal(await shell.locator('#menu-products').count(),1);
    await shell.locator('#menu-products').click();assert.equal(await shell.locator('.main>.page-head').isVisible(),false);
    assert.equal(await shell.locator('#productsForm').isVisible(),true);
    const childView=shell.frameLocator('#iframe-products');await childView.locator('#productBody .view').waitFor({state:'visible'});
    const child=shell.frames().find(f=>f.url().includes('page=products'));assert.equal(await child.evaluate(()=>PRODUCT_ROLE),'viewer');
    assert.equal(await childView.locator('#productReadOnlyLabel').isVisible(),true);assert.equal(await childView.locator('#btnAddProduct').isVisible(),false);
    assert.equal(await childView.locator('#productBody .edit,#productBody .del').count(),0);
    assert.equal(await child.evaluate(()=>apiCalls.filter(x=>x.fn==='getAllProducts').length),1);
    await childView.locator('#productBody .view').click();assert.equal(await childView.locator('#viewProductName').innerText(),'Test Part');await child.evaluate(()=>closeModal('viewProductModal'));
    for(const width of [1365,800,390,320]){await shell.setViewportSize({width,height:844});assert.equal(await childView.locator('#productBody .view').isVisible(),true);const bounds=await shell.locator('#iframe-products').boundingBox();assert(bounds.width>200&&bounds.height>200,'Viewer frame must have usable dimensions');if(width<=800){assert.equal(await shell.locator('#mobile-products').isDisabled(),false);assert.equal(await shell.locator('#mobile-stockissue').isDisabled(),true);assert.equal(await shell.locator('#mobileNav').isVisible(),true);}}
    assert.deepEqual(await child.evaluate(()=>apiCalls.filter(x=>/save|delete|commit|upload/i.test(x.fn))),[]);assert.deepEqual(shell.errors,[]);
    await shell.evaluate(()=>switchPage('home'));assert.equal(await shell.locator('.main>.page-head').isVisible(),true);assert.deepEqual(shell.errors,[]);await shell.close();
    const p=await pageFor('Master_Products.html','viewer');
    assert.equal(await p.locator('#btnAddProduct').isVisible(),false);assert.equal(await p.locator('#productReadOnlyLabel').isVisible(),true);
    assert.equal(await p.locator('#productBody .edit,#productBody .del').count(),0);assert.equal(await p.locator('#productBody .view').count(),1);
    await p.locator('#productBody .view').click();assert.equal(await p.locator('#viewProductModal').isVisible(),true);assert.equal(await p.locator('#viewProductName').innerText(),'Test Part');
    await p.keyboard.press('Escape');await p.evaluate(()=>{openAddModal();openEditModal('P1');editingDocId='P1';handleSubmit({preventDefault(){}});generateBarcodeInForm();confirmDeleteModal('P1');targetDeleteDocId='P1';execDeleteProduct();pickProductImage(0);stageProductImageNow('x','x',0);deleteProductImageNow(0);setPrimaryProductImageNow(0);moveProductImageNow(0,1);});
    assert.equal(await p.locator('#productModal').isVisible(),false);assert.equal(await p.evaluate(()=>apiCalls.some(x=>/save|delete|commit|upload|generate|move|setPrimary/i.test(x.fn))),false);
    await p.locator('#tableSearchInput').fill('missing');assert.equal(await p.locator('#productBody').getByRole('button',{name:'+ เพิ่มสินค้า',exact:true}).count(),0);
    await p.evaluate(()=>{productsCache=[];filterAndRenderTable();});assert.equal(await p.locator('#productBody').getByRole('button',{name:'+ เพิ่มสินค้า',exact:true}).count(),0);
    assert.deepEqual(p.errors,[]);await p.close();
    for(const [role,canEdit,canDelete] of [['staff',true,false],['admin',true,true]]){const q=await pageFor('Master_Products.html',role);assert.equal(await q.locator('#btnAddProduct').isVisible(),canEdit);assert.equal(await q.locator('#productBody .edit').count(),1);assert.equal(await q.locator('#productBody .del').count(),canDelete?1:0);await q.locator('#productBody .edit').click();await q.locator('#productModal.active').waitFor();assert.equal(await q.locator('#productModal').isVisible(),true);assert.deepEqual(q.errors,[]);await q.close();}
  });
  await check('Stock history searches and opens a whole transaction, caches details, and preserves basket and read-only behavior',async()=>{
    const p=await pageFor('StockIssue.html');await p.evaluate(()=>{
      addToBasket('P1');
      const line={id:'SI-test-1',docNo:'SI-test',type:'OUT',productCode:'P1',productName:'อะไหล่',qty:2,stockBefore:10,stockAfter:8,unitPrice:150,hasUnitPrice:true,reason:'ขายหน้าร้าน',refNo:'INV1',quoteId:'QT1',note:'หมายเหตุ',user:'Staff',timestamp:'2026-10-12T01:00:00Z'};
      fixtureMovements=[line];fixtureMovementDetails['SI-test']={docNo:'SI-test',complete:true,movements:[line,{...line,id:'SI-test-2',productCode:'P2',productName:'สินค้าบรรทัดที่ไม่อยู่ในประวัติหน้าแรก',qty:1,unitPrice:0}]};switchTab('history');
    });await p.waitForTimeout(30);assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getStockMovementDetail').length),0);
    await p.locator('#mvSearchInput').fill('SI-test');assert.equal(await p.locator('#mvBody tr').count(),1);await p.locator('#mvBody .movement-link').click();await p.waitForTimeout(30);
    const detail=p.locator('#movementDetailBody');assert.match(await detail.innerText(),/สินค้าบรรทัดที่ไม่อยู่/);assert.match(await detail.innerText(),/QT1/);assert.match(await detail.innerText(),/2 บรรทัด \/ 3 ชิ้น/);assert.match(await detail.innerText(),/300\.00/);
    assert.equal(await detail.locator('input,select,textarea').count(),0);assert.equal(await p.evaluate(()=>basket.length),1);
    await p.keyboard.press('F4');assert.equal(await p.evaluate(()=>apiCalls.some(x=>x.fn==='issueStock')),false);assert.equal(await p.evaluate(()=>alerts.length),0);
    for(const width of [1920,1365,800,390,320]){await p.setViewportSize({width,height:950});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);const b=await p.locator('#movementDetailModal .modal-box').boundingBox();assert(b.x>=0&&b.x+b.width<=width+1);}
    await p.screenshot({path:path.join(output,'stock-detail-mobile.png')});await p.setViewportSize({width:1365,height:950});await p.screenshot({path:path.join(output,'stock-detail-desktop.png')});
    await p.keyboard.press('Escape');await p.locator('#mvBody .movement-link').click();await p.waitForTimeout(20);assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getStockMovementDetail').length),1);
    await p.evaluate(()=>loadMovements());await p.waitForTimeout(25);await p.locator('#mvBody .movement-link').click();await p.waitForTimeout(25);assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getStockMovementDetail').length),2);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('History handles legacy data, injection, incomplete results, failed reads and out-of-order responses',async()=>{
    const p=await pageFor('StockIssue.html');await p.evaluate(()=>{
      const a={id:'A',docNo:'SI-A',type:'IN',productCode:'P1',productName:'<img src=x onerror="window.injected=true">',qty:1,stockBefore:'',stockAfter:1,hasUnitPrice:false,note:'<script>window.injected=true</script>'};
      movements=[a,{...a,id:'B',docNo:'SI-B'},{...a,id:'old',docNo:''}];fixtureMovementDetails['SI-A']={docNo:'SI-A',movements:[a],complete:false};fixtureMovementDetails['SI-B']={docNo:'SI-B',movements:[{...a,id:'B',docNo:'SI-B'}],complete:true};document.getElementById('panelHistory').classList.add('active');document.getElementById('panelIssue').classList.remove('active');renderMovements();
      openMovementDetail('old');
    });assert.match(await p.locator('#movementDetailBody').innerText(),/เฉพาะบรรทัดที่เลือก/);assert.match(await p.locator('#movementDetailBody').innerText(),/ไม่ได้บันทึก/);assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getStockMovementDetail').length),0);
    await p.evaluate(()=>{apiHold='getStockMovementDetail';openMovementDetail('A');openMovementDetail('A');openMovementDetail('B');});assert.equal(await p.evaluate(()=>apiPending.length),2);
    await p.evaluate(()=>apiPending[1]());await p.waitForFunction(()=>!!movementDetailCache['SI-B']);assert.match(await p.locator('#movementDetailBody').innerText(),/SI-B/);
    await p.evaluate(()=>apiPending[0]());await p.waitForFunction(()=>!!movementDetailCache['SI-A']);assert.match(await p.locator('#movementDetailBody').innerText(),/SI-B/);
    await p.evaluate(()=>{apiHold='';openMovementDetail('A');});assert.match(await p.locator('#movementDetailBody').innerText(),/ข้อมูลที่แสดงยังไม่ครบ/);assert.equal(await p.locator('#movementDetailBody img,#movementDetailBody script').count(),0);assert.equal(await p.evaluate(()=>!!window.injected),false);
    await p.evaluate(()=>{movementDetailCache=Object.create(null);apiFailure='getStockMovementDetail';openMovementDetail('B');});const retry=p.locator('#movementDetailBody').getByRole('button',{name:'ลองอีกครั้ง'});await retry.waitFor();assert.match(await p.locator('#movementDetailBody').innerText(),/โหลดรายละเอียดไม่สำเร็จ/);
    await p.evaluate(()=>apiFailure='');await retry.click();await p.waitForFunction(()=>!!movementDetailCache['SI-B']);assert.match(await p.locator('#movementDetailBody').innerText(),/SI-B/);
    await p.evaluate(()=>{movementDetailCache=Object.create(null);apiHold='getStockMovementDetail';apiPending=[];openMovementDetail('A');loadMovements();apiPending[0]();});assert.equal(await p.locator('#movementDetailModal').isVisible(),false);assert.equal(await p.evaluate(()=>Object.keys(movementDetailCache).length),0);
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('History initially loads 50 rows, searches the full 1000-row scope and keeps detail access',async()=>{
    const p=await pageFor('StockIssue.html');await p.evaluate(()=>{fixtureMovements=Array.from({length:1200},(_,i)=>({id:'M'+i,docNo:'SI-'+i,type:i===799?'IN':'OUT',productName:i===799?'needle':'Part '+i,productCode:'P1',qty:1,timestamp:'2026-10-12T00:00:00Z',hasUnitPrice:true,unitPrice:10}));switchTab('history');});
    await p.waitForFunction(()=>mvPage.initialized&&!mvPage.busy);assert.equal(await p.evaluate(()=>movements.length),50);assert.equal(await p.locator('#mvBody .movement-link').count(),50);
    assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getStockMovementPage').length),1);
    await p.locator('#mvSearchInput').fill('needle');await p.waitForFunction(()=>mvPage.complete);assert.equal(await p.evaluate(()=>movements.length),1000);assert.equal(await p.locator('#mvBody .movement-link').count(),1);
    assert.match(await p.locator('#mvBody').innerText(),/SI-799/);assert.equal(await p.locator('#mvMore').isVisible(),false);
    await p.locator('#mvBody .movement-link').click();await p.waitForTimeout(30);assert.match(await p.locator('#movementDetailBody').innerText(),/SI-799/);
    await p.evaluate(()=>{closeMovementDetail();document.getElementById('mvSearchInput').value='';setMvFilter('IN',document.querySelector('[data-mv="IN"]'));});assert.equal(await p.locator('#mvBody .movement-link').count(),1);
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Partial history errors retain rows, disclose incomplete search and retry the same snapshot cursor',async()=>{
    const p=await pageFor('StockIssue.html');await p.evaluate(()=>{fixtureMovements=Array.from({length:250},(_,i)=>({id:'M'+i,docNo:'SI-'+i,type:'OUT',productName:i===220?'needle':'Part',qty:1,timestamp:'2026-10-12T00:00:00Z'}));switchTab('history');});await p.waitForFunction(()=>mvPage.initialized&&!mvPage.busy);
    await p.evaluate(()=>apiFailure='getStockMovementPage');await p.locator('#mvSearchInput').fill('needle');await p.waitForFunction(()=>!!mvPage.error);
    assert.equal(await p.evaluate(()=>movements.length),50);assert.equal(await p.evaluate(()=>mvPage.complete),false);assert.match(await p.locator('#mvPageStatus').innerText(),/ยังไม่ครบ/);assert.doesNotMatch(await p.locator('#mvBody').innerText(),/ไม่พบรายการที่ตรง/);
    await p.evaluate(()=>apiFailure='');await p.locator('#mvMore').click();await p.waitForFunction(()=>mvPage.complete);assert.match(await p.locator('#mvBody').innerText(),/SI-220/);
    const cursors=await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getStockMovementPage').map(x=>x.args[0].cursor));assert.deepEqual(cursors,['','50','50']);
    await p.setViewportSize({width:390,height:844});assert.equal(await p.locator('#mvPageStatus').isVisible(),true);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Refreshing history ignores a previous pending generation without coalescing it into the new view',async()=>{
    const p=await pageFor('StockIssue.html');await p.evaluate(()=>{apiHold='getStockMovementPage';apiPending=[];loadMovements();loadMovements();});assert.equal(await p.evaluate(()=>apiPending.length),2);
    await p.evaluate(()=>apiPending[0]());assert.equal(await p.evaluate(()=>mvPage.initialized),false);await p.evaluate(()=>apiPending[1]());assert.equal(await p.evaluate(()=>mvPage.initialized),true);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Dashboard drains all delta pages before updating data/watermark and keeps old state after a failed page',async()=>{
    const p=await pageFor('index.html');await p.evaluate(()=>{DASH.lastSync='old-watermark';DASH.lastFullLoad=Date.now();DASH.nextReconcile=Date.now()+300000;DASH.movements=[];window.deltaFail=true;const original=respond;respond=(fn,args)=>{if(fn!=='getDashboardDelta')return original(fn,args);var next=!!args[1].cursor;if(!next&&deltaFail)apiFailure='getDashboardDelta';return {success:true,movements:[{id:next?'B':'A',type:'OUT',productCode:'P1',timestamp:new Date().toISOString(),qty:1}],productStocks:[{productCode:'P1',currentStock:next?7:8,minStock:2,costPrice:100,sellingPrice:200}],poVendorMap:{},serverTime:'new-watermark',hasMore:!next,nextCursor:next?'':'next'};};dashRefreshDelta();});
    await p.waitForFunction(()=>!DASH.loading);assert.equal(await p.evaluate(()=>DASH.lastSync),'old-watermark');assert.equal(await p.evaluate(()=>DASH.movements.length),0);assert.equal(await p.evaluate(()=>DASH.products[0].currentStock),10);
    await p.evaluate(()=>{apiFailure='';deltaFail=false;dashRefreshDelta();});await p.waitForFunction(()=>!DASH.loading);assert.equal(await p.evaluate(()=>DASH.lastSync),'new-watermark');assert.equal(await p.evaluate(()=>DASH.movements.length),2);assert.equal(await p.evaluate(()=>DASH.products[0].currentStock),7);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('A manual refresh queued during a failed delta still runs once and bypasses the cached snapshot',async()=>{
    const p=await pageFor('index.html');await p.waitForFunction(()=>!DASH.loading);await p.evaluate(()=>{DASH.lastFullLoad=Date.now();DASH.nextReconcile=Date.now()+300000;apiHold='getDashboardDelta';apiPending=[];dashRefreshDelta();dashLoad(true);apiFailure='getDashboardDelta';apiPending[0]();});
    await p.waitForFunction(()=>!DASH.loading);assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getDashboardBootstrap').length),2);assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getDashboardBootstrap').at(-1).args[0].force),true);assert.equal(await p.evaluate(()=>DASH.reloadRequested),false);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Manual dashboard/PO refresh bypasses result snapshots and cached timestamps keep their original age',async()=>{
    const p=await pageFor('index.html');await p.evaluate(()=>{const original=respond;respond=(fn,args)=>{const r=original(fn,args);if(fn==='getDashboardBootstrap')r.snapshotLoadedAt=Date.now()-45000;return r;};dashLoad(true);});await p.waitForFunction(()=>!DASH.loading);assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getDashboardBootstrap').at(-1).args[0].force),true);assert(await p.evaluate(()=>Date.now()-DASH.lastFullLoad>=45000));assert.deepEqual(p.errors,[]);await p.close();
    const po=await pageFor('Purchase_Orders.html');await po.evaluate(()=>{const original=respond;respond=(fn,args)=>{const r=original(fn,args);if(fn==='getPurchaseOrderPageData')r.snapshotLoadedAt=Date.now()-45000;return r;};loadAll(true);});await po.waitForTimeout(50);assert.equal(await po.evaluate(()=>apiCalls.filter(x=>x.fn==='getPurchaseOrderPageData').at(-1).args[0].force),true);assert(await po.evaluate(()=>Date.now()-syyFreshState.lastLoaded>=45000));assert.deepEqual(po.errors,[]);await po.close();
  });
  await check('Brands and Categories keep saveMasterData operation through gateway',async()=>{
    for(const [file,collection] of [['Master_Brands.html','Master_Brands'],['Master_Categories.html','Master_Categories']]) {
      const p=await pageFor(file);await p.evaluate(()=>openAddModal());await p.locator('#fName').fill('New master');
      await p.evaluate(()=>handleSubmit({preventDefault(){}}));await p.waitForTimeout(40);
      const calls=await p.evaluate(()=>apiCalls.filter(call=>call.fn==='saveMasterData'));
      assert.equal(calls.length,1);assert.equal(calls[0].args[0],collection);assert.deepEqual(p.errors,[]);await p.close();
    }
  });
  await check('Quotation input keeps DOM, focus and decimal typing; totals/profit and master price',async()=>{
    const p=await pageFor('Quotation.html');
    assert(await p.locator('#panelList').isVisible());assert.equal(await p.locator('#quoteModal').isVisible(),false);
    assert.equal(await p.evaluate(()=>apiCalls.find(x=>x.fn==='getQuotationPageData').args[0]),'all');
    await p.getByRole('button',{name:'+ เพิ่มใบเสนอราคา',exact:true}).click();await p.evaluate(()=>addToBasket('P1'));
    const price=p.locator('#itemBasket .price-input');await price.focus();await price.press('Control+A');
    await p.evaluate(()=>window.originalPriceInput=document.querySelector('.price-input'));
    await price.pressSequentially('150.25');
    assert.equal(await price.inputValue(),'150.25');
    assert.equal(await p.evaluate(()=>document.activeElement===originalPriceInput&&document.querySelector('.price-input')===originalPriceInput),true);
    assert.equal(await p.evaluate(()=>basket[0].unitPrice),150.25);assert.equal(await p.evaluate(()=>products[0].sellingPrice),200);
    const qty=p.locator('.quote-qty');await qty.fill('2');
    assert.equal(await p.locator('#quoteDiscountMode').inputValue(),'no');
    assert.equal(await p.locator('#inpDiscPct').isVisible(),false);
    await p.selectOption('#quoteDiscountMode','yes');await p.locator('#inpDiscPct').fill('10');
    assert.deepEqual(await p.evaluate(()=>{const t=currentTotals();return [t.subtotal,t.vat,t.grandTotal,t.profit];}),[300.5,18.93,289.38,70.45]);
    const totals=await p.evaluate(()=>currentTotals());assert.equal(totals.marginPct,26);
    await p.screenshot({path:path.join(output,'quotation-desktop.png')});assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Quotation list defers catalog, retries the editor and preserves the chosen buyer without duplicate reads',async()=>{
    const p=await context.newPage(),errors=[];
    p.on('pageerror',e=>errors.push(e.message));
    await p.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{
      const original=window.respond;
      window.respond=(fn,args,metadata)=>{
        const data=original(fn,args,metadata);
        if(fn==='getQuotationPageData'&&args[1]?.deferSections){
          delete data.customers;delete data.products;
          data.quotations=[{id:'Q1',customerId:'C1',customerName:'Saved Buyer',grandTotal:214,
            quoteDate:'2026-10-31',quoteNo:'QT1',status:'ร่าง',items:[{productCode:'P1',productName:'Part',qty:1,unitPrice:200,costPrice:100}]}];
        }
        return data;
      };
    }));
    await p.goto('http://127.0.0.1:'+port+'/?file=Quotation.html&role=staff');
    await p.waitForFunction(()=>quotationBootstrapped&&syyDrafts.quotation?.ready);
    assert.equal(await p.evaluate(()=>quoteEditorReady),false);
    await p.evaluate(()=>{apiFailure='getQuotationPageData';});
    await p.click('[data-quote-action="edit"]');
    await p.waitForSelector('#quoteLoadError');
    await p.evaluate(()=>{apiFailure='';apiHold='getQuotationPageData';});
    await p.click('#quoteLoadError button');
    await p.waitForFunction(()=>apiPending.length===1);
    await p.evaluate(()=>{ensureQuoteEditor();apiHold='';apiPending.shift()();});
    await p.waitForFunction(()=>quoteEditorReady);
    assert.deepEqual(await p.evaluate(()=>[syyDraftDirty('quotation'),readQuoteForm().customerId,basket[0].stock]),[false,'C1',10]);
    await p.evaluate(()=>{closeQuotation(true);newQuotation(true);});
    assert.deepEqual(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getQuotationPageData').map(x=>!!x.args[1].editorOnly)),[false,true,true]);
    assert.deepEqual(errors,[]);await p.close();
  });
  await check('Quotation discount choice validates, previews without saving and resets before saving and printing',async()=>{
    const p=await pageFor('Quotation.html');
    await p.locator('#btnAddQuote').click();
    await p.evaluate(()=>{
      addToBasket('P1'); document.getElementById('selCustomer').value='C1';
      const old=window.respond;
      window.respond=(fn,args)=>fn==='saveQuotation'?{success:true,id:'QT1',quotation:{
        ...args[0],...currentTotals(),id:'QT1',quoteNo:'QT-NEW',customerName:'Saved Buyer',status:'ร่าง'
      }}:old(fn,args);
    });
    await p.selectOption('#quoteDiscountMode','yes');
    for(const raw of ['','0','-1','101']){
      await p.fill('#inpDiscPct',raw);await p.evaluate(()=>{previewQuoteDraft();saveQuotationNow();});
      assert.equal(await p.locator('#quoteView').isVisible(),false);
      assert.equal(await p.locator('#valGrand').innerText(),'—');
    }
    await p.fill('#inpDiscPct','10');await p.locator('#btnQuotePreview').click();
    assert.equal(await p.locator('#printArea .q-draft-mark').count(),1);
    const totals=p.locator('#printArea .print-totals-table');
    assert.match(await totals.textContent(),/ส่วนลด 10%20\.00.*12\.60.*192\.60/);
    assert.doesNotMatch(await p.locator('#printArea').textContent(),/ต้นทุน|กำไร/);
    assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='saveQuotation').length),0);
    await p.locator('#quoteBack').click();
    assert.equal(await p.locator('#inpDiscPct').inputValue(),'10');
    await p.selectOption('#quoteDiscountMode','no');
    assert(await p.locator('#inpDiscPct').isDisabled());
    await p.locator('#btnSavePrintQuote').click();
    await p.waitForSelector('#quoteView.active .a4-page');
    assert.equal(await p.locator('#printArea .q-draft-mark').count(),0);
    assert.doesNotMatch(await totals.textContent(),/ส่วนลด/);
    assert.match(await totals.textContent(),/14\.00.*214\.00/);
    assert.deepEqual(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='saveQuotation').map(x=>x.args[0].discPct)),[0]);
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Quotation copy has new identity and current customer, preserving discount and independent negotiated prices',async()=>{
    const p=await pageFor('Quotation.html');
    await p.evaluate(()=>{
      quotations=[{id:'QT1',quoteNo:'QT1',customerId:'C1',customerName:'Old Buyer',customerAddress:'Old location',
        status:'ร่าง',updateTime:'old',discPct:7.5,items:[{productCode:'P1',productName:'Part',unitPrice:150,costPrice:100,qty:1}]}];
      loadQuotationIntoBuild('QT1');
    });
    assert.equal(await p.locator('#quoteDiscountMode').inputValue(),'yes');
    assert.equal(await p.locator('#inpDiscPct').inputValue(),'7.5');
    assert.match(await p.locator('#quoteCustomerInfo').textContent(),/Old location/);
    await p.evaluate(()=>{closeQuotation(true);loadQuotationIntoBuild('QT1',true,true);});
    assert.match(await p.locator('#quoteCustomerInfo').textContent(),/Saved address/);
    assert.deepEqual(await p.evaluate(()=>[editingDocId,editingQuoteVersion,readQuoteForm().discPct,basket[0].unitPrice]),[null,'',7.5,150]);
    await p.locator('.price-reset').click();
    assert.deepEqual(await p.evaluate(()=>[basket[0].unitPrice,quotations[0].items[0].unitPrice]),[200,150]);
    await p.fill('.price-input','');await p.evaluate(()=>addToBasket('P1'));
    assert.equal(await p.locator('.price-input').inputValue(),'');
    assert.equal(await p.locator('#valGrand').innerText(),'—');
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Quotation on phone and laptop keeps the discount, actions and multi-page PDF within reach',async()=>{
    const p=await pageFor('Quotation.html');
    await p.locator('#btnAddQuote').click();
    await p.evaluate(()=>{
      document.getElementById('selCustomer').value='C1';
      addToBasket('P1');toggleQuoteExtra(true);
      document.getElementById('quoteCosts').open=true;
    });
    await p.selectOption('#quoteDiscountMode','yes');await p.fill('#inpDiscPct','70');
    for(const [width,height] of [[1365,768],[1024,768],[800,900],[390,844],[320,680]]){
      await p.setViewportSize({width,height});
      const clipped=await p.evaluate(()=>Array.from(document.querySelectorAll(
        '#quoteModal .modal-body,#quoteModal .modal-footer,.q-catalog,.q-basket,#itemBasket,.q-customer'
      )).filter(el=>el.scrollWidth>el.clientWidth+2).map(el=>[el.id||el.className,el.scrollWidth,el.clientWidth]));
      assert.deepEqual(clipped,[],width+'px '+JSON.stringify(clipped));
      await p.locator('#quoteDiscountMode').scrollIntoViewIfNeeded();
      assert(await p.locator('#btnSavePrintQuote').isVisible());
    }
    await p.evaluate(()=>{
      basket=Array.from({length:45},(_,i)=>({...basket[0],productCode:'Item'+i}));
      renderBasket();window.pdfTest={images:0,pages:1};
      window.jspdf={jsPDF:class{
        addPage(){pdfTest.pages++}addImage(){pdfTest.images++}save(name){pdfTest.name=name}
      }};
      window.html2canvas=async (el,options)=>{
        if(!pdfTest.images)await new Promise(done=>{window.resumeCapture=done;});
        return {width:794,height:1123,toDataURL(){return 'mock';}};
      };
    });
    await p.click('#btnQuotePreview');
    const pages=await p.locator('#printArea .a4-page').count();
    assert(pages>1);
    assert.equal(await p.locator('#printArea .q-draft-mark').count(),pages);
    await p.click('#quotePdf');await p.waitForFunction(()=>window.resumeCapture);
    await p.evaluate(()=>closeQuotePreview());
    assert(await p.locator('#quoteView').isVisible());assert(await p.locator('#quotePrint').isDisabled());
    await p.evaluate(()=>resumeCapture());await p.waitForFunction(()=>!quotePdfBusy);
    const pdf=await p.evaluate(()=>pdfTest);
    assert.equal(pdf.images,pages);assert.equal(pdf.pages,pages);assert.match(pdf.name,/ฉบับร่าง.*\.pdf$/);
    await p.keyboard.press('Escape');
    assert.equal(await p.locator('#quoteView').isVisible(),false);
    assert(await p.locator('#quoteModal').isVisible());assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Quotation continuous picker keeps the search and negotiated price while selecting or scanning more items',async()=>{
    const p=await pageFor('Quotation.html');
    await p.locator('#btnAddQuote').click();
    await p.evaluate(()=>{
      products=[
        {...fixtureProduct,productCode:'P1',productName:'Test Part A',barcode:'BC1',partNumber:'DUP'},
        {...fixtureProduct,productCode:'P2',productName:'Test Part B',barcode:'BC2',partNumber:'DUP'},
        {...fixtureProduct,productCode:'P3',productName:'Test Part C',barcode:'BC3',currentStock:0}
      ];
      renderResults();
    });
    const input=p.locator('#searchInput'),list=p.locator('#resultList');
    const calls=await p.evaluate(()=>apiCalls.length);
    await input.fill('DUP');
    await input.press('Enter');
    assert.equal(await p.evaluate(()=>basket.length),0);
    assert.match(await p.locator('#resultCount').innerText(),/พบหลายรายการ/);
    await input.press('ArrowDown');
    await input.press('Enter');
    assert.equal(await p.evaluate(()=>basket[0].productCode),'P2');
    assert.equal(await input.inputValue(),'DUP');
    assert.equal(await list.locator('.res-row').count(),2);
    assert.equal(await p.evaluate(()=>{const field=document.getElementById('searchInput');return document.activeElement===field&&field.selectionEnd===field.value.length&&field.selectionStart===0;}),true);
    await p.locator('#itemBasket .price-input').fill('150.25');
    await list.locator('[data-product-code="P1"] .btn-add-mini').click();
    assert.equal(await input.inputValue(),'DUP');
    await input.fill('BC3');
    await input.press('Enter');
    await input.fill('BC2');
    await input.press('Enter');
    assert.deepEqual(await p.evaluate(()=>basket.map(x=>[x.productCode,x.qty,x.unitPrice])),[['P2',2,150.25],['P1',1,200],['P3',1,200]]);
    assert.equal(await p.evaluate(()=>apiCalls.length),calls);
    assert.deepEqual(p.errors,[]);
    await p.close();
  });
  await check('Quotation continuous picker reveals 10,000 local results in batches without resetting scroll',async()=>{
    const p=await pageFor('Quotation.html');
    await p.locator('#btnAddQuote').click();
    await p.evaluate(()=>{
      products=Array.from({length:10000},(_,i)=>({...fixtureProduct,productCode:'Q'+i,productName:'Part '+String(i).padStart(5,'0')}));
      renderResults();
      window.firstQuoteResult=document.querySelector('#resultList .res-row');
    });
    const list=p.locator('#resultList'),input=p.locator('#searchInput');
    assert.equal(await list.locator('.res-row').count(),100);
    assert.equal(await p.evaluate(()=>results.length),10000);
    const calls=await p.evaluate(()=>apiCalls.length);
    await list.evaluate(el=>{el.scrollTop=el.scrollHeight;});
    await p.waitForFunction(()=>resultRenderedCount>=200);
    await p.evaluate(()=>{selIdx=resultRenderedCount-1;});
    await input.press('ArrowDown');
    assert(await p.evaluate(()=>resultRenderedCount>selIdx));
    const selection=await p.evaluate(()=>({code:results[selIdx].productCode,scroll:document.getElementById('resultList').scrollTop}));
    await input.press('Enter');
    assert.equal(await p.evaluate(()=>basket[0].productCode),selection.code);
    assert(await list.evaluate((el,scroll)=>el.firstElementChild===window.firstQuoteResult&&el.scrollTop>=scroll,selection.scroll));
    assert.equal(await p.evaluate(()=>apiCalls.length),calls);
    assert.deepEqual(p.errors,[]);
    await p.close();
  });
  await check('Quotation quick customer add/cancel preserves draft, uses single save and selects returned customer',async()=>{
    const p=await pageFor('Quotation.html');await p.locator('#btnAddQuote').click();await p.evaluate(()=>{addToBasket('P1');document.getElementById('inpNote').value='Draft note';openQuickAddCustomer();});
    await p.locator('#qcName').fill('Quick Buyer');await p.locator('#qcAddress').fill('Quick address');
    await p.evaluate(()=>apiHold='saveCustomer');await p.locator('#qcBtnSave').click();
    await p.evaluate(()=>submitQuickAddCustomer({preventDefault(){}}));
    assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='saveCustomer').length),1);
    await p.evaluate(()=>{apiHold='';apiPending.shift()();});
    assert.equal(await p.locator('#selCustomer').inputValue(),'C2');assert.equal(await p.locator('#inpNote').inputValue(),'Draft note');
    assert.equal(await p.evaluate(()=>basket.length),1);assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getCustomersFull').length),0);
    await p.evaluate(()=>{openQuickAddCustomer();closeQuickAddCustomer();});assert.equal(await p.evaluate(()=>basket[0].unitPrice),200);assert(await p.locator('#quoteModal').isVisible());
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Quotation validation stops empty price and zero quantity before write',async()=>{
    const p=await pageFor('Quotation.html');await p.locator('#btnAddQuote').click();await p.evaluate(()=>{addToBasket('P1');document.getElementById('selCustomer').value='C1';});
    await p.locator('.price-input').fill('');await p.evaluate(()=>saveQuotationNow());
    await p.locator('.price-input').fill('100');await p.locator('.quote-qty').fill('0');await p.evaluate(()=>saveQuotationNow());
    assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='saveQuotation').length),0);assert.equal(await p.evaluate(()=>alerts.length),2);await p.close();
  });
  await check('Quotation edit and preview preserve saved price and historical customer',async()=>{
    const p=await pageFor('Quotation.html');await p.evaluate(()=>{quotations=[{id:'QT1',quoteNo:'QT 1',customerId:'DELETED',customerName:'Historical Buyer',customerAddress:'Historical Address',customerTaxId:'1234567890123',quoteDate:'2026-10-11',status:'ร่าง',items:[{productCode:'P1',productName:'Part',qty:2,unitPrice:125,costPrice:100}]}];window.print=()=>{};loadQuotationIntoBuild('QT1');});
    assert.equal(await p.locator('.price-input').inputValue(),'125');await p.evaluate(()=>{setPrice('P1',250);printQuotation('QT1');});assert.equal(await p.locator('#printArea').isVisible(),true);assert.match(await p.locator('#printArea').textContent(),/Historical Buyer/);assert.match(await p.locator('#printArea').textContent(),/125\.00/);assert.equal(await p.evaluate(()=>basket[0].unitPrice),250);
    assert.match(await p.locator('#printArea').innerText(),/Historical Address/);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Invoice saves across years, refreshes list only and saved preview; prevents double submit',async()=>{
    const p=await pageFor('Master_Tax_Invoice.html');await p.evaluate(()=>{openEditModal('TX1');document.getElementById('modalInvoiceDate').value='11/10/2568';document.getElementById('modalBuyerBranch').value='สาขา 3';apiHold='saveTaxInvoice';handleSubmit();handleSubmit();});
    assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='saveTaxInvoice').length),1);
    await p.evaluate(()=>{apiHold='';apiPending.shift()();});await p.waitForTimeout(50);
    assert.equal(await p.evaluate(()=>currentPageYear),2568);assert.equal(await p.evaluate(()=>currentPrintInvoice.invoiceDate),'2025-10-11');
    assert.equal(await p.evaluate(()=>currentPrintInvoice.invoiceNo),'SYY 0001/10/69');assert.equal(await p.evaluate(()=>currentPrintInvoice.buyerBranch),'สาขา 3');
    assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getTaxInvoicePageData').length),1);
    assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getTaxInvoiceListData').length),1);
    assert.match(await p.locator('#dashStats').innerText(),/2568/);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Invoice write succeeds but refresh fails: preview survives and write is not retried',async()=>{
    const p=await pageFor('Master_Tax_Invoice.html');await p.waitForFunction(()=>invoicesCache.some(x=>x.id==='TX1'));await p.evaluate(()=>{openEditModal('TX1');document.getElementById('modalBuyerName').value='Saved Buyer';apiFailure='getTaxInvoiceListData';handleSubmit();});await p.waitForFunction(()=>currentPrintInvoice?.buyerName==='Saved Buyer');
    assert.equal(await p.evaluate(()=>currentPrintInvoice.buyerName),'Saved Buyer');
    assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='saveTaxInvoice').length),1);
    assert.match(await p.locator('#toastWrap').innerText(),/บันทึก.*เรียบร้อย/);assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getTaxInvoiceListData').length),0);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Invoice buyer branch defaults and actual legacy branch',async()=>{
    const p=await pageFor('Master_Tax_Invoice.html');await p.evaluate(()=>openAddModal());assert.equal(await p.locator('#modalBuyerBranch').inputValue(),'ไม่ระบุ');
    await p.evaluate(()=>{document.getElementById('modalCustomerSelect').value='C1';onCustomerSelect();});assert.equal(await p.locator('#modalBuyerBranch').inputValue(),'สาขา 2');
    await p.evaluate(()=>openQuickAddCustomer());assert.equal(await p.locator('#qcBranch').inputValue(),'');await p.close();
  });
  await check('Refresh API failure payload preserves invoice cache and calls failure callback',async()=>{
    const p=await pageFor('Master_Tax_Invoice.html');await p.evaluate(()=>{window.respond=()=>({success:false,message:'mock server failure'});loadAll(2569,null,()=>window.loadFailed=true);});await p.waitForTimeout(30);
    assert.equal(await p.evaluate(()=>window.loadFailed),true);assert.equal(await p.evaluate(()=>invoicesCache.length),1);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Quotation save across years closes the editor without preview or duplicate write',async()=>{
    const p=await pageFor('Quotation.html');await p.evaluate(()=>{
      currentPageYear=2569;newQuotation();addToBasket('P1');document.getElementById('selCustomer').value='C1';document.getElementById('inpQuoteDate').value='11/10/2568';
      const original=window.respond;window.respond=function(fn,args){
        if(fn==='saveQuotation')return {success:true,id:'QT2',quotation:{id:'QT2',quoteNo:'QT saved',customerId:'C1',customerName:'Snapshot Buyer',customerAddress:'Snapshot Address',quoteDate:args[0].quoteDate,status:'ร่าง',items:args[0].items}};
        if(fn==='getQuotationListData')return {success:false,message:'failed list'};
        return original(fn,args);
      };apiHold='saveQuotation';saveQuotationNow();saveQuotationNow();
    });
    assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='saveQuotation').length),1);
    await p.evaluate(()=>{apiHold='';apiPending.shift()();});await p.waitForTimeout(40);
    assert.equal(await p.locator('#quoteModal').isVisible(),false);assert.equal(await p.locator('#printArea').textContent(),'');assert(await p.locator('#panelList').isVisible());
    assert.equal(await p.evaluate(()=>apiCalls.find(x=>x.fn==='getQuotationListData').args[0]),2568);
    assert.match(await p.locator('#toastWrap').innerText(),/บันทึกแล้ว แต่โหลดปีใหม่ไม่สำเร็จ/);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Viewer has no quick-add controls and cannot open quick-add workflow',async()=>{
    for(const file of ['Quotation.html','Master_Tax_Invoice.html']){
      const p=await pageFor(file,'viewer');assert.equal(await p.locator('button[onclick="openQuickAddCustomer()"]',).count(),0);
      await p.evaluate(()=>openQuickAddCustomer());assert.equal(await p.locator('#quickCustomerModal.active').count(),0);await p.close();
    }
  });
  await check('Zone level form, legacy edit, search/filter and delta display',async()=>{
    const p=await pageFor('Master_Zones.html');await p.evaluate(()=>openAddModal());assert.equal(await p.locator('#fRackLevel').isDisabled(),true);
    await p.waitForTimeout(80);
    await p.locator('#fArea').fill('B');await p.locator('#fRackNo').fill('R2');assert.equal(await p.evaluate(()=>document.getElementById('fRackLevel').required),true);
    await p.selectOption('#fRackLevel','3',{force:true});await p.evaluate(()=>handleSubmit({preventDefault(){}}));await p.waitForTimeout(40);
    assert.match(await p.locator('#tbodyMain').innerText(),/R2/);assert.equal(await p.evaluate(()=>cache.find(x=>x.id==='Z2').Rack_Level),'3');
    await p.evaluate(()=>{openEditModal('Z1');});assert.equal(await p.evaluate(()=>document.getElementById('fRackLevel').required),false);
    await p.screenshot({path:path.join(output,'zone-legacy-desktop.png')});assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Product stock delta respects dirty stock input and baseline, zone labels propagate',async()=>{
    const p=await pageFor('Master_Products.html');await p.evaluate(()=>openEditModal('P1'));await p.locator('#productModal.active').waitFor();
    await p.evaluate(()=>applyStockDeltaToProductPage([{productCode:'P1',currentStock:8}]));assert.equal(await p.locator('#inp_currentStock').inputValue(),'8');
    await p.locator('#inp_currentStock').fill('12');await p.evaluate(()=>applyStockDeltaToProductPage([{productCode:'P1',currentStock:7}]));
    assert.equal(await p.locator('#inp_currentStock').inputValue(),'12');assert.equal(await p.evaluate(()=>document.getElementById('inp_currentStock').dataset.originalStock),'8');
    await p.evaluate(()=>applyMasterDeltaToProduct({kind:'zones',item:{id:'Z1',Area:'A',Floor:'ชั้น 2',Rack_no:'R1',Rack_Level:'3'}}));
    assert.equal(await p.evaluate(()=>productsCache[0].zoneName),'A — ชั้น 2 (Rack R1 · ระดับ 3)');assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Product image draft staging, move, primary, delete and cancel make no server calls',async()=>{
    const p=await pageFor('Master_Products.html');await p.evaluate(()=>openEditModal('P1'));await p.locator('#productModal.active').waitFor();await p.waitForFunction(()=>productImagesReady);await p.evaluate(()=>{window.callsBefore=apiCalls.length;stageProductImageNow('AA','data:image/jpeg;base64,AA',0);stageProductImageNow('BB','data:image/jpeg;base64,BB',1);setPrimaryProductImageNow(1);moveProductImageNow(1,0);deleteProductImageNow(1);});await p.waitForTimeout(30);
    assert.equal(await p.evaluate(()=>apiCalls.length),await p.evaluate(()=>callsBefore));
    assert.equal(await p.evaluate(()=>productImageDraftDirty),true);await p.evaluate(()=>closeProductModal());
    assert.equal(await p.evaluate(()=>apiCalls.length),await p.evaluate(()=>callsBefore));assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Password reveal appears after one character and lasts only for a primary pointer hold at desktop/mobile widths',async()=>{
    for(const width of [1365,390]){
      const p=await pageFor('login.html');await p.setViewportSize({width,height:844});
      assert.equal(await p.locator('.syy-password-toggle').count(),5);
      const input=p.locator('#inpPassword'),toggle=p.locator('#inpPassword + button');assert.equal(await toggle.isVisible(),false);
      await input.fill('x');assert.equal(await toggle.isVisible(),true);assert.equal(await input.getAttribute('type'),'password');
      await input.fill('fixture-only');await input.evaluate(el=>el.setSelectionRange(2,5));const box=await toggle.boundingBox();assert(box.width>=44&&box.height>=44);
      await p.mouse.move(box.x+22,box.y+22);await p.mouse.down();assert.equal(await input.getAttribute('type'),'text');assert.equal(await toggle.getAttribute('aria-pressed'),'true');
      assert.deepEqual(await input.evaluate(el=>[el.selectionStart,el.selectionEnd,document.activeElement.id]),[2,5,'inpPassword']);
      await p.mouse.up();assert.equal(await input.getAttribute('type'),'password');await toggle.click();assert.equal(await input.getAttribute('type'),'password');
      await toggle.click({button:'right'});assert.equal(await input.getAttribute('type'),'password');
      await p.mouse.move(box.x+22,box.y+22);await p.mouse.down();await p.mouse.move(box.x-20,box.y);assert.equal(await input.getAttribute('type'),'password');
      await p.mouse.move(box.x+22,box.y+22);assert.equal(await input.getAttribute('type'),'password');await p.mouse.up();
      assert.equal(await input.inputValue(),'fixture-only');assert.equal(await input.getAttribute('autocomplete'),'current-password');
      await p.screenshot({path:path.join(output,'login-password-control-'+width+'.png')});
      await input.fill('');assert.equal(await toggle.isVisible(),false);assert.equal(await input.getAttribute('type'),'password');assert.deepEqual(p.errors,[]);
      await p.screenshot({path:path.join(output,'login-'+width+'.png')});await p.close();
    }
  });
  await check('Space/Enter reveal only while held, never submit, and mask on blur or Escape without key-repeat reopening',async()=>{
    const p=await pageFor('login.html'),input=p.locator('#inpPassword'),toggle=p.locator('#inpPassword + button');await input.fill('fixture-only');await p.evaluate(()=>{window.passwordSubmits=0;document.getElementById('loginForm').onsubmit=e=>{e.preventDefault();passwordSubmits++;};});
    for(const key of ['Space','Enter']){await toggle.focus();await p.keyboard.down(key);assert.equal(await input.getAttribute('type'),'text');await p.keyboard.down(key);assert.equal(await input.getAttribute('type'),'text');await p.keyboard.up(key);assert.equal(await input.getAttribute('type'),'password');}
    await toggle.focus();await p.keyboard.down('Space');await p.keyboard.press('Escape');assert.equal(await input.getAttribute('type'),'password');await p.keyboard.down('Space');assert.equal(await input.getAttribute('type'),'password');await p.keyboard.up('Space');
    await p.keyboard.down('Enter');await p.keyboard.press('Tab');assert.equal(await input.getAttribute('type'),'password');await p.keyboard.up('Enter');assert.equal(await p.evaluate(()=>passwordSubmits),0);
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Touch hold/release, drag out and cancellation mask passwords without a sticky synthetic click',async()=>{
    const touch=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true});await touch.route('https://**/*',r=>r.abort());
    const p=await pageFor('login.html','staff',touch),input=p.locator('#inpPassword'),toggle=p.locator('#inpPassword + button');await input.fill('fixture-only');const box=await toggle.boundingBox(),client=await touch.newCDPSession(p),point={x:box.x+22,y:box.y+22};
    await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});assert.equal(await input.getAttribute('type'),'text');await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});assert.equal(await input.getAttribute('type'),'password');
    await toggle.tap();assert.equal(await input.getAttribute('type'),'password');
    await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:point.x-70,y:point.y}]});assert.equal(await input.getAttribute('type'),'password');await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});assert.equal(await input.getAttribute('type'),'text');await client.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});assert.equal(await input.getAttribute('type'),'password');
    assert.equal(await input.inputValue(),'fixture-only');assert.deepEqual(p.errors,[]);await p.close();await touch.close();
  });
  await check('Reset, tab/window changes, hidden login views and disabled inputs always mask and retain correct button visibility',async()=>{
    const p=await pageFor('login.html'),input=p.locator('#inpPassword'),toggle=p.locator('#inpPassword + button');await input.fill('fixture-only');
    for(const event of ['blur','pagehide','pageshow']){await toggle.focus();await p.keyboard.down('Space');assert.equal(await input.getAttribute('type'),'text');await p.evaluate(name=>window.dispatchEvent(new Event(name)),event);assert.equal(await input.getAttribute('type'),'password');await p.keyboard.up('Space');}
    await toggle.focus();await p.keyboard.down('Space');await p.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));delete document.hidden;});assert.equal(await input.getAttribute('type'),'password');await p.keyboard.up('Space');
    await toggle.focus();await p.keyboard.down('Space');await p.evaluate(()=>showView('viewForgot'));await p.waitForFunction(()=>document.getElementById('inpPassword').type==='password');await p.keyboard.up('Space');await p.evaluate(()=>showView('viewLogin'));
    await toggle.focus();await p.keyboard.down('Space');await input.evaluate(el=>el.disabled=true);await p.waitForFunction(()=>document.getElementById('inpPassword').type==='password');assert.equal(await toggle.isVisible(),false);await p.keyboard.up('Space');await input.evaluate(el=>el.disabled=false);await toggle.waitFor({state:'visible'});
    await toggle.focus();await p.keyboard.down('Space');await p.evaluate(()=>document.getElementById('loginForm').reset());await p.keyboard.up('Space');await p.waitForFunction(()=>document.getElementById('inpPassword').value==='');assert.equal(await input.getAttribute('type'),'password');assert.equal(await toggle.isVisible(),false);
    // Present the reset form as it appears after successful token verification.
    await p.evaluate(()=>document.getElementById('resetFromEmailForm').style.display='block');
    for(const [view,id] of [['viewResetFromEmail','inpResetNewPassword'],['viewForcePassword','inpForceNewPassword']]){await p.evaluate(view=>showView(view),view);await p.locator('#'+id).fill('x');assert.equal(await p.locator('#'+id+' + button').isVisible(),true);assert.equal(await p.locator('#'+id).getAttribute('autocomplete'),'new-password');}
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Profile, prefilled and dynamic passwords share hold controls; programmatic clearing and modal close mask them',async()=>{
    const p=await pageFor('Profile.html');assert.equal(await p.locator('.syy-password-toggle').count(),4);
    assert.equal(await p.locator('.syy-password-toggle:visible').count(),0);await p.evaluate(()=>{const input=document.createElement('input');input.id='dynamicPassword';input.type='password';input.value='fixture-only';document.body.appendChild(input);});await p.waitForTimeout(20);
    const input=p.locator('#dynamicPassword'),toggle=p.locator('#dynamicPassword + button');assert.equal(await toggle.getAttribute('aria-label'),'กดค้างเพื่อดูรหัสผ่าน');assert.equal(await toggle.isVisible(),true);
    await toggle.focus();await p.keyboard.down('Space');assert.equal(await input.getAttribute('type'),'text');await p.evaluate(()=>SYYPassword.hide(document));await p.keyboard.up('Space');assert.equal(await input.inputValue(),'fixture-only');assert.equal(await input.getAttribute('type'),'password');
    await p.evaluate(()=>{document.getElementById('dynamicPassword').value='';document.body.dataset.fixture='changed';document.getElementById('pwAlert').textContent='saved';});await toggle.waitFor({state:'hidden'});
    await p.evaluate(()=>openDisableTotpModal());const modalInput=p.locator('#inpDisableTotpPassword');await modalInput.fill('x');await p.locator('#inpDisableTotpPassword + button').focus();await p.keyboard.down('Space');assert.equal(await modalInput.getAttribute('type'),'text');await p.evaluate(()=>closeModal('disableTotpModal'));await p.keyboard.up('Space');assert.equal(await modalInput.getAttribute('type'),'password');
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Mobile quotation price and quick customer modal remain usable',async()=>{
    const p=await pageFor('Quotation.html');await p.setViewportSize({width:390,height:844});await p.locator('#btnAddQuote').click();await p.evaluate(()=>addToBasket('P1'));
    assert((await p.locator('#quoteModal .modal-box').boundingBox()).width<=390);
    await p.keyboard.press('F2');assert.equal(await p.evaluate(()=>document.activeElement.id),'searchInput');
    await p.locator('.price-input').fill('107.50');assert.equal(await p.evaluate(()=>basket[0].unitPrice),107.5);
    await p.evaluate(()=>openQuickAddCustomer());
    await p.locator('#qcName').fill('Mobile Buyer');const box=await p.locator('#quickCustomerModal .modal-box').boundingBox();assert(box.width<=390);
    await p.screenshot({path:path.join(output,'quotation-mobile-quick-add.png')});assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('POS safeguards: a slow catalog preview cannot be scanned, ordered or cached as the full list',async()=>{
    const p=await context.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));
    await p.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{
      apiHold='getAllProducts';
      const prior=respond;
      respond=(fn,...args)=>fn==='getProductCatalogPage'?{cursorMode:true,products:[{...fixtureProduct,productCode:'TEMP'}]}:prior(fn,...args);
    }));
    await p.goto('http://127.0.0.1:'+port+'/?file=StockIssue.html&role=staff');
    await p.locator('.preview-row').waitFor({timeout:5000});
    assert.equal(await p.locator('#resultList button').count(),0);
    await p.locator('#searchInput').fill('TEMP');await p.keyboard.press('Enter');
    assert.deepEqual(await p.evaluate(()=>[products.length,basket.length,results.length,alerts.length]),[0,0,0,0]);
    await p.evaluate(()=>{apiHold='';apiPending.shift()();});
    await p.waitForFunction(()=>!initialCatalogPending&&products.length>0);
    assert.equal(await p.locator('.preview-row').count(),0);
    assert.equal(await p.evaluate(()=>products.some(x=>x.productCode==='TEMP')),false);
    await p.locator('#searchInput').fill('P1');await p.keyboard.press('Enter');
    assert.equal(await p.evaluate(()=>basket[0].productCode),'P1');
    assert.deepEqual(errors,[]);await p.close();
  });
  await check('POS compact rows show sale fields, keep extra details searchable, and reserve the image slot',async()=>{
    const p=await pageFor('StockIssue.html');
    await p.evaluate(()=>{
      products=[{...fixtureProduct,partType:'แท้',brandName:'Fixture Brand',zoneName:'Fixture Zone',carModel:'Fixture Model'}];
      renderResults();
    });
    const row=p.locator('#resultList [data-product-code="P1"]');
    await p.fill('#searchInput','123');
    await row.waitFor();
    const label=await row.innerText();
    for(const value of ['Test Part','P/N PN1','แท้','คงเหลือ 10','200'])assert(label.includes(value),label);
    assert.doesNotMatch(label,/Fixture (Brand|Zone|Model)|123/);
    const slot=await row.locator('.res-image').boundingBox();assert.equal(slot.width,44);assert.equal(slot.height,44);
    await row.getByRole('button',{name:'Test Part'}).press('Enter');
    await p.waitForSelector('#productDetailModal.active');
    assert.match(await p.locator('#pdFieldGrid').innerText(),/Fixture Zone/);
    assert.equal(await p.evaluate(()=>basket.length),0);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('POS safeguards: joining a pending image batch never replaces product or stock data',async()=>{
    const p=await pageFor('StockIssue.html');
    await p.evaluate(()=>{
      clearTimeout(resultImageTimer);apiHold='getProductImageBatch';
      const prior=respond;
      respond=(fn,...args)=>fn==='getProductImageBatch'?{P1:{imageUrl:'https://example.invalid/one.png',productName:'Wrong',currentStock:999}}:prior(fn,...args);
      products[0]._imageLoaded=false;
      loadVisibleProductImages();openProductDetail('P1');
    });
    await p.waitForFunction(()=>apiPending.length>0);
    assert.equal(await p.evaluate(()=>apiPending.length),1);
    await p.evaluate(()=>{apiHold='';apiPending.shift()();});
    await p.waitForFunction(()=>products[0]._imageLoaded);
    assert.deepEqual(await p.evaluate(()=>[products[0].productName,products[0].currentStock,products[0].imageUrl]),['Test Part',10,'https://example.invalid/one.png']);
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('POS product images stay within their frames and open the shared gallery without extra reads',async()=>{
    const p=await pageFor('StockIssue.html');
    const photos=['https://pos-images.invalid/tall.svg','https://pos-images.invalid/wide.svg'];
    await p.route('https://pos-images.invalid/*',route=>{
      const wide=route.request().url().endsWith('wide.svg');
      return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="'+(wide?2500:180)+'" height="'+(wide?180:2500)+'"><rect width="100%" height="100%" fill="navy"/></svg>'});
    });
    await p.evaluate((urls)=>{
      clearTimeout(resultImageTimer);
      const previous=respond;
      respond=(name,...args)=>name==='getProductImageBatch'
        ? {P1:{imageUrl:urls[1],imageUrls:urls}}
        : previous(name,...args);
      products[0]._imageLoaded=false;
      openProductDetail('P1');
    },photos);
    const opener=p.locator('#pdImgOpen'),viewer=p.locator('#productImageViewer');
    await opener.waitFor();
    const fit=async selector=>await p.locator(selector).evaluate(img=>{
      const frame=img.parentElement.getBoundingClientRect(),box=img.getBoundingClientRect();
      return box.left>=frame.left&&box.right<=frame.right&&box.top>=frame.top&&box.bottom<=frame.bottom;
    });
    for(const width of [1365,390,320]){
      await p.setViewportSize({width,height:900});
      assert(await fit('#resultList .res-image img'));assert(await fit('#pdImgOpen img'));
      const calls=await p.evaluate(()=>apiCalls.length);
      await opener.click();await viewer.waitFor();
      assert.equal(await p.locator('#productImageViewerImg').getAttribute('src'),photos[1]);
      await viewer.getByRole('button',{name:'รูปก่อนหน้า',exact:true}).click();
      assert.equal(await p.locator('#productImageViewerImg').getAttribute('src'),photos[0]);
      await viewer.getByRole('button',{name:'ซูมเข้า',exact:true}).click();
      assert.equal(await p.locator('#productImageViewerScale').innerText(),'125%');
      await p.keyboard.press('Escape');await viewer.waitFor({state:'hidden'});
      assert(await p.locator('#productDetailModal').isVisible());
      assert.equal(await opener.evaluate(el=>el===document.activeElement),true);
      assert.equal(await p.evaluate(()=>apiCalls.length),calls);
    }
    await p.evaluate(()=>{closeProductDetail();products[0].imageUrl='';products[0].imageUrls=[];openProductDetail('P1');});
    assert.equal(await opener.isVisible(),false);
    assert.equal(await p.locator('#pdImgStatus').innerText(),'ไม่มีรูป');
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('POS safeguards: keep an edited row, reject reduced or deleted stock and recover after a notification',async()=>{
    const p=await pageFor('StockIssue.html');
    await p.evaluate(()=>{addToBasket('P1');window.firstInput=document.querySelector('#basketLines input');});
    await p.locator('#basketLines input').fill('1.2');
    assert.doesNotMatch(await p.locator('#basketLines .b-sub').textContent(),/คงเหลือ/);
    await p.evaluate(()=>{syyApplyStockRows(products,[{productCode:'P1',currentStock:1}]);reconcileStockBasket();});
    assert.equal(await p.locator('#btnConfirm').isDisabled(),true);
    await p.keyboard.press('F4');
    await p.evaluate(()=>{syyApplyStockRows(products,[{productCode:'P1',currentStock:2}]);reconcileStockBasket();});
    assert.equal(await p.locator('#btnConfirm').isEnabled(),true);
    assert.equal(await p.evaluate(()=>firstInput===document.querySelector('#basketLines input')),true);
    await p.locator('#basketLines input').fill('3.5');
    assert.equal(await p.locator('#btnConfirm').isDisabled(),true);
    await p.evaluate(()=>{syyApplyStockRows(products,[{productCode:'P1',currentStock:4}]);reconcileStockBasket();});
    assert.equal(await p.evaluate(()=>basket[0].qty),3.5);
    assert.equal(await p.locator('#btnConfirm').isEnabled(),true);
    await p.evaluate(()=>{syyApplyProductRows(products,{productCode:'P1'},true);reconcileStockBasket();});
    await p.keyboard.press('F4');
    assert.equal(await p.evaluate(()=>apiCalls.some(call=>call.fn==='issueStock')),false);
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('POS safeguards: recycling in both directions keeps the selected row and the checkout controls visible',async()=>{
    for(const file of ['StockIssue.html','Quotation.html']){
      const p=await pageFor(file);
      if(file==='Quotation.html')await p.locator('#btnAddQuote').click();
      await p.evaluate(()=>{
        products=Array.from({length:1005},(_,i)=>({...fixtureProduct,productCode:'Q'+i,productName:'Part '+String(i).padStart(5,'0'),_imageLoaded:true}));
        renderResults();
      });
      const list=p.locator('#resultList');
      for(let end=200;end<=600;end+=100){
        await list.evaluate(el=>{el.scrollTop=el.scrollHeight;});
        await p.waitForFunction(n=>resultRenderedCount===n,end,{timeout:2500});
      }
      assert.equal(await list.locator('.res-row').count(),300);
      assert.match(await list.locator('.res-row').first().textContent(),/00300/);
      await list.evaluate(el=>{el.scrollTop=0;});
      await p.waitForFunction(()=>resultWindow.start===200,null,{timeout:2500});
      assert.match(await list.locator('.res-row').first().textContent(),/00200/);
      await p.evaluate(()=>{selIdx=200;moveSel(-1);});
      assert.match(await list.locator('.sel').textContent(),/00199/);
      if(file==='StockIssue.html'){
        await p.evaluate(()=>{for(let i=0;i<15;i++)addToBasket('Q'+i);});
        for(const width of [1024,1366,1920]){
          await p.setViewportSize({width,height:768});
          assert(await p.evaluate(()=>{
            const area=document.querySelector('.basket-scroll'),btn=document.querySelector('#btnIssueInvoice');
            return area.scrollHeight>area.clientHeight&&btn.getBoundingClientRect().bottom<=innerHeight&&document.body.scrollWidth<=innerWidth+1;
          }),String(width));
        }
      }
      assert.deepEqual(p.errors,[]);await p.close();
    }
  });
  await check('POS basket F4 commits the focused quantity and blocks invalid counts',async()=>{
    const p=await pageFor('StockIssue.html');
    await p.evaluate(()=>{addToBasket('P1');apiHold='issueStock';});
    const input=p.locator('#basketLines input').first();
    for(const val of ['','0','-2','999999']){
      await input.fill(val);
      await input.press('F4');
      assert.equal(await p.evaluate(()=>apiCalls.some(c=>c.fn==='issueStock')),false);
    }
    await input.fill('3');
    await input.press('F4');
    await p.waitForFunction(()=>apiCalls.some(c=>c.fn==='issueStock'));
    assert.equal(await p.evaluate(()=>apiCalls.find(c=>c.fn==='issueStock').args[0].items[0].qty),3);
    assert.match(await p.evaluate(()=>alerts.at(-1).html),/600/);
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Stock F4/double confirmation submits once and escapes hostile product names in Swal',async()=>{
    const p=await pageFor('StockIssue.html');
    await p.evaluate(()=>{products[0].productName='<img src=x onerror=alert(1)>';addToBasket('P1');window.confirmResolve=null;Swal.fire=o=>{alerts.push(o);return new Promise(resolve=>confirmResolve=resolve);};confirmIssue();confirmIssue();confirmIssue();});
    assert.equal(await p.evaluate(()=>alerts.length),1);assert.equal(await p.evaluate(()=>alerts[0].html.includes('<img')),false);assert.equal(await p.evaluate(()=>alerts[0].html.includes('&lt;img')),true);
    await p.evaluate(()=>{apiHold='issueStock';confirmResolve({isConfirmed:true});});await p.waitForTimeout(20);
    await p.keyboard.press('F4');await p.evaluate(()=>confirmIssue());
    assert.equal(await p.evaluate(()=>apiCalls.filter(c=>c.fn==='issueStock').length),1);assert.equal(await p.evaluate(()=>issueBusy),true);
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Unknown stock result keeps its request ID across retries and page reload',async()=>{
    const p=await pageFor('StockIssue.html');await p.evaluate(()=>{apiFailure='issueStock';addToBasket('P1');confirmIssue();});await p.waitForTimeout(30);
    const id=await p.evaluate(()=>apiCalls.find(c=>c.fn==='issueStock').args[0].requestId);
    assert(id);assert.equal(await p.evaluate(()=>basket.length),1);assert.equal(await p.locator('#inpNote').isDisabled(),true);
    await p.reload();await p.waitForTimeout(100);assert.equal(await p.evaluate(()=>basket.length),1);
    await p.evaluate(()=>{apiFailure='issueStock';confirmIssue();});await p.waitForTimeout(30);
    assert.equal(await p.evaluate(()=>apiCalls.find(c=>c.fn==='issueStock').args[0].requestId),id);
    await p.evaluate(()=>{apiFailure='';confirmIssue();});await p.waitForTimeout(30);
    assert.equal(await p.evaluate(()=>basket.length),0);assert.equal(await p.evaluate(()=>sessionStorage.getItem(issueStorageKey)),null);
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Receive confirmation locks duplicate submits and retains original request on transport failure',async()=>{
    const p=await pageFor('Purchase_Orders.html');
    await p.evaluate(()=>{purchaseOrders=[{poId:'PO1',vendorName:'Vendor',status:'Ordered',items:[{productCode:'P1',productName:'Part',qty:10,receivedQty:0}],receipts:[]}];openReceiveModal('PO1');setReceiveAll(true);document.getElementById('recvInvoiceNo').value='INV1';document.getElementById('recvReceiverName').value='Staff';apiFailure='receiveGoods';apiHold='receiveGoods';submitReceiveGoods();submitReceiveGoods();});await p.waitForTimeout(20);
    assert.equal(await p.evaluate(()=>apiCalls.filter(c=>c.fn==='receiveGoods').length),1);
    const id=await p.evaluate(()=>apiCalls.find(c=>c.fn==='receiveGoods').args[0].requestId);
    await p.evaluate(()=>{apiHold='';apiPending.shift()();});await p.waitForTimeout(20);await p.evaluate(()=>submitReceiveGoods());await p.waitForTimeout(20);
    assert.equal(await p.evaluate(()=>apiCalls.filter(c=>c.fn==='receiveGoods')[1].args[0].requestId),id);assert.equal(await p.locator('#recvInvoiceNo').isDisabled(),true);
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Dashboard includes Online sales and immutable receiving cost, marks missing historical cost',async()=>{
    const p=await pageFor('index.html');await p.evaluate(()=>{
      DASH.year=2026;DASH.month=9;DASH.gran='m';DASH.products=[Object.assign({},fixtureProduct,{costPrice:999})];
      DASH.movements=[{id:'online',type:'OUT',reason:'ขาย Online',qty:2,unitPrice:125,costPrice:75,docNo:'SI1',productCode:'P1',timestamp:'2026-10-11T05:00:00Z'},
        {id:'received',type:'IN',qty:3,costPrice:50,docNo:'SR1',productCode:'P1',timestamp:'2026-10-11T05:00:00Z'},
        {id:'unknown',type:'IN',qty:1,costPrice:null,docNo:'SR2',productCode:'P1',timestamp:'2026-10-11T05:00:00Z'}].map(m=>Object.assign(m,{ts:new Date(m.timestamp)}));dashBuildAggregates();dashRenderAll();
    });
    const data=await p.evaluate(()=>dashPeriod().cur);assert.equal(data.salesValue,250);assert.equal(data.salesBills,1);assert.equal(data.recvValue,150);assert.equal(data.recvUnknown,1);
    assert((await p.locator('#dashKpiRow').innerText()).includes('ต้นทุนไม่ครบ 1 รายการ'));assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Failed dashboard delta/bootstrap retains data and cursor; periodic reconciliation uses bootstrap',async()=>{
    const p=await pageFor('index.html');const before=await p.evaluate(()=>JSON.stringify({products:DASH.products,movements:DASH.movements,sync:DASH.lastSync}));
    await p.evaluate(()=>{const old=respond;respond=(fn,args)=>fn==='getDashboardDelta'?{success:false,message:'read failure'}:old(fn,args);dashRefreshDelta();});await p.waitForTimeout(30);
    assert.equal(await p.evaluate(()=>JSON.stringify({products:DASH.products,movements:DASH.movements,sync:DASH.lastSync})),before);
    await p.evaluate(()=>{apiFailure='getDashboardBootstrap';dashLoad();});await p.waitForTimeout(30);
    assert.equal(await p.evaluate(()=>JSON.stringify({products:DASH.products,movements:DASH.movements,sync:DASH.lastSync})),before);
    assert.equal(await p.evaluate(()=>DASH.nextReconcile>Date.now()),true,'Failed full reads wait before automatic reconciliation');
    await p.evaluate(()=>{apiFailure='';apiCalls=[];DASH.lastFullLoad=Date.now()-DASH_RECONCILE_MS-1;DASH.nextReconcile=0;dashRefreshDelta();});await p.waitForTimeout(30);
    assert.equal(await p.evaluate(()=>apiCalls[0].fn),'getDashboardBootstrap');assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Real local frame handoff validates channel/source and supports quote, product and invoice workflows',async()=>{
    const p=await pageFor('index.html');await p.evaluate(()=>switchPage('quotation'));
    const quote=p.frameLocator('#iframe-quotation');await quote.locator('body').waitFor();await p.waitForTimeout(100);
    const quotationFrame=p.frames().find(f=>f.url().includes('page=quotation'));
    await quotationFrame.evaluate(()=>syyPostParent({action:'OPEN_STOCK_ISSUE',quoteId:'Q1',refNo:'Q1',items:[{productCode:'P1',productName:'Part',qty:2,unitPrice:125}]}));
    await p.frameLocator('#iframe-stockissue').locator('#searchInput').waitFor();const stock=p.frames().find(f=>f.url().includes('page=stockissue'));assert(stock);await stock.waitForFunction(()=>basket.length>0&&pendingQuoteId==='Q1');
    assert.equal(await stock.evaluate(()=>basket[0].qty),2);assert.equal(await stock.evaluate(()=>pendingQuoteId),'Q1');
    await stock.evaluate(()=>syyPostParent({action:'OPEN_PRODUCT_ADD',barcode:'NEW123'}));await p.frameLocator('#iframe-products').locator('#inp_barcode').waitFor({state:'attached'});
    const product=p.frames().find(f=>f.url().includes('page=products'));await product.waitForFunction(()=>document.getElementById('inp_barcode').value==='NEW123');assert.equal(await product.locator('#inp_barcode').inputValue(),'NEW123');
    await stock.evaluate(()=>syyPostParent({action:'OPEN_TAX_INVOICE',items:[{name:'Part',qty:2,unitPrice:125}],note:'Q1'}));await p.frameLocator('#iframe-taxinvoice').locator('body').waitFor();
    const invoice=p.frames().find(f=>f.url().includes('page=taxinvoice'));assert(invoice);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Untrusted frame source, origin, channel, action and malformed messages cannot alter caches',async()=>{
    const p=await pageFor('index.html');await p.evaluate(()=>switchPage('products'));await p.waitForTimeout(200);
    const before=await p.evaluate(()=>JSON.stringify(DASH.products));
    await p.evaluate(()=>{
      const frame=document.getElementById('iframe-products'),data={action:'PRODUCT_DELTA',channel:frame.dataset.channel,product:{id:'evil',productCode:'evil'}};
      for(const init of [{data,origin:location.origin,source:null},{data,origin:'https://evil.invalid',source:frame.contentWindow},{data:Object.assign({},data,{channel:'wrong-channel'}),origin:location.origin,source:frame.contentWindow},{data:Object.assign({},data,{product:null}),origin:location.origin,source:frame.contentWindow}])window.dispatchEvent(new MessageEvent('message',init));
      window.dispatchEvent(new MessageEvent('message',{data:{action:'REFRESH_STOCK_FULL',channel:frame.dataset.channel},origin:location.origin,source:frame.contentWindow}));
    });
    assert.equal(await p.evaluate(()=>JSON.stringify(DASH.products)),before);
    const child=p.frames().find(f=>f.url().includes('page=products'));assert.equal(await child.evaluate(()=>syyTrustedParentMessage({data:{action:'OPEN_PRODUCT_ADD',barcode:'X',channel:syyFrameChannel()},origin:location.origin,source:window})),false);
    assert.deepEqual(p.errors,[]);await p.close();
  });

  await check('Product bootstrap is one RPC and unique counters both finish loading',async()=>{
    const p=await pageFor('Master_Products.html');assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getAllProducts').length),1);assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getAllMasterDropdowns').length),0);
    assert.equal(await p.locator('#recordCount').count(),1);assert.equal(await p.locator('#recordCountToolbar').count(),1);assert.equal(await p.locator('#recordCount').innerText(),await p.locator('#recordCountToolbar').innerText());assert.match(await p.locator('#recordCountToolbar').innerText(),/1/);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Thai calendar defaults and expiry preserve selected date in a UTC browser',async()=>{
    const p=await pageFor('Quotation.html');assert.equal(await p.evaluate(()=>businessDate('2026-10-10T17:30:00Z')),'2026-10-11');assert.equal(await p.evaluate(()=>addCalendarDays('2026-10-11',15)),'2026-10-26');await p.evaluate(()=>{window.print=()=>{};quotations=[{id:'DATE',quoteDate:'2026-10-11',validDays:15,items:[]}];printQuotation('DATE');});assert.match(await p.locator('#printArea').textContent(),/26\/10\/2569/);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Quote prefill preserves fractional quantity, zero price and provenance; cancel and missing products preserve basket',async()=>{
    const p=await pageFor('StockIssue.html');await p.evaluate(()=>applyPrefillBasket({items:[{productCode:'P1',qty:0.5,unitPrice:0}],quoteId:'Q1',refNo:'Q1',note:'note'}));assert.deepEqual(await p.evaluate(()=>[basket[0].qty,basket[0].unitPrice,pendingQuoteId]),[0.5,0,'Q1']);
    await p.evaluate(async()=>{Swal.fire=()=>Promise.resolve({isConfirmed:false});await applyPrefillBasket({items:[{productCode:'P1',qty:2,unitPrice:125}],quoteId:'Q2'});});assert.equal(await p.evaluate(()=>pendingQuoteId),'Q1');assert.equal(await p.evaluate(()=>basket[0].qty),0.5);
    await p.evaluate(async()=>{Swal.fire=()=>Promise.resolve({isConfirmed:true});await applyPrefillBasket({items:[{productCode:'MISSING',qty:1,unitPrice:0}],quoteId:'Q2'});});assert.equal(await p.evaluate(()=>pendingQuoteId),'Q1');
    await p.evaluate(()=>applyPrefillBasket({items:[{productCode:'P1',qty:1.25,unitPrice:125}],quoteId:'Q2',refNo:'Q2'}));assert.deepEqual(await p.evaluate(()=>[basket[0].qty,basket[0].unitPrice,pendingQuoteId]),[1.25,125,'Q2']);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Year replies arriving backwards keep latest requested invoice and quotation year',async()=>{
    for(const file of ['Master_Tax_Invoice.html','Quotation.html']){const p=await pageFor(file);await p.evaluate(()=>{const old=respond;respond=(fn,args)=>{if(fn==='getTaxInvoiceListData')return {invoices:[Object.assign({},fixtureInvoice,{id:'YEAR'+args[0]})],availableYears:[2569,2568,2567]};if(fn==='getQuotationListData')return {quotations:[{id:'YEAR'+args[0],quoteDate:'2026-10-11',status:'ร่าง',grandTotal:0,items:[]}],availableYears:[2569,2568,2567]};return old(fn,args);};apiHold=typeof loadAll==='function'?'getTaxInvoiceListData':'getQuotationListData';if(typeof loadAll==='function'){loadAll(2568);loadAll(2567);}else{loadPageData(2568);loadPageData(2567);}});await p.evaluate(()=>{apiHold='';apiPending.pop()();apiPending.shift()();});assert.equal(await p.evaluate(()=>currentPageYear),2567);assert.equal(await p.evaluate(()=>typeof invoicesCache==='undefined'?quotations[0].id:invoicesCache[0].id),'YEAR2567');assert.deepEqual(p.errors,[]);await p.close();}
  });
  await check('Incomplete invoice pages cannot show full-year totals; retry, dedupe and load-all complete the summary',async()=>{
    const p=await pageFor('Master_Tax_Invoice.html');await p.evaluate(()=>{const old=respond;respond=(fn,args)=>fn==='getTaxInvoicePageData'?Object.assign({},old(fn,args),{pageInfo:{hasMore:true,nextCursor:'cursor-1',year:'2569'}}):fn==='getTaxInvoiceListData'?{invoices:[fixtureInvoice,Object.assign({},fixtureInvoice,{id:'TX3',grandTotal:200})],pageInfo:{hasMore:false,nextCursor:'',year:'2569'}}:old(fn,args);loadAll(2569,null,null,true);});await p.waitForTimeout(35);assert.equal(await p.evaluate(()=>documentPager.hasMore()),true);assert.equal(await p.locator('#dashStats').innerText(),'');assert.match(await p.locator('.pagination-bar').innerText(),/ยังไม่ครบ/);
    await p.evaluate(()=>{apiFailure='getTaxInvoiceListData';documentPager.next(false);});await p.waitForTimeout(25);assert.equal(await p.evaluate(()=>invoicesCache.length),1);assert.equal(await p.evaluate(()=>documentPager.hasMore()),true);
    await p.evaluate(()=>loadAll(2568));await p.waitForTimeout(25);assert.equal(await p.evaluate(()=>currentPageYear),2569);assert.equal(await p.evaluate(()=>documentPager.hasMore()),true);
    await p.evaluate(()=>{apiFailure='';documentPager.next(true);});await p.waitForTimeout(35);assert.equal(await p.evaluate(()=>invoicesCache.length),2);assert.equal(await p.evaluate(()=>documentPager.hasMore()),false);assert.equal(await p.locator('.pagination-bar button:visible').count(),0);assert.match(await p.locator('#dashStats').innerText(),/307/);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Dashboard switches bounded year on demand, coalesces rapid requests and avoids claiming never moved',async()=>{
    const p=await pageFor('index.html');assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getAllMasterDropdowns').length),0);await p.evaluate(()=>{apiHold='getDashboardBootstrap';dashOnYearSel(DASH.year-1);dashOnYearSel(DASH.year-1);});assert.equal(await p.evaluate(()=>apiPending.length),1);await p.evaluate(()=>{apiHold='';apiPending.shift()();});await p.waitForFunction(()=>!DASH.loading&&DASH.loadedYear===DASH.year,null,{timeout:5000});assert.equal(await p.evaluate(()=>DASH.loadedYear),await p.evaluate(()=>DASH.year));assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getDashboardBootstrap').at(-1).args[0].year),await p.evaluate(()=>DASH.year));assert.equal(await p.evaluate(()=>DASH.health.rows[0].tag),'ไม่พบในช่วงที่โหลด');assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Car edit round-trips model code/note and original updateTime despite background refresh',async()=>{
    const p=await pageFor('Master_Cars.html');await p.evaluate(()=>{respond=(fn,args)=>fn==='getCarsFull'?[{id:'CAR1',Brand:'Brand',Model:'Model',Model_Code:'CODE',Note:'Original',updateTime:'v1'}]:{success:true,id:'CAR1',data:{Brand:'Brand',Model:'Model',Model_Code:args[0].modelCode,Note:args[0].note},updateTime:'v3'};loadTable();});await p.waitForTimeout(25);await p.evaluate(()=>openEditModal('CAR1'));assert.equal(await p.locator('#fModelCode').inputValue(),'CODE');await p.locator('#fNote').fill('Draft');await p.evaluate(()=>{cache[0].updateTime='v2';handleSubmit({preventDefault(){}});});assert.equal(await p.evaluate(()=>apiCalls.find(x=>x.fn==='saveCar').args[0].expectedUpdateTime),'v1');assert.equal(await p.evaluate(()=>apiCalls.find(x=>x.fn==='saveCar').args[0].note),'Draft');assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Profile shows TOTP actions only for admin with server policy unchanged',async()=>{
    const p=await pageFor('Profile.html');await p.evaluate(()=>switchTab('security'));for(const role of ['viewer','staff','admin']){await p.evaluate(role=>renderTotpStatus({role,totpEnabled:false,recoveryCodesLeft:0}),role);assert.equal(await p.locator('#btnTotpAction').isVisible(),role==='admin');assert.equal(await p.locator('#btnTotpAction').isDisabled(),role!=='admin');}assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('PO mobile cards fit at 390 and 320 px; only history table scrolls horizontally',async()=>{
    const p=await pageFor('Purchase_Orders.html');for(const width of [390,320]){await p.setViewportSize({width,height:844});await p.evaluate(()=>{purchaseOrders=[{poId:'PO1',vendorName:'Vendor',orderDate:'2026-10-11',status:'Pending',totalAmount:1,totalQty:1,items:[{productCode:'P1',qty:1,receivedQty:0}]}];renderHistoryTab();switchTab('create');});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'create '+width);await p.evaluate(()=>switchTab('history'));assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'history '+width);await p.screenshot({path:path.join(output,'po-mobile-'+width+'.png')});}assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Modal traps Tab, returns focus, inerts background, allows searchable select and SweetAlert focus',async()=>{
    const p=await pageFor('Master_Products.html');const trigger=p.locator('button[onclick="openAddModal()"]');await trigger.focus();await p.evaluate(()=>openAddModal());await p.waitForTimeout(30);
    assert.equal(await p.evaluate(()=>syyModalStack.at(-1).dialog.getAttribute('aria-modal')),'true');assert.equal(await p.evaluate(()=>!!document.querySelector('.page-body .toolbar').closest('[inert]')),true,JSON.stringify(await p.evaluate(()=>({children:Array.from(document.body.children).map(x=>[x.tagName,x.id,x.className,x.inert]),top:syyModalStack.at(-1).element.id}))));
    await p.evaluate(()=>syyModalFocusables(syyModalStack.at(-1).element).at(-1).focus());await p.keyboard.press('Tab');assert.equal(await p.evaluate(()=>document.activeElement===syyModalFocusables(syyModalStack.at(-1).element)[0]),true);await p.keyboard.press('Shift+Tab');assert.equal(await p.evaluate(()=>document.activeElement===syyModalFocusables(syyModalStack.at(-1).element).at(-1)),true);
    await p.keyboard.press('Escape');assert.equal(await p.locator('.modal-overlay.active').count(),1);
    await p.locator('#inp_brandId').locator('..').locator('.syy-select-control').click();await p.waitForFunction(()=>document.activeElement.classList.contains('syy-select-search'),{},{timeout:5000});await p.keyboard.press('Escape');
    await p.evaluate(()=>{const box=document.createElement('div');box.className='swal2-container';box.innerHTML='<button id="testSwalButton">Confirm</button>';document.body.appendChild(box);document.getElementById('testSwalButton').focus();});assert.equal(await p.evaluate(()=>document.activeElement.id),'testSwalButton');await p.evaluate(()=>{document.querySelector('.swal2-container').remove();closeModal(syyModalStack.at(-1).element.id);});assert.equal(await trigger.evaluate(x=>x===document.activeElement),true);assert.equal(await p.evaluate(()=>document.querySelector('.page-body').inert),false);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Trusted cross-page deltas update stock without changing negotiated draft and inactive frames do not poll',async()=>{
    const p=await pageFor('index.html');await p.evaluate(()=>switchPage('quotation'));await p.frameLocator('#iframe-quotation').locator('#inpNote').waitFor({state:'attached'});const quote=p.frames().find(f=>f.url().includes('page=quotation'));await quote.waitForFunction(()=>typeof products!=='undefined'&&products.some(product=>product.productCode==='P1'));await quote.evaluate(()=>{addToBasket('P1');basket[0].unitPrice=125;document.getElementById('inpNote').value='Draft';});await p.evaluate(()=>switchPage('stockissue'));await p.frameLocator('#iframe-stockissue').locator('#searchInput').waitFor({state:'attached'});const stock=p.frames().find(f=>f.url().includes('page=stockissue'));await stock.waitForFunction(()=>typeof syyPostParent==='function');await stock.evaluate(()=>syyPostParent({action:'STOCK_DELTA',productStocks:[{productCode:'P1',currentStock:7}]}));await quote.waitForFunction(()=>products[0].currentStock===7&&basket[0].stock===7);assert.deepEqual(await quote.evaluate(()=>[products[0].currentStock,basket[0].stock,basket[0].unitPrice,document.getElementById('inpNote').value]),[7,7,125,'Draft']);assert.equal(await quote.evaluate(()=>syyFreshState.active),false);
    await quote.evaluate(()=>{syyFreshState.lastLoaded=Date.now()-200000;syyFreshState.lastAttempt=0;apiCalls=[];window.dispatchEvent(new Event('focus'));});assert.equal(await quote.evaluate(()=>apiCalls.length),0);await p.evaluate(()=>switchPage('quotation'));await quote.waitForTimeout(40);assert.equal(await quote.evaluate(()=>apiCalls.length),0);await quote.evaluate(()=>{syyReadFresh=true;loadPageData(currentPageYear,null,null,true);syyReadFresh=false;});await quote.waitForFunction(()=>apiCalls.some(x=>x.fn==='getQuotationPageData'));assert.equal(await quote.evaluate(()=>apiCalls.filter(x=>x.fn==='getQuotationPageData').length),1);assert.equal(await quote.locator('#inpNote').inputValue(),'Draft');assert.equal(await quote.evaluate(()=>basket[0].unitPrice),125);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Identical read calls share one RPC and return to both callbacks; saves remain separate',async()=>{
    const p=await pageFor('Quotation.html');await p.evaluate(()=>{apiCalls=[];apiHold='getAllMasterDropdowns';window.received=0;callApi('getAllMasterDropdowns',[],()=>received++);callApi('getAllMasterDropdowns',[],()=>received++);});assert.equal(await p.evaluate(()=>apiCalls.length),1);await p.evaluate(()=>{apiHold='';apiPending.shift()();});assert.equal(await p.evaluate(()=>received),2);await p.evaluate(()=>{callApi('saveCustomer',[{customerName:'A'}],()=>{});callApi('saveCustomer',[{customerName:'A'}],()=>{});});assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='saveCustomer').length),2);assert.deepEqual(p.errors,[]);await p.close();
  });


  await check('Stock cross-browser reconciliation updates basket stock while preserving negotiated quantity/price',async()=>{
    const p=await pageFor('StockIssue.html');await p.evaluate(()=>{addToBasket('P1');basket[0].unitPrice=125;basket[0].qty=1.25;fixtureProduct.currentStock=4;loadProducts();});await p.waitForTimeout(30);assert.deepEqual(await p.evaluate(()=>[basket[0].stock,basket[0].qty,basket[0].unitPrice]),[4,1.25,125]);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Product freshness failure releases busy state and retries with both loading labels completed',async()=>{
    const p=await pageFor('Master_Products.html');await p.evaluate(()=>{syyFreshState.busy=true;apiFailure='getAllProducts';loadTable(true);});await p.waitForTimeout(25);assert.equal(await p.evaluate(()=>syyFreshState.busy),false);assert.match(await p.locator('#recordCountToolbar').innerText(),/โหลดไม่สำเร็จ/);await p.evaluate(()=>{apiFailure='';loadTable(true);});await p.waitForTimeout(30);assert.equal(await p.locator('#recordCountToolbar').innerText(),await p.locator('#recordCount').innerText());assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Fractional quote decrement retains 0.5 and decimal input passes validation',async()=>{
    const p=await pageFor('Quotation.html');await p.evaluate(()=>{addToBasket('P1');setQty('P1','1.5');changeQty('P1',-1);});
    assert.equal(await p.evaluate(()=>basket[0].qty),0.5);assert.equal(await p.locator('.quote-qty').inputValue(),'0.5');
    assert.equal(await p.locator('.quote-qty').evaluate(e=>e.checkValidity()),true);await p.close();
  });
  await check('Dirty quote and stock clear support continuing the draft and explicit discard',async()=>{
    for(const file of ['Quotation.html','StockIssue.html']){
      const p=await pageFor(file);await p.evaluate(()=>{addToBasket('P1');document.getElementById('inpNote').value='Keep draft';Swal.fire=o=>{alerts.push(o);return Promise.resolve({isConfirmed:false});};if(typeof newQuotation==='function')newQuotation();else clearBasket();});
      await p.waitForTimeout(20);assert.equal(await p.evaluate(()=>basket.length),1);assert.equal(await p.locator('#inpNote').inputValue(),'Keep draft');
      await p.evaluate(()=>{Swal.fire=o=>{alerts.push(o);return Promise.resolve({isConfirmed:true});};if(typeof newQuotation==='function')newQuotation();else clearBasket();});
      await p.waitForTimeout(20);assert.equal(await p.evaluate(()=>basket.length),0);assert.equal(await p.locator('#inpNote').inputValue(),'');assert.deepEqual(p.errors,[]);await p.close();
    }
  });
  await check('Quote draft restores invalid raw input, negotiated prices and notes without submitting any write',async()=>{
    const p=await pageFor('Quotation.html');p.on('dialog',dialog=>dialog.accept());
    await p.waitForFunction(()=>syyDrafts.quotation.ready);
    await p.evaluate(()=>{setQuoteDiscount(true);document.getElementById('inpDiscPct').value='7.5';addToBasket('P1');setQty('P1','1.5');setPrice('P1','0');document.getElementById('inpNote').value='Recovered note';document.getElementById('selCustomer').value='C1';document.querySelector('.price-input').value='';syyDraftFlush();});
    assert.equal(await p.evaluate(()=>Object.values(sessionStorage).some(v=>v.includes('test-token'))),false);
    await p.reload();await p.waitForFunction(()=>basket.length===1&&syyDrafts.quotation.ready&&!syyDrafts.quotation.recovering);
    assert.deepEqual(await p.evaluate(()=>[basket[0].qty,basket[0].unitPrice]),[1.5,0]);
    assert.equal(await p.locator('.price-input').inputValue(),'');assert.equal(await p.locator('#inpNote').inputValue(),'Recovered note');
    assert.equal(await p.locator('#quoteDiscountMode').inputValue(),'yes');
    assert.equal(await p.locator('#inpDiscPct').inputValue(),'7.5');
    assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='saveQuotation').length),0);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Draft storage binds the authenticated account and role, expires after eight hours and excludes credentials',async()=>{
    const p=await pageFor('Quotation.html');await p.waitForFunction(()=>syyDrafts.quotation.ready);
    await p.evaluate(()=>{addToBasket('P1');syyDraftFlush();});
    assert.equal(await p.evaluate(()=>!!syyLocalGet('draft','quotation')),true);
    await p.evaluate(()=>document.querySelector('meta[name="syy-owner"]').content='other-account');assert.equal(await p.evaluate(()=>syyLocalGet('draft','quotation')),null);
    await p.evaluate(()=>{document.querySelector('meta[name="syy-owner"]').content='fixture';document.querySelector('meta[name="syy-role"]').content='viewer';});assert.equal(await p.evaluate(()=>syyLocalGet('draft','quotation')),null);
    await p.evaluate(()=>{document.querySelector('meta[name="syy-role"]').content='staff';const key=syyStorageKey('draft','quotation'),r=JSON.parse(sessionStorage.getItem(key));r.at=Date.now()-28800001;sessionStorage.setItem(key,JSON.stringify(r));});
    assert.equal(await p.evaluate(()=>syyLocalGet('draft','quotation')),null);await p.close();
  });
  await check('Invoice close and product image cancel keep dirty drafts when the user continues editing',async()=>{
    for(const file of ['Master_Tax_Invoice.html','Master_Products.html']){
      const p=await pageFor(file);await p.evaluate(()=>openAddModal());await p.locator('.modal-overlay.active').waitFor();await p.evaluate(()=>{Swal.fire=o=>{alerts.push(o);return Promise.resolve({isConfirmed:false});};if(typeof closeInvoiceModal==='function'){document.getElementById('modalBuyerName').value='Unsaved buyer';closeInvoiceModal();}else{stageProductImageNow('fixture','data:image/jpeg;base64,fixture',0);closeProductModal();}});
      await p.waitForTimeout(20);assert.equal(await p.locator('.modal-overlay.active').count(),1);
      assert.equal(await p.evaluate(()=>apiCalls.some(x=>/^(save|commit)/.test(x.fn))),false);assert.deepEqual(p.errors,[]);await p.close();
    }
  });
  await check('Auth expiry settles coalesced reads, preserves the draft and sends no automatic write',async()=>{
    const p=await pageFor('Quotation.html');await p.waitForFunction(()=>syyDrafts.quotation.ready);await p.evaluate(()=>{
      addToBasket('P1');document.getElementById('inpNote').value='Expiry draft';respond=()=>({__authError:true});apiHold='getAuthFixture';
      Swal.fire=o=>{alerts.push(o);return new Promise(()=>{});};window.expiryFailures=0;callApi('getAuthFixture',[],null,()=>expiryFailures++);callApi('getAuthFixture',[],null,()=>expiryFailures++);
      apiHold='';apiPending.shift()();
    });
    assert.equal(await p.evaluate(()=>expiryFailures),2);assert.equal(await p.evaluate(()=>syyPendingReads.size),0);
    assert.equal(await p.evaluate(()=>syyLocalGet('draft','quotation').fields.inpNote),'Expiry draft');
    assert.equal(await p.evaluate(()=>apiCalls.some(x=>/^(save|issue)/.test(x.fn))),false);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Loading resilience: early quote input survives expiry while the initial server request is held',async()=>{
    const p=await context.newPage();await p.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{apiHold='getQuotationPageData';}));
    await p.goto('http://127.0.0.1:'+port+'/?file=Quotation.html');await p.waitForFunction(()=>apiPending.length>0);
    await p.locator('#btnAddQuote').click();await p.locator('#inpNote').fill('Discard this text');await p.evaluate(()=>syyDraftFlush());
    await p.locator('#inpNote').fill('');await p.evaluate(()=>syyDraftFlush());
    assert.equal(await p.evaluate(()=>syyLocalGet('draft','quotation')),null);
    await p.locator('#inpNote').fill('Keep this early note');
    await p.evaluate(()=>{respond=()=>({__authError:true});apiPending[0]();});
    assert.equal(await p.evaluate(()=>syyLocalGet('draft','quotation')?.fields.inpNote),'Keep this early note');
    assert.equal(await p.evaluate(()=>apiCalls.some(({fn})=>/^save/.test(fn))),false);await p.close();
  });
  await check('Draft recovery: fallback navigation preserves both drafts and deletion requires an explicit choice',async()=>{
    const p=await context.newPage();p.on('dialog',dialog=>dialog.accept());
    await p.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{apiHold='getQuotationPageData';}));
    const quote='http://127.0.0.1:'+port+'/?file=Quotation.html',login='http://127.0.0.1:'+port+'/?file=login.html';
    const load=async()=>{await p.goto(quote);await p.waitForFunction(()=>apiPending.length>0);};
    const release=async()=>p.evaluate(()=>{delete window.Swal;apiHold='';apiPending.shift()();});
    await load();await p.locator('#btnAddQuote').click();await p.locator('#inpNote').fill('Older draft');
    const keys=await p.evaluate(()=>{syyDraftFlush();return ['draft','draft-early'].map(kind=>syyStorageKey(kind,'quotation'));});
    const stored=()=>p.evaluate(keys=>keys.map(key=>JSON.parse(sessionStorage.getItem(key))?.value.fields.inpNote??null),keys);
    await load();await release();await p.getByRole('alertdialog',{name:'พบร่างที่ยังไม่บันทึก'}).waitFor();
    await p.goto(login);assert.deepEqual(await stored(),['Older draft',null]);
    await load();await p.locator('#btnAddQuote').click();await p.locator('#inpNote').fill('Newer draft');await p.evaluate(()=>syyDraftFlush());await release();
    await p.getByRole('alertdialog',{name:'พบร่างสองฉบับ'}).waitFor();await p.goto(login);
    assert.deepEqual(await stored(),['Older draft','Newer draft']);
    await load();await release();await p.getByRole('alertdialog',{name:'พบร่างสองฉบับ'}).waitFor();
    await p.evaluate(()=>syyShowSessionExpired());await p.locator('#syySessionExpired').waitFor();
    assert.deepEqual(await stored(),['Older draft','Newer draft']);await p.goto(login);
    await load();await release();await p.getByRole('button',{name:'ใช้ร่างก่อนหน้า'}).click();
    await p.waitForFunction(()=>!syyLocalGet('draft-early','quotation'));assert.deepEqual(await stored(),['Older draft',null]);
    await load();await release();await p.getByRole('button',{name:'ทิ้งร่าง'}).click();
    await p.waitForFunction(()=>!syyLocalGet('draft','quotation'));assert.deepEqual(await stored(),[null,null]);
    assert.equal(await p.evaluate(()=>apiCalls.some(({fn})=>/^save/.test(fn))),false);await p.close();
  });
  await check('Draft recovery: SweetAlert dismissal and failed storage preserve the recoverable versions',async()=>{
    const p=await context.newPage();
    await p.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{apiHold='getQuotationPageData';}));
    await p.goto('http://127.0.0.1:'+port+'/?file=Quotation.html');await p.waitForFunction(()=>apiPending.length>0);
    await p.evaluate(()=>{
      syyLocalSet('draft','quotation',{fields:{inpNote:'Older draft'},basket:[]});
      syyLocalSet('draft-early','quotation',{fields:{inpNote:'Newer draft'},basket:[]});
      Swal.fire=()=>Promise.resolve({isDismissed:true,dismiss:'close'});
      apiHold='';apiPending.shift()();
    });
    await p.waitForFunction(()=>syyDrafts.quotation?.reoffer===true);await p.evaluate(()=>syyDraftFlush());
    const notes=()=>p.evaluate(()=>['draft','draft-early'].map(kind=>syyLocalGet(kind,'quotation')?.fields.inpNote));
    assert.deepEqual(await notes(),['Older draft','Newer draft']);
    await p.evaluate(()=>{
      const set=Storage.prototype.setItem,key=syyStorageKey('draft','quotation');
      Storage.prototype.setItem=function(name,value){if(name===key)throw new DOMException('Full','QuotaExceededError');return set.call(this,name,value);};
      Swal.fire=()=>Promise.resolve({isConfirmed:true});
      window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
    });
    await p.waitForFunction(()=>syyDrafts.quotation.keepSelection===true);
    assert.deepEqual(await notes(),['Older draft','Newer draft']);
    assert.equal(await p.locator('#inpNote').inputValue(),'Newer draft');assert.match(await p.locator('#syyDraftStatus').innerText(),/เก็บร่างไม่สำเร็จ/);await p.close();
  });
  await check('Loading resilience: quote bootstrap does not turn early unsaved input into the clean baseline',async()=>{
    const p=await context.newPage();p.errors=[];p.on('pageerror',error=>p.errors.push(error.message));
    await p.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{apiHold='getQuotationPageData';}));
    await p.goto('http://127.0.0.1:'+port+'/?file=Quotation.html');await p.waitForFunction(()=>apiPending.length>0);
    await p.locator('#btnAddQuote').click();await p.locator('#inpNote').fill('Unsaved through startup');
    await p.evaluate(()=>{apiHold='';apiPending.shift()();});await p.waitForFunction(()=>syyDrafts.quotation.ready);
    await p.evaluate(()=>syyShowSessionExpired());
    assert.equal(await p.evaluate(()=>syyLocalGet('draft','quotation')?.fields.inpNote),'Unsaved through startup');
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Unknown document save retains the draft and a purchase order retries with the same request ID',async()=>{
    for(const file of ['Quotation.html','Master_Tax_Invoice.html','Purchase_Orders.html']){
      const p=await pageFor(file);await p.evaluate(()=>{
        if(typeof saveQuotationNow==='function'){addToBasket('P1');document.getElementById('selCustomer').value='C1';apiFailure='saveQuotation';saveQuotationNow();}
        else if(typeof closeInvoiceModal==='function'){openEditModal('TX1');apiFailure='saveTaxInvoice';handleSubmit();}
        else{pendingConfirmVendor={vendorId:'V1',vendorName:'Vendor',items:[Object.assign({},fixtureProduct,{suggestedQty:1})]};qtyState.P1=1;checkedState.P1=true;document.getElementById('btnConfirmSave').disabled=false;apiFailure='savePurchaseOrder';submitCreateOrder();}
      });await p.waitForFunction(()=>syyUxBusy===0);
      await p.evaluate(()=>{if(typeof saveQuotationNow==='function')saveQuotationNow();else if(typeof closeInvoiceModal==='function')handleSubmit();else submitCreateOrder();});
      if(file==='Purchase_Orders.html'){
        const requests=await p.evaluate(()=>apiCalls.filter(r=>r.fn==='savePurchaseOrder').map(r=>r.args[0].requestId));
        assert.equal(requests.length,2);assert(requests[0]);assert.equal(requests[0],requests[1]);
      }else{
        assert.equal(await p.evaluate(()=>apiCalls.filter(x=>/^save(Quotation|TaxInvoice)$/.test(x.fn)).length),1);
        assert.equal(await p.evaluate(()=>Object.values(syyUnknownWrites).some(Boolean)),true);
      }
      assert.deepEqual(p.errors,[]);await p.close();
    }
  });
  await check('Server search applies exact document number and dates without loading all and retains old data on failure',async()=>{
    const p=await pageFor('Master_Tax_Invoice.html');await p.evaluate(()=>{const old=respond;respond=(fn,args)=>fn==='getTaxInvoiceListData'?{invoices:[Object.assign({},fixtureInvoice,{id:'FOUND',invoiceNo:args[1].search.number})],pageInfo:{hasMore:false,search:args[1].search,year:'2569'}}:old(fn,args);});
    const form=p.locator('.syy-document-search');await form.locator('[name=number]').fill('OLD 100');await form.locator('[name=from]').fill('01/01/2569');await form.locator('button[type=submit]').click();await p.waitForTimeout(25);
    assert.equal(await p.evaluate(()=>invoicesCache[0].id),'FOUND');assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getTaxInvoiceListData').length),1);
    assert.equal(await p.evaluate(()=>apiCalls.find(x=>x.fn==='getTaxInvoiceListData').args[1].search.from),'2026-01-01');
    assert.match(await p.locator('#recordCount').innerText(),/ในช่วงที่เลือก/);assert.equal(await p.locator('#dashStats').innerText(),'');
    await p.evaluate(()=>apiFailure='getTaxInvoiceListData');await form.locator('[name=number]').fill('OTHER');await form.locator('button[type=submit]').click();await p.waitForTimeout(25);
    assert.equal(await p.evaluate(()=>invoicesCache[0].invoiceNo),'OLD 100');assert.equal(await p.evaluate(()=>documentPager.searchOptions().number),'OLD 100');assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Document display windows default to twenty-five rows, preserve unchanged row focus and clean select portals',async()=>{
    for(const file of ['Quotation.html','Master_Tax_Invoice.html','Purchase_Orders.html']){
      const p=await pageFor(file);await p.evaluate(()=>{
        if(typeof quotations!=='undefined'){quotations=Array.from({length:1200},(_,i)=>({id:'Q'+i,quoteNo:'Q '+i,quoteDate:'2026-10-11',customerName:'Buyer',grandTotal:i,status:'ร่าง',items:[]}));renderList();switchTab('list');}
        else if(typeof invoicesCache!=='undefined'){invoicesCache=Array.from({length:1200},(_,i)=>Object.assign({},fixtureInvoice,{id:'T'+i}));renderRows();}
        else{purchaseOrders=Array.from({length:1200},(_,i)=>({poId:'O'+i,orderDate:'2026-10-11',vendorName:'Vendor',status:'Pending',items:[],totalQty:0,totalAmount:0}));renderHistoryTab();switchTab('history');}
      });await p.waitForTimeout(30);
      const body=p.locator('#listBody,#taxBody,#historyTableBody');assert.equal(await body.locator('tr').count(),25);
      await body.locator('button').first().focus();const kept=await body.locator('tr').first().evaluate(row=>{window.retainedRow=row;return true;});assert(kept);
      await p.evaluate(()=>{if(typeof renderList==='function')renderList();else if(typeof renderRows==='function')renderRows();else renderHistoryTab();});
      assert.equal(await p.evaluate(()=>retainedRow.isConnected&&retainedRow.contains(document.activeElement)),true,file);
      for(let i=0;i<4;i++){await p.locator('.syy-display-pages button').last().click();await p.waitForTimeout(10);}
      assert.equal(await body.locator('tr').count(),25);assert((await p.locator('.syy-select-panel').count())<60);
      const before=await p.evaluate(()=>({calls:apiCalls.length,offset:documentPager.offset()}));await p.evaluate(()=>{syyFreshState.active=true;syyFreshState.dirty=true;syyFreshState.lastAttempt=0;syyFreshState.refresh();});await p.waitForTimeout(20);
      assert.equal(await p.evaluate(()=>documentPager.offset()),before.offset);assert.equal(await p.evaluate(()=>apiCalls.length),before.calls);assert.equal(await p.evaluate(()=>documentPager.canRefresh()),false);
      assert.deepEqual(p.errors,[]);await p.close();
    }
  });
  await check('Filtered quotation empty state and partial invoice count are honest',async()=>{
    const p=await pageFor('Quotation.html');await p.evaluate(()=>{quotations=[{id:'Q1',status:'ร่าง',grandTotal:1}];setListFilter('ปิดงาน-ขายสำเร็จ');});assert.match(await p.locator('#listBody').innerText(),/ตามตัวกรอง/);await p.close();
    const invoice=await pageFor('Master_Tax_Invoice.html');await invoice.evaluate(()=>{documentPager.reset({hasMore:true,nextCursor:'next'});renderRows();});assert.match(await invoice.locator('#recordCount').innerText(),/โหลดแล้ว/);assert.doesNotMatch(await invoice.locator('#recordCount').innerText(),/ทั้งหมด/);await invoice.close();
  });
  await check('Accessible selects, toast announcements and invalid-field focus work with keyboard input',async()=>{
    const p=await pageFor('Quotation.html');await p.locator('#btnAddQuote').click();assert.equal(await p.locator('.syy-select-control:not([aria-label])').count(),0);
    await p.evaluate(()=>toast('Done'));assert.equal(await p.locator('.toast').last().getAttribute('role'),'status');
    await p.evaluate(()=>saveQuotationNow());assert.equal(await p.evaluate(()=>document.activeElement.id),'selCustomer-control');
    assert.equal(await p.locator('#selCustomer').getAttribute('aria-invalid'),'true');
    await p.locator('#selCustomer-control').press('Enter');assert.equal(await p.locator('#selCustomer-control').getAttribute('aria-expanded'),'true');
    const search=p.locator('.syy-select-panel[data-syy-open=true] input');await search.press('Escape');assert.equal(await p.evaluate(()=>document.activeElement.id),'selCustomer-control');
    await p.locator('#selCustomer-control').press('Enter');await p.locator('.syy-select-panel[data-syy-open=true] .syy-select-option').filter({hasText:'Buyer'}).click();
    assert.equal(await p.locator('#selCustomer-control').getAttribute('aria-invalid'),null);assert.equal(await p.locator('#selCustomer').getAttribute('aria-invalid'),null);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Mobile document cards expose buyer, date and amounts without horizontal navigation and retain touch targets',async()=>{
    for(const width of [320,390]){
      const p=await pageFor('Master_Tax_Invoice.html');await p.setViewportSize({width,height:900});await p.waitForTimeout(180);
      const row=p.locator('#taxBody tr').first();assert.match(await row.innerText(),/Buyer/);assert.match(await row.innerText(),/107/);
      const bounds=await row.boundingBox();assert(bounds.x>=0&&bounds.x+bounds.width<=width+1);
      const cells=await row.locator('td').all();for(const cell of cells){const box=await cell.boundingBox();assert(box.x+box.width<=width+1);}
      const button=await row.locator('button').first().boundingBox();assert(button.width>=43.99&&button.height>=43.99,JSON.stringify(button));
      await p.screenshot({path:path.join(output,'invoice-cards-'+width+'.png')});assert.deepEqual(p.errors,[]);await p.close();
    }
  });
  await check('Stock-to-invoice button describes the draft step and never saves an invoice automatically',async()=>{
    const p=await pageFor('StockIssue.html');assert.match(await p.locator('button[onclick="confirmIssue(true)"]').innerText(),/เปิดร่าง/);
    await p.evaluate(()=>{const old=respond;respond=(fn,args)=>fn==='issueStock'?{success:true,docNo:'OUT-1',results:[],productStocks:[{productCode:'P1',currentStock:9}]}:old(fn,args);addToBasket('P1');confirmIssue(true);});await p.waitForTimeout(25);
    assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='saveTaxInvoice').length),0);assert.equal(await p.evaluate(()=>basket.length),0);await p.close();
  });
  await check('Long Thai multi-page print keeps saved totals and complete item numbering without overflowing A4',async()=>{
    const p=await pageFor('Master_Tax_Invoice.html');
    const documentTitle='ใบกำกับภาษี/ใบส่งของ (ต้นฉบับ)';
    const footerFits=page=>page.evaluate(el=>{
      const rect=el.getBoundingClientRect(),footer=el.querySelector('.invoice-page-end').getBoundingClientRect();
      const table=el.querySelector('.print-items-table').getBoundingClientRect();
      return footer.top>=table.bottom-1&&Math.abs(rect.bottom-footer.bottom-parseFloat(getComputedStyle(el).paddingBottom))<2;
    });
    await p.evaluate(()=>openViewModal('TX1'));
    const single=p.locator('#printArea .a4-page');
    assert.equal(await single.count(),1);
    assert.equal(await single.locator('.print-doc-title').textContent(),documentTitle);
    assert.deepEqual((await single.locator('.print-totals-table .line').allTextContents()).map(s=>s.trim()),['มูลค่าสินค้า100.00','ภาษีมูลค่าเพิ่ม7.00','ยอดสุทธิ107.00']);
    assert(await footerFits(single));
    await p.evaluate(()=>{closeViewModal();window.longInvoice=Object.assign({},fixtureInvoice,{items:Array.from({length:40},(_,i)=>({name:'สินค้า '+i+' '+('ชื่ออะไหล่ภาษาไทยยาวมาก '.repeat(20)),qty:0.5,unit:'ชิ้น',unitPrice:100})),subtotal:2000,vatAmount:140,grandTotal:2140});openViewModal('TX1',longInvoice);longInvoice.grandTotal=999999;});
    const pages=p.locator('#printArea .a4-page');assert((await pages.count())>3);
    assert.deepEqual(await pages.locator('.print-doc-title').allTextContents(),Array(await pages.count()).fill(documentTitle));
    assert.equal(await p.evaluate(()=>currentPrintInvoice.grandTotal),2140);
    const numbers=await p.locator('#printArea tbody .col-no').allTextContents();assert.deepEqual(numbers.map(Number),Array.from({length:40},(_,i)=>i+1));
    assert.match(await p.locator('#printArea').innerText(),/2,140/);for(const page of await pages.all())assert((await page.evaluate(el=>el.scrollHeight))<=1130);
    assert.equal(await pages.locator('.print-sign-row').count(),1);
    assert.equal(await pages.last().locator('.print-sign-row').count(),1);
    assert(await footerFits(pages.last()));
    await p.emulateMedia({media:'print'});
    assert(await footerFits(pages.last()));
    const pdf=await p.pdf({format:'A4',printBackground:true,preferCSSPageSize:true});
    assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length,await pages.count());
    await p.emulateMedia({media:'screen'});
    await p.evaluate(()=>{closeViewModal();openViewModal('TX1',{...fixtureInvoice,items:[{name:'รายการทดสอบความยาวไทย '.repeat(750),qty:1,unit:'ชิ้น',unitPrice:100}]});});
    assert((await pages.count())>1);
    assert.equal(await pages.locator('tbody .col-no').allTextContents().then(a=>a.filter(Boolean).join(',')),'1');
    assert.equal(await pages.locator('tbody .col-amount').allTextContents().then(a=>a.filter(Boolean).length),1);
    await p.emulateMedia({media:'print'});
    assert.equal((await p.pdf({format:'A4',preferCSSPageSize:true})).toString('latin1').match(/\/Type\s*\/Page\b/g).length,await pages.count());
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Browser Back restores the active document frame and keeps its draft',async()=>{
    const p=await pageFor('index.html');await p.evaluate(()=>switchPage('quotation'));const frame=p.frameLocator('#iframe-quotation');await frame.locator('#btnAddQuote').click();await frame.locator('#inpNote').fill('Back keeps draft');
    await p.evaluate(()=>switchPage('products'));await p.goBack();await p.waitForTimeout(40);
    assert.equal(await p.evaluate(()=>syyNavCurrent),'quotation');assert.equal(await frame.locator('#inpNote').inputValue(),'Back keeps draft');assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Login success redirects immediately without a timed popup',async()=>{
    const p=await pageFor('login.html');await p.evaluate(()=>{window.redirectedToken='';redirectToHome=token=>window.redirectedToken=token;showLoginSuccessThenRedirect('fixture-login');});
    assert.equal(await p.evaluate(()=>redirectedToken),'fixture-login');assert.equal(await p.evaluate(()=>alerts.length),0);await p.close();
  });
  await check('Asynchronous login, OTP and forced-password open index automatically under Apps Script sandbox',async()=>{
    for(const flow of ['login','otp','password']){
      const p=await context.newPage();p.errors=[];p.on('pageerror',e=>p.errors.push(e.message));
      const outerUrl='http://127.0.0.1:'+port+'/?fixture=login-sandbox';await p.goto(outerUrl);
      const frame=p.frames().find(f=>f.url().includes('file=login.html'));await frame.waitForFunction(()=>typeof doLogin==='function');
      const token='fixture-session';
      await frame.evaluate(({flow,html,token})=>{
        window.loginResponse=flow==='otp'?{needOtp:true}:flow==='password'?{needPasswordChange:true,tempToken:'fixture-temp'}:{success:true,token,homeHtml:html};
        const original=respond;respond=(fn,args)=>fn==='getHomeScreen'?html:fn==='authLogin'||fn==='authChangePasswordForced'?loginResponse:original(fn,args);
        google.script.history={replace(state,params){if(params)window.appHistory={state,params};},setChangeHandler(){}};
        document.getElementById('inpUsername').value='fixture';document.getElementById('inpPassword').value='fixture-password';
        // The iframe disallows top navigation regardless of RPC completion timing.
        doLogin({preventDefault(){}});
      },{flow,token,html:render('index.html','staff','',{authToken:token})});
      if(flow!=='login'){
        await frame.locator(flow==='otp'?'#viewOtp.active':'#viewForcePassword.active').waitFor();assert.equal(p.url(),outerUrl);
        await frame.evaluate(({flow,token})=>{
          loginResponse={success:true,token};
          if(flow==='otp'){document.getElementById('inpOtp').value='123456';doLoginWithOtp({preventDefault(){}});}
          else{document.getElementById('inpForceNewPassword').value='fixture-new-password';document.getElementById('inpForceConfirmPassword').value='fixture-new-password';doForceChangePassword({preventDefault(){}});}
        },{flow,token});
      }
      await frame.locator('#menu-products').waitFor({state:'visible'});
      assert.equal(p.url(),outerUrl);assert.equal(await frame.locator('#loginContinue,#viewLogin').count(),0);
      assert.equal(await frame.evaluate(()=>appHistory.params.page),'home');
      assert.equal(await frame.evaluate(()=>appHistory.params.token),undefined);
      assert.equal(await frame.evaluate(()=>pendingPassword),'');
      await frame.waitForFunction(()=>apiCalls.some(x=>x.fn==='getDashboardBootstrap'));
      assert.equal(await frame.evaluate(()=>apiCalls.filter(x=>x.fn==='getHomeScreen').length),flow==='login'?0:1);
      assert.deepEqual(p.errors,[]);await p.close();
    }
  });
  await check('Rejected login and RPC failure remain on login and never enter index',async()=>{
    const p=await pageFor('login.html');await p.evaluate(()=>{
      const original=respond;respond=(fn,args)=>fn==='authLogin'?{success:false,message:'fixture rejected'}:original(fn,args);
      document.getElementById('inpUsername').value='fixture';document.getElementById('inpPassword').value='fixture-password';doLogin({preventDefault(){}});
    });await p.locator('#loginAlert.error.show').waitFor();assert.match(await p.locator('#loginAlert').innerText(),/fixture rejected/);assert(new URL(p.url()).searchParams.has('file'));
    await p.evaluate(()=>{apiFailure='authLogin';doLogin({preventDefault(){}});});await p.waitForFunction(()=>document.getElementById('loginAlert').innerText.includes('mock network failure'));
    assert.equal(await p.locator('#btnLogin').isEnabled(),true);assert.equal(await p.locator('#viewLogin.active').count(),1);assert(new URL(p.url()).searchParams.has('file'));assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Login opening recovers a stalled home request and email reset returns to login inside the sandbox',async()=>{
    const p=await context.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
    await p.clock.install();await p.goto('http://127.0.0.1:'+port+'/?fixture=login-sandbox');
    const frame=p.frames().find(f=>f.url().includes('file=login.html'));
    await frame.waitForFunction(()=>typeof redirectToHome==='function');
    await frame.evaluate(()=>{apiHold='getHomeScreen';redirectToHome('mock-session');});
    assert.equal(await frame.locator('#openingRetry').isVisible(),false);
    await p.clock.fastForward(16000);await frame.locator('#openingRetry').click();
    await frame.evaluate(()=>{apiPending.shift()();});
    assert.equal(await frame.locator('#openingRetry').isVisible(),false);
    await frame.evaluate(html=>{const previous=respond;respond=(name,args)=>name==='getHomeScreen'?html:previous(name,args);apiHold='';apiPending.shift()();},render('index.html','staff'));
    await frame.locator('#menu-products').waitFor();
    await p.goto('http://127.0.0.1:'+port+'/?fixture=login-sandbox');
    const resetFrame=p.frames().find(f=>f.url().includes('file=login.html'));
    await resetFrame.evaluate(()=>{
      showView('viewResetFromEmail');document.getElementById('resetFromEmailForm').style.display='block';RESET_TOKEN='mock-reset';
      document.querySelectorAll('#resetFromEmailForm input[type=password]').forEach(el=>{el.value='Mock-password-1';});
      document.getElementById('btnResetFromEmail').click();
    });
    await resetFrame.locator('#viewLogin.active').waitFor();
    assert.equal(await resetFrame.evaluate(()=>RESET_TOKEN),'');assert.deepEqual(errors,[]);await p.close();
  });
  await check('Product type shows genuine, replacement and pending with older column preferences and viewer access',async()=>{
    const p=await pageFor('Master_Products.html','viewer');await p.evaluate(()=>{
      localStorage.setItem(productColumnPrefKey,JSON.stringify({version:PRODUCT_PREF_VERSION,visibleColumns:['productCode','productName','currentStock','actions'],pageSize:50}));
    });await p.reload();await p.waitForTimeout(100);await p.evaluate(()=>{
      productsCache=['แท้','เทียบ','PENDING'].map((partType,i)=>Object.assign({},fixtureProduct,{id:'TYPE'+i,productCode:'TYPE'+i,partType}));
      document.getElementById('tableSearchInput').value='';XLF.clearAll('products');filterAndRenderTable();
    });assert.equal(await p.evaluate(()=>pageSize),50);assert.equal(await p.evaluate(()=>visibleProductColumns.includes('image')),false);
    assert.match(await p.locator('#productThead').innerText(),/แท้ \/ เทียบ/);
    assert.deepEqual(await p.evaluate(()=>{const column=visibleProductColumns.indexOf('partType');return Array.from(document.getElementById('productBody').rows).map(row=>row.cells[column].innerText.trim());}),['แท้','เทียบ','รอดำเนินการ']);
    assert.equal(await p.locator('#productBody .edit,#productBody .del').count(),0);
    await p.evaluate(()=>{pendingProductColumns=normalizeProductColumns(PRODUCT_COLUMN_PRESETS.sales.columns);saveProductColumnPreference();});assert.equal(await p.evaluate(()=>visibleProductColumns.includes('partType')),true);
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Product and document table footers fit the viewport and stay reachable on small screens without extra reads',async()=>{
    for(const file of ['Master_Products.html','Quotation.html','Master_Tax_Invoice.html','Purchase_Orders.html','StockIssue.html']){
      const p=await pageFor(file);await p.evaluate(()=>{
        if(document.getElementById('productBody')){productsCache=Array.from({length:200},(_,i)=>Object.assign({},fixtureProduct,{id:'P'+i,productCode:'P'+i,partType:i%2?'แท้':'เทียบ'}));document.getElementById('tableSearchInput').value='';XLF.clearAll('products');filterAndRenderTable();SYYSelect.refresh(document);}
        else if(typeof quotations!=='undefined'){quotations=Array.from({length:120},(_,i)=>({id:'Q'+i,quoteNo:'Q '+i,quoteDate:'2026-10-11',customerName:'Buyer',grandTotal:i,status:'ร่าง',items:[]}));listStatusFilter='';renderList();switchTab('list');}
        else if(typeof invoicesCache!=='undefined'){invoicesCache=Array.from({length:120},(_,i)=>Object.assign({},fixtureInvoice,{id:'T'+i}));renderRows();}
        else if(typeof purchaseOrders!=='undefined'){purchaseOrders=Array.from({length:120},(_,i)=>({poId:'O'+i,orderDate:'2026-10-11',vendorName:'Vendor',status:'Pending',items:[],totalQty:0,totalAmount:0}));historyStatusFilter='all';renderHistoryTab();switchTab('history');}
        else{fixtureMovements=Array.from({length:80},(_,i)=>({id:'M'+i,docNo:'MV'+i,type:'OUT',productCode:'P1',productName:'Test Part',qty:1,timestamp:'2026-10-11T05:00:00Z'}));switchTab('history');}
      });
      if(file==='StockIssue.html'){
        await p.locator('#mvAll').click();
        await p.waitForFunction(()=>mvPage.complete&&!mvPage.busy);
      }
      await p.waitForTimeout(80);const before=await p.evaluate(()=>apiCalls.length);
      for(const size of [{width:1365,height:720},{width:1920,height:1080},{width:390,height:568},{width:320,height:420}]){
        await p.setViewportSize(size);await p.evaluate(()=>{window.scrollTo(0,0);syyFitTableFooters();});await p.waitForTimeout(80);
        const footer=p.locator('.syy-table-footer:visible').first(),wrap=p.locator('.syy-table-viewport:visible').first();assert.equal(await footer.count(),1,file);
        if(size.width>=1365){const rect=await footer.boundingBox();assert(rect.y+rect.height<=size.height+1,file+' desktop footer '+JSON.stringify(rect));}
        await footer.scrollIntoViewIfNeeded();const rect=await footer.boundingBox();assert(rect.y>=-1&&rect.y+rect.height<=size.height+1,file+' footer '+JSON.stringify(rect));assert(rect.x>=-1&&rect.x+rect.width<=size.width+1,file+' footer width');
        assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,file+' horizontal overflow');
        const atBottom=await wrap.evaluate(el=>{el.scrollTop=el.scrollHeight;return el.scrollTop;});assert(atBottom>0,file+' independently scrolls rows');
        const next=p.locator('#btnNextPage:visible,.syy-display-pages button:visible').last();if(await next.count()&&await next.isEnabled()){await next.click();await p.waitForTimeout(20);}
        if(file==='Master_Products.html'&&(size.width===1365||size.width===390))await p.screenshot({path:path.join(output,'product-footer-'+size.width+'.png')});
      }
      assert.equal(await p.evaluate(()=>apiCalls.length),before,file+' viewport/display paging must not request data');assert.deepEqual(p.errors,[]);await p.close();
    }
  });
  await check('Year, status and server-search scope survive reload with no background Load All',async()=>{
    const p=await pageFor('Quotation.html');p.on('dialog',dialog=>dialog.accept());
    await p.waitForFunction(()=>syyViews.quotation?.ready);
    await p.evaluate(()=>{syyLocalSet('view','quotation-year',2568);setListFilter('ร่าง');syyViewFlush();syyLocalSet('view','quotations',{search:{number:'ARCHIVE',from:'2025-01-01',to:'2025-12-31'}});});
    await p.reload();await p.waitForFunction(()=>syyViews.quotation?.ready);assert.equal(await p.evaluate(()=>currentPageYear),2568);assert.equal(await p.evaluate(()=>listStatusFilter),'ร่าง');
    const searchCall=await p.evaluate(()=>apiCalls.find(x=>x.fn==='getQuotationListData'));assert.equal(searchCall.args[1].search.number,'ARCHIVE');assert.equal(searchCall.args[1].pageSize,50);
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('XLSX exports only filtered rows, reports the count and performs no Firestore read',async()=>{
    const p=await pageFor('Master_Products.html');await p.evaluate(()=>{filteredProducts=['=unsafe formula','\t=unsafe formula','  +unsafe formula','safe name'].map(productName=>Object.assign({},fixtureProduct,{productName}));window.exportedBlob=null;URL.createObjectURL=blob=>{exportedBlob=blob;return 'blob:fixture';};HTMLAnchorElement.prototype.click=function(){};window.readsBefore=apiCalls.length;exportAllProductFields();});
    const sheet=await p.evaluate(()=>exportedBlob.text());assert(sheet.startsWith('PK'));assert(sheet.includes('=unsafe formula'));assert(!sheet.includes('<f>'));assert(sheet.includes('state="frozen"'));assert.equal((sheet.match(/<row r=/g)||[]).length,5);
    assert.match(await p.locator('#toastWrap').innerText(),/4 รายการตามตัวกรอง/);assert.equal(await p.evaluate(()=>apiCalls.length),await p.evaluate(()=>readsBefore));assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('PDF generation keeps the saved snapshot and guards closing or changing the document mid-render',async()=>{
    const p=await pageFor('Master_Tax_Invoice.html');await p.evaluate(()=>{
      openViewModal('TX1');window.pdfRenders=[];window.pdfSaved='';window.canvasRelease=null;
      html2canvas=()=>new Promise(resolve=>{canvasRelease=()=>resolve({width:794,height:1123,toDataURL:()=> 'data:image/png;base64,fixture'});});
      window.jspdf={jsPDF:function(){this.internal={pageSize:{getWidth:()=>210,getHeight:()=>297}};this.addImage=()=>pdfRenders.push('image');this.addPage=()=>{};this.save=name=>pdfSaved=name;}};
      downloadInvoiceFile();closeViewModal();openViewModal('TX1',Object.assign({},fixtureInvoice,{invoiceNo:'OTHER'}));
    });assert.equal(await p.evaluate(()=>invoicePdfBusy),true);assert.equal(await p.evaluate(()=>currentPrintInvoice.invoiceNo),'SYY 0001/10/69');
    await p.evaluate(()=>canvasRelease());await p.waitForTimeout(20);assert.equal(await p.evaluate(()=>invoicePdfBusy),false);assert.match(await p.evaluate(()=>pdfSaved),/SYY-0001-10-69/);assert.equal(await p.evaluate(()=>pdfRenders.length),1);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Logout removes ordinary drafts but retains the original unknown stock request ID',async()=>{
    const p=await pageFor('StockIssue.html');await p.evaluate(()=>{addToBasket('P1');syyDraftFlush();issueRetry={uncertain:true,payload:{requestId:'REQUEST-KEEP',items:[],reason:'ขายหน้าร้าน'}};rememberIssue();syyClearAccountState();window.syyIntentionalExit=true;syyDraftFlush();});
    assert.equal(await p.evaluate(()=>syyLocalGet('draft','stockissue')),null);assert.equal(await p.evaluate(()=>JSON.parse(sessionStorage.getItem(issueStorageKey)).request.payload.requestId),'REQUEST-KEEP');await p.close();
  });
  await check('Saved quote print retains Thai customer branch, totals and all long-name rows across measured pages',async()=>{
    const p=await pageFor('Quotation.html');await p.evaluate(()=>{
      quotations=[{id:'Q-PRINT',quoteNo:'QT 40',status:'ร่าง',quoteDate:'2026-10-11',validUntil:'2026-10-26',validDays:15,customerId:'C1',customerName:'ผู้ซื้อจากเอกสาร',customerBranch:'สาขาเดิม',customerAddress:'ที่อยู่เดิม',discPct:0,subtotal:2000,discAmount:0,vat:140,grandTotal:2140,
        items:Array.from({length:40},(_,i)=>({productCode:'P'+i,productName:'รายการ '+i+' '+('ชื่อภาษาไทยยาวมาก '.repeat(15)),qty:0.5,unitPrice:100,costPrice:50}))}];renderList();window.print=()=>{window.printInvoked=true;};
    });await p.locator('#listBody .print').click();assert.equal(await p.evaluate(()=>!!window.printInvoked),false);
    assert.equal(await p.locator('#printArea').isVisible(),true);await p.locator('#quotePrint').click();assert.equal(await p.evaluate(()=>printInvoked),true);await p.emulateMedia({media:'print'});assert((await p.locator('#printArea .a4-page').count())>4);assert.match(await p.locator('#printArea').innerText(),/สาขาเดิม/);assert.match(await p.locator('#printArea').innerText(),/2,140/);
    assert.equal(await p.locator('#printArea tbody tr').count(),40);for(const page of await p.locator('#printArea .a4-page').all())assert((await page.evaluate(el=>el.scrollHeight))<=1130);
    const pages=await p.locator('#printArea .a4-page').count();
    const pdf=await p.pdf({format:'A4',preferCSSPageSize:true});assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length,pages);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Quotation print keeps totals and signatures on the last A4 page with oversized text',async()=>{
    const p=await pageFor('Quotation.html');
    const text='ทดสอบข้อความภาษาไทยที่ยาวเกินหนึ่งหน้ากระดาษ '.repeat(220)+'ข้อความสุดท้าย';
    for(const field of ['none','name','note']){
      await p.evaluate(({field,text})=>{
        quotations=[{id:'Q1',quoteNo:'QT-1',status:'ร่าง',quoteDate:'2026-10-18',validDays:15,customerName:'ลูกค้าทดสอบ',
          discPct:10,subtotal:300,discAmount:30,vat:18.9,grandTotal:288.9,note:field==='note'?text:'',
          items:[{productCode:'P1',partNumber:'PN-1',productName:field==='name'?text:'อะไหล่',qty:2,unitPrice:150}]}];
        renderList();
        window.print=()=>{window.previewRequested=true;};
      },{field,text});
      const calls=await p.evaluate(()=>apiCalls.length);
      await p.locator('#listBody .print').click();
      await p.locator('#quotePrint').click();
      await p.emulateMedia({media:'print'});
      await p.evaluate(()=>document.fonts.ready);
      const pages=p.locator('#printArea .a4-page');
      const count=await pages.count();
      if(field==='none')assert.equal(count,1);else assert(count>1);
      const final=pages.last();
      assert.equal(await pages.locator('.print-totals-row').count(),1);
      assert.equal(await pages.locator('.print-sign-row').count(),1);
      assert.equal(await final.locator('.print-sign-row').count(),1);
      assert.equal(await final.locator('.print-totals-table .grand').innerText(),'ยอดสุทธิ\n288.90');
      assert.equal(await final.locator('.print-totals-table .line span').nth(4).innerText(),'ภาษีมูลค่าเพิ่ม');
      assert.equal(await pages.locator('tbody .col-no').allTextContents().then(values=>values.filter(Boolean).join(',')),'1');
      const fieldSelector=field==='name'?'.quote-print-description':'.quote-print-note > div';
      if(field!=='none')assert((await pages.locator(fieldSelector).allTextContents()).join('').startsWith(text));
      const bottomGap=await final.evaluate(el=>el.getBoundingClientRect().bottom-el.querySelector('.quote-page-end').getBoundingClientRect().bottom);
      assert(bottomGap<=1);
      const pdf=await p.pdf({format:'A4',preferCSSPageSize:true});
      assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length,count);
      assert.equal(await p.evaluate(()=>window.previewRequested),true);
      assert.equal(await p.evaluate(()=>apiCalls.length),calls);
      await p.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
      await p.emulateMedia({media:'screen'});
      await p.locator('#quoteBack').click();
    }
    assert.deepEqual(p.errors,[]);
    await p.close();
  });
  await check('10,000-row catalog preserves Viewer search, global facets, local pagination, export and retry',async()=>{
    const {setup,plain}=require('./support/services.cjs'),s=setup();
    for(let i=0;i<10000;i++)s.put('Master_Products/P'+String(i).padStart(5,'0'),{Product_Name:'อะไหล่ '+i,Part_Type:i%2?'แท้':'เทียบ',Barcode:'BC'+i,Current_Stock:10,Min_Stock:2,Cost_Price:i,Selling_Price:i+10});
    const p=await pageFor('Master_Products.html','viewer');
    await p.exposeFunction('catalogRpc',async(fn,args)=>plain(s.c[fn+'_'](...args)));
    await p.evaluate(()=>{
      const original=respond;respond=(fn,args)=>['getAllProducts','getProductCatalogPage','getProductCatalogFacets','getProductById','getProductImageBatch'].includes(fn)?catalogRpc(fn,args):original(fn,args);
      // The real gateway asynchronously serializes the result; retain this behavior for the VM-backed fixture.
      google.script.run.withSuccessHandler=function(ok){
        return {withFailureHandler:function(fail){
          return {apiGateway:function(token,fn,args){
            apiCalls.push({fn,args});
            if(apiFailure===fn){fail({message:'mock network failure'});return;}
            Promise.resolve(respond(fn,args)).then(ok,fail);
          }};
        }};
      };
      syyViewPreference('products:size',100);pageSize=100;currentPage=1;XLF.clearAll('products');document.getElementById('tableSearchInput').value='';loadTable(true);
    });
    await p.waitForFunction(()=>productsCache.length===10000&&!productLoading);
    assert.equal(await p.locator('#productBody tr').count(),100);
    assert.match(await p.locator('#paginationInfo').innerText(),/1 - 100/);assert.match(await p.locator('#recordCountToolbar').innerText(),/10000/); const baselineCalls=await p.evaluate(()=>apiCalls.length);
    await p.locator('#btnNextPage').click();assert.equal(await p.evaluate(()=>visibleProductRows()[0].productCode),'P00100');await p.locator('#btnPrevPage').click();assert.equal(await p.evaluate(()=>visibleProductRows()[0].productCode),'P00000');
    await p.locator('#tableSearchInput').fill('BC9999');await p.waitForFunction(()=>filteredProducts.length===1);assert.match(await p.locator('#productBody').innerText(),/อะไหล่ 9999/);
    await p.locator('[data-xlf-col="productName"]').click();await p.waitForSelector('.xlf-popover');
    assert.equal(await p.locator('.xlf-item').count(),200);
    await p.locator('.xlf-search').fill('อะไหล่ 9998');assert.equal(await p.locator('.xlf-item').count(),1);await p.evaluate(()=>XLF.closePopover());
    // Export every match, including rows not loaded in the table, with the real cursor implementation.
    await p.locator('#tableSearchInput').fill('อะไหล่ 99');await p.waitForFunction(()=>filteredProducts.length===111); assert.equal(await p.evaluate(()=>apiCalls.length),baselineCalls);
    const download=p.waitForEvent('download');await p.evaluate(()=>exportAllProductFields());const file=await download;
    const sheet=fs.readFileSync(await file.path(),'utf8');assert(file.suggestedFilename().endsWith('.xlsx'));assert.equal((sheet.match(/<row r=/g)||[]).length,112);assert.match(sheet,/P09999/);
    assert.equal(await p.evaluate(()=>apiCalls.some(x=>/^(save|delete|issue)/.test(x.fn))),false);
    await p.evaluate(()=>{apiFailure='getAllProducts';loadTable(true);});await p.waitForFunction(()=>document.getElementById('toastWrap')?.innerText.includes('ข้อมูลเดิม'));assert.match(await p.locator('#productBody').innerText(),/อะไหล่/);
    await p.evaluate(()=>{apiFailure='';loadTable(true);});await p.waitForFunction(()=>filteredProducts.length===111&&document.querySelectorAll('#productBody tr').length===100);
    await p.screenshot({path:path.join(output,'catalog-10000-viewer.png')});assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('10,000 POS matches start at 100 rows and append on scroll or keyboard without catalog reads',async()=>{
    const p=await pageFor('StockIssue.html');
    await p.evaluate(()=>{
      products=Array.from({length:10000},(_,i)=>Object.assign({},fixtureProduct,{id:'P'+i,productCode:'P'+i,barcode:'BC'+i,productName:'สินค้า '+String(i).padStart(5,'0'),_imageLoaded:true}));
      selIdx=0;renderResults();
    });
    assert.equal(await p.locator('#resultList .res-row').count(),100);assert.equal(await p.evaluate(()=>results.length),10000);const reads=await p.evaluate(()=>apiCalls.filter(c=>c.fn==='getAllProducts').length);
    await p.evaluate(()=>{window.firstPosRow=document.querySelector('#resultList .res-row');const list=document.getElementById('resultList');list.scrollTop=list.scrollHeight;});await p.waitForFunction(()=>resultRenderedCount>=200);
    assert(await p.evaluate(()=>firstPosRow===document.querySelector('#resultList .res-row')));assert.equal(await p.locator('#resultCount button').count(),0);
    await p.evaluate(()=>{selIdx=resultRenderedCount-1;moveSel(1);});assert(await p.evaluate(()=>resultRenderedCount>selIdx));
    assert.equal(await p.evaluate(()=>apiCalls.filter(c=>c.fn==='getAllProducts').length),reads);
    await p.locator('#searchInput').fill('BC9999');await p.locator('#searchInput').press('Enter');assert.equal(await p.evaluate(()=>basket[0].productCode),'P9999');
    await p.screenshot({path:path.join(output,'catalog-10000-pos.png')});assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('compact catalog RPC decoding preserves zero values, IDs, Unicode and nested document bootstraps',async()=>{
    const p=await pageFor('Quotation.html');
    await p.evaluate(()=>{
      respond=()=>({products:{catalogFormat:1,fields:['productCode','productName','sellingPrice','currentStock','carIds'],rows:[['Pท้าย','ชื่อไทย',0,0,['CAR1']]]}});
      callApi('getQuotationPageData',[],value=>{window.decodedCatalog=value.products;});
    });
    await p.waitForFunction(()=>window.decodedCatalog);assert.deepEqual(await p.evaluate(()=>({id:decodedCatalog[0].id,price:decodedCatalog[0].sellingPrice,stock:decodedCatalog[0].currentStock,cars:decodedCatalog[0].carIds})),{id:'Pท้าย',price:0,stock:0,cars:['CAR1']});
    await p.evaluate(()=>{
      respond=()=>({catalogFormat:1,fields:['productCode'],rows:[null]});window.decodeFailures=0;
      callApi('getAllProducts',[],()=>{throw Error('malformed result accepted');},()=>decodeFailures++);
      callApi('getAllProducts',[],()=>{throw Error('malformed duplicate accepted');},()=>decodeFailures++);
    });
    await p.waitForFunction(()=>decodeFailures===2);assert.equal(await p.evaluate(()=>syyPendingReads.size),0);
    await p.evaluate(()=>{respond=()=>({catalogFormat:1,fields:['productCode'],rows:[['RECOVERED']]});callApi('getAllProducts',[],rows=>window.recoveredCatalog=rows);});
    await p.waitForFunction(()=>window.recoveredCatalog);assert.equal(await p.evaluate(()=>recoveredCatalog[0].id),'RECOVERED');assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('XLFilter reads choices from the loaded catalog and never calls catalog facets',async()=>{
    const p=await pageFor('Master_Products.html');
    const before=await p.evaluate(()=>apiCalls.length);
    await p.locator('#productThead [data-xlf-col="partType"]').click();
    await p.waitForSelector('.xlf-item');
    assert.equal(await p.locator('.xlf-popover[aria-busy="true"]').count(),0);
    assert.equal(await p.evaluate(()=>apiCalls.length),before);
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('business cache makes ten real browser reads one RPC and explicit refresh bypasses reuse',async()=>{
    const p=await pageFor('Master_Brands.html');
    const result=await p.evaluate(async()=>{
      syyClearReadCache();respond=()=>({__syyCache:1,version:'brands-v1',data:[{id:'B1',Name:'Honda'}]});var start=apiCalls.length;
      function read(options){return new Promise((resolve,reject)=>callApi('getBrands',[],resolve,reject,options));}
      var first=await read();first[0].Name='unsaved';for(var i=0;i<9;i++){var rows=await read();if(rows[0].Name!=='Honda')throw Error('shared snapshot was mutated');}
      var repeated=apiCalls.length-start;await read({fresh:true});return {repeated:repeated,total:apiCalls.length-start};
    });assert.deepEqual(result,{repeated:1,total:2});assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('product image viewer closes repeatedly for every role and viewport, restores modal focus/scroll, traps keys and cancels drag',async()=>{
    for(const role of ['viewer','staff','admin'])for(const width of [1365,640,390,320]){
      const touch=width<=640?await browser.newContext({hasTouch:true,viewport:{width,height:900}}):null;if(touch)await touch.route('https://**/*',r=>r.abort());
      const p=await pageFor('Master_Products.html',role,touch||context);await p.setViewportSize({width,height:900});
      await p.evaluate(()=>{var image='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="skyblue"/></svg>');productsCache[0].imageUrl=image;productsCache[0].imageUrls=[image,image];productsCache[0].imageDataLoaded=true;document.body.style.overflow='auto';openTableProductImageLightbox('P1');});
      const viewer=p.locator('#productImageViewer'),close=viewer.locator('[aria-label="ปิด"]');
      await close.click();assert.equal(await viewer.isVisible(),false);assert.equal(await p.evaluate(()=>document.body.style.overflow),'auto');
      await p.evaluate(()=>openViewModal('P1'));const opener=p.locator('#viewImgBox .view-product-gallery-main');
      for(let attempt=0;attempt<3;attempt++){
        const before=await p.evaluate(()=>apiCalls.length);if(touch)await opener.tap();else await opener.click();await close.waitFor();
        assert.equal(await viewer.evaluate(el=>el.inert),false,role+'/'+width);
        assert.equal(await p.evaluate(()=>syyModalStack.at(-1).element.id),'productImageViewer');
        assert.equal(await close.evaluate(el=>{var r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}),true,'close must receive the pointer');
        await p.waitForTimeout(20);await p.keyboard.press('Shift+Tab');assert.equal(await p.evaluate(()=>!!document.activeElement.closest('#productImageViewer')),true);
        await viewer.locator('[aria-label="ซูมเข้า"]').click();await p.locator('#productImageViewerNext').click();assert.equal(await p.evaluate(()=>PRODUCT_VIEWER.index),1);
        if(attempt===1){await p.keyboard.press('+');await p.mouse.move(width/2,400);await p.mouse.down();await p.mouse.move(width/2+30,420);assert.equal(await p.evaluate(()=>PRODUCT_VIEWER.drag),true);await p.keyboard.press('Escape');await p.mouse.up();}
        else if(touch)await close.tap();else await close.click();
        assert.equal(await viewer.isVisible(),false);assert.equal(await p.evaluate(()=>PRODUCT_VIEWER.drag),false);
        assert.equal(await p.evaluate(()=>document.body.style.overflow),'hidden');assert.equal(await p.locator('#viewProductModal').isVisible(),true);
        assert.equal(await p.evaluate(()=>document.activeElement===document.querySelector('#viewImgBox .view-product-gallery-main')),true,'return focus to the image opener');
        assert.equal(await p.evaluate(()=>apiCalls.length),before,'view/zoom/close makes no RPC');
      }
      await p.evaluate(()=>closeModal('viewProductModal'));assert.equal(await p.evaluate(()=>document.body.style.overflow),'auto');assert.deepEqual(p.errors,[]);await p.close();if(touch)await touch.close();
    }
  });
  await check('all six master tables render populated long Thai values, keep page scroll contained and filter without RPC',async()=>{
    for(const file of ['Master_Brands.html','Master_Categories.html','Master_Vendors.html','Master_Customers.html','Master_Zones.html','Master_Cars.html'])for(const width of [1365,390,320]){
      const p=await pageFor(file,'admin');await p.setViewportSize({width,height:900});
      await p.evaluate(()=>{
        ['brands','categories','vendors','customers','zones','cars'].forEach(key=>XLF.clearAll(key));document.getElementById('searchInput').value='';
        var label='ชื่อข้อมูลภาษาไทยสำหรับตรวจสอบหน้าจอและการตัดบรรทัดที่มีความยาวมาก';
        respond=()=>Array.from({length:30},(_,i)=>({id:'AUDIT'+i,Name:label+i,Brand_Name:label+i,Category_Name:label+i,Vendor_name:label+i,Customer_Name:label+i,Customer_Type:'ลูกค้าทั่วไป',Address:label,Branch:'สำนักงานใหญ่',Tax_ID:'1234567890123',Phone:'0812345678',Area:label,Build:'อาคาร',Floor:'ชั้น 1',Rack_no:'R1',Rack_Level:'1',Brand:label,Model:label,Model_Code:'M'+i,Year:'2026',Type_Car:'รถบรรทุก',Note:label}));
        loadTable();
      });
      await p.waitForFunction(()=>cache.length===30&&document.getElementById('tbodyMain').querySelectorAll('tr').length===25);await p.waitForTimeout(35);
      assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),true,file+'/'+width+' page overflow');
      const calls=await p.evaluate(()=>apiCalls.length);await p.locator('#searchInput').fill('AUDIT29');await p.locator('#searchInput').dispatchEvent('input');await p.waitForTimeout(200);
      assert.equal(await p.locator('#tbodyMain tr').count(),1,file+'/'+width+' local search');assert.equal(await p.evaluate(()=>apiCalls.length),calls,'typing does not read');
      assert.deepEqual(p.errors,[],file+'/'+width);await p.close();
    }
  });
  await check('profile empty activity log is reused for one minute, concurrent reads coalesce, refresh retries and failures retain prior rows',async()=>{
    const p=await pageFor('Profile.html','admin');
    await p.evaluate(()=>{apiHold='getActivityLog';switchTab('log');for(var i=0;i<10;i++)switchTab('log');});
    assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getActivityLog').length),1);
    await p.evaluate(()=>{apiHold='';apiPending.splice(0).forEach(done=>done());});await p.waitForFunction(()=>activityLogLoadedAt>0);
    await p.evaluate(()=>{for(var i=0;i<10;i++){switchTab('profile');switchTab('log');}});assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getActivityLog').length),1);
    await p.evaluate(()=>{activityLogLoadedAt=Date.now()-60001;switchTab('log');});await p.waitForFunction(()=>!activityLogLoading);assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getActivityLog').length),2);
    await p.evaluate(()=>{respond=(fn,args)=>fn==='getActivityLog'?[{timestamp:new Date().toISOString(),username:'admin',action:'save',label:'Saved record',docId:'P1',success:true}]:[];loadActivityLog();});await p.waitForFunction(()=>!activityLogLoading);assert.match(await p.locator('#logTableBody').innerText(),/Saved record/);
    await p.evaluate(()=>{apiFailure='getActivityLog';loadActivityLog();});await p.waitForFunction(()=>!activityLogLoading);assert.match(await p.locator('#logTableBody').innerText(),/Saved record/);
    await p.evaluate(()=>{apiFailure='';respond=()=>({success:false,message:'permission denied'});loadActivityLog();});await p.waitForFunction(()=>!activityLogLoading);assert.match(await p.locator('#logTableBody').innerText(),/Saved record/);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Backup shows pending progress and paused errors without reporting partial data as complete; polling stops when closed',async()=>{
    const p=await pageFor('index.html','admin');await p.evaluate(()=>{
      var originalTimeout=window.setTimeout;window.backupPolls=[];window.backupToasts=[];
      window.setTimeout=function(fn,ms){if(ms===30000){backupPolls.push(fn);return 987654;}return originalTimeout.apply(this,arguments);};
      toast=function(message){backupToasts.push(message);};window.jobPaused=false;window.jobVerifying=true;window.jobDone=false;
      var before=respond;respond=function(fn,args){
        if(fn==='getBackupOverview'){
          var overview={activeJob:jobDone?null:{kind:'incremental',phase:jobVerifying?'verify':'capture',readDocuments:jobVerifying?0:300,lastError:jobPaused?'Drive unavailable':'',retrying:jobPaused},retentionPending:jobDone,schedule:{enabled:true}};
          if(!args[0]?.statusOnly)overview.files=jobDone?[{kind:'incremental',date:'2026-12-05',sizeKB:42,url:'https://example.invalid/backup'}]:[];
          return overview;
        }
        if(fn==='backupNow')return {success:true,pending:true,phase:'verify',readDocuments:0};
        return before(fn,args);
      };openBackup();
    });
    await p.waitForFunction(()=>document.getElementById('backupJobStatus').textContent.includes('checksum'));
    assert.match(await p.locator('#backupJobStatus').innerText(),/ก่อนอ่าน DB ชุดใหม่/);
    assert.equal(await p.evaluate(()=>apiCalls.some(x=>x.fn==='backupNow'||x.fn==='setupBackupSchedule')),false);
    await p.evaluate(()=>{jobVerifying=false;loadBackupList();});
    await p.waitForFunction(()=>document.getElementById('backupJobStatus').textContent.includes('300'));
    assert.match(await p.locator('#backupList').innerText(),/ยังไม่มีชุดที่สำรองครบ/);assert.match(await p.locator('#btnBackupNow').innerText(),/ทำ Backup ที่ค้างต่อ/);
    await p.locator('#btnBackupNow').click();await p.waitForFunction(()=>backupToasts.length>0);assert.match(await p.evaluate(()=>backupToasts[0]),/ทำต่ออัตโนมัติ/);assert(!await p.evaluate(()=>backupToasts.some(t=>t.includes('สำรองข้อมูลสำเร็จ'))));
    await p.evaluate(()=>{jobPaused=true;loadBackupList();});await p.waitForFunction(()=>document.getElementById('backupJobStatus').textContent.includes('Drive unavailable'));
    assert.match(await p.locator('#backupJobStatus').innerText(),/ระบบจะลองต่ออัตโนมัติ/);
    await p.evaluate(()=>{jobDone=true;backupPolls.at(-1)();});
    await p.getByRole('link',{name:'เปิดใน Drive',exact:true}).waitFor();
    assert.equal(await p.evaluate(()=>apiCalls.filter(c=>c.fn==='getBackupOverview').at(-2).args[0].statusOnly),true);
    assert.match(await p.locator('#backupJobStatus').innerText(),/จัดเก็บรุ่นเก่าต่อ/);
    await p.screenshot({path:path.join(output,'backup-checkpoint-status.png')});
    const count=await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getBackupOverview').length);await p.evaluate(()=>{closeModal('backupModal');backupPolls.forEach(fn=>fn());});await p.waitForTimeout(30);
    assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getBackupOverview').length),count);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('manual refresh checks versions first, coalesces simultaneous refreshes and retains master rows after failure',async()=>{
    for(const file of ['Master_Brands.html','Master_Categories.html','Master_Vendors.html','Master_Customers.html','Master_Zones.html','Master_Cars.html']){
      const p=await pageFor(file,'admin');await p.evaluate(()=>{respond=()=>({__syyCache:1,version:'v1',data:[{id:'A1',Name:'Original',Customer_Name:'Original',Vendor_name:'Original',Area:'Original',Brand:'Original',Model:'Model'}]});loadTable();});await p.waitForFunction(()=>cache.length===1);const count=await p.evaluate(()=>apiCalls.length);
      await p.evaluate(()=>loadTable());await p.waitForTimeout(20);assert.equal(await p.evaluate(()=>apiCalls.length),count);
      await p.getByRole('button',{name:/รีเฟรช/}).click();await p.waitForTimeout(30);assert.equal(await p.evaluate(()=>apiRequests.at(-1).metadata.refresh),false,file);assert.equal(await p.evaluate(()=>apiRequests.at(-1).metadata.manual),true,file);assert.equal(await p.evaluate(()=>apiRequests.at(-1).metadata.version),'v1');assert.equal(await p.evaluate(()=>cache.length),1);
      await p.evaluate(()=>{apiFailure=API.list;});await p.getByRole('button',{name:/รีเฟรช/}).click();await p.waitForTimeout(30);assert.match(await p.locator('#tbodyMain').innerText(),/Original/);assert.match(await p.locator('#toastWrap').innerText(),/ข้อมูลเดิม/);assert.deepEqual(p.errors,[]);await p.close();
    }
    const p=await pageFor('Master_Brands.html');await p.evaluate(()=>{apiHold='getBrands';window.refreshResults=0;callApi('getBrands',[],()=>refreshResults++,()=>{}, {authoritative:true});callApi('getBrands',[],()=>refreshResults++,()=>{}, {authoritative:true});});assert.equal(await p.evaluate(()=>apiPending.length),1);await p.evaluate(()=>{apiHold='';apiPending.splice(0).forEach(done=>done());});await p.waitForFunction(()=>refreshResults===2);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('document manual refresh keeps section versions and omits unchanged products/customers without losing typed drafts',async()=>{
    for(const file of ['Quotation.html','Master_Tax_Invoice.html']){
      const p=await pageFor(file);await p.evaluate(isQuote=>{
        const prior=respond;respond=(fn,args,meta)=>{const data=prior(fn,args);if(fn==='getQuotationPageData'||fn==='getTaxInvoicePageData'){
          const held=args[1]&&args[1].sectionVersions||{};data.sectionVersions={products:{version:'products-v1',loadedAt:Date.now()},customers:{version:'customers-v1',loadedAt:Date.now()}};
          if(held.products&&!meta.refresh)delete data.products;if(held.customers&&!meta.refresh)delete data.customers;
        }return data;};
        if(isQuote){loadPageData(currentPageYear,null,null,true);}else loadAll(currentPageYear,null,null,true);
      },file==='Quotation.html');await p.waitForTimeout(40);
      await p.evaluate(isQuote=>{if(isQuote){basket=[{...fixtureProduct,qty:1,unitPrice:123.45,stock:10}];renderBasket();document.querySelector('.price-input').value='123.45';loadPageData(currentPageYear,null,null,true);}else{openAddModal(true);document.querySelector('.item-price').value='123.45';loadAll(currentPageYear,null,null,true);}},file==='Quotation.html');await p.waitForTimeout(40);
      assert.equal(await p.evaluate(isQuote=>(isQuote?products:productsCache)[0].productCode,file==='Quotation.html'),'P1');assert.equal(await p.evaluate(isQuote=>(isQuote?customers:customersCache)[0].id,file==='Quotation.html'),'C1');assert.equal(await p.locator(file==='Quotation.html'?'.price-input':'.item-price').first().inputValue(),'123.45');
      await p.evaluate(isQuote=>{if(isQuote)switchTab('list');else closeModal('invoiceModal');},file==='Quotation.html');await p.getByRole('button',{name:/รีเฟรช/}).first().click();await p.waitForTimeout(40);
      assert.equal(await p.evaluate(()=>apiRequests.at(-1).metadata.refresh),false);assert.equal(await p.evaluate(()=>apiRequests.at(-1).metadata.manual),true);assert.equal(await p.evaluate(()=>apiCalls.at(-1).args[1].sectionVersions.products.version),'products-v1');assert.deepEqual(p.errors,[]);await p.close();
    }
  });
  await check('dashboard uses deltas between reconciliations, adopts structural catalog changes and recovers expired delta watermarks',async()=>{
    const p=await pageFor('index.html');await p.evaluate(()=>{apiCalls=[];DASH.lastFullLoad=Date.now()-300001;DASH.nextReconcile=0;const old=respond;respond=(fn,args)=>fn==='getDashboardDelta'?{success:true,movements:[],productStocks:[],poVendorMap:{},serverTime:new Date().toISOString(),products:[{...fixtureProduct,productName:'Catalog changed'}],catalogVersion:'v2',catalogExpiresAt:Date.now()+90000}:old(fn,args);dashRefreshDelta();});await p.waitForFunction(()=>!DASH.loading);
    assert.equal(await p.evaluate(()=>apiCalls[0].fn),'getDashboardDelta');assert.equal(await p.evaluate(()=>DASH.products[0].productName),'Catalog changed');assert.equal(await p.evaluate(()=>DASH.catalogVersion),'v2');assert(await p.evaluate(()=>DASH.catalogExpiresAt>Date.now()));
    await p.evaluate(()=>{const old=respond;respond=(fn,args)=>fn==='getDashboardDelta'?{success:false,fullRefresh:true,message:'expired'}:old(fn,args);apiCalls=[];dashRefreshDelta();});await p.waitForFunction(()=>!DASH.loading&&apiCalls.some(x=>x.fn==='getDashboardBootstrap'));assert.deepEqual(await p.evaluate(()=>apiCalls.map(x=>x.fn)),['getDashboardDelta','getDashboardBootstrap']);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('PO stock freshness callbacks do not reference an absent draft and unknown drafts remain guarded',async()=>{
    const p=await pageFor('index.html');await p.evaluate(()=>switchPage('orders'));const frame=p.frameLocator('#iframe-orders');await frame.locator('body').waitFor();await p.waitForTimeout(150);const child=p.frames().find(f=>f.url().includes('page=orders'));const errors=[];child.page().on('pageerror',e=>errors.push(e.message));
    await p.evaluate(()=>syyPostFrame(document.getElementById('iframe-orders'),{action:'STOCK_DELTA',productStocks:[{productCode:'P1',currentStock:1}]}));await p.waitForTimeout(40);assert.deepEqual(errors,[]);assert.deepEqual(p.errors,[]);
    await child.evaluate(()=>{syyDrafts.orders.adapter.restore({checked:{P1:true},qty:{P1:1},unknown:true});});assert.equal(await child.evaluate(()=>syyUnknownWrites.savePurchaseOrder),true);await p.close();
  });
  const hybridContext=await browser.newContext({viewport:{width:1365,height:950}});await hybridContext.route('**/*',r=>{const u=new URL(r.request().url());return u.hostname==='127.0.0.1'&&u.port===String(server.address().port)?r.continue():r.abort();});
  async function hybridPage(query=''){
    const p=await hybridContext.newPage();p.errors=[];p.on('pageerror',e=>p.errors.push(e.message));
    await p.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{
      const prior=respond;respond=(fn,args,meta)=>fn==='getBrands'?{__syyCache:1,version:'disk-v1',expiresAt:Date.now()+120000,...(meta&&meta.version==='disk-v1'?{notModified:true}:{data:[{id:'B1',Name:'Honda',name:'honda',updateTime:'v1'}]})}:prior(fn,args,meta);
      if(location.search.includes('hold=1'))apiHold='getBrands';
    }));
    await p.goto('http://127.0.0.1:'+port+'/?file=Master_Brands.html&role=staff'+query);return p;
  }
  await check('IndexedDB persists only safe references, restores after reload only after server validation, and L1 avoids repeated disk/RPC work',async()=>{
    const p=await hybridPage();await p.waitForFunction(()=>syyDiskCache.stats.writes>0);const saved=await p.evaluate(()=>syyDiskCache.lookup('getBrands[]'));
    assert.equal(JSON.parse(saved.record.raw)[0].Name,'Honda');assert.equal(saved.record.schema,2);assert.equal(saved.record.scope.length,64);assert(!JSON.stringify(saved).includes('test-token'));assert(!JSON.stringify(saved).includes('authToken'));
    await p.goto('http://127.0.0.1:'+port+'/?file=Master_Brands.html&role=staff&hold=1');await p.waitForFunction(()=>apiPending.length===1);
    assert.equal(await p.evaluate(()=>cache.length),0);assert.equal(await p.evaluate(()=>apiRequests[0].metadata.version),'disk-v1');
    await p.evaluate(()=>{apiHold='';apiPending.splice(0).forEach(fn=>fn());});await p.waitForFunction(()=>cache.length===1);
    const result=await p.evaluate(async()=>{const before=apiCalls.length,hits=syyDiskCache.stats.hits;for(let i=0;i<10;i++)await new Promise((ok,fail)=>callApi('getBrands',[],ok,fail));return {rpc:apiCalls.length-before,disk:syyDiskCache.stats.hits-hits,hits:syyCacheStats.hits};});assert.equal(result.rpc,0);assert.equal(result.disk,0);assert(result.hits>=10);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('IndexedDB rejects corruption, expires old records and never stores contacts, costs, permissions, transactions or tokens',async()=>{
    const p=await hybridPage();await p.waitForFunction(()=>cache.length===1);
    const result=await p.evaluate(async()=>{
      const saved=await syyDiskCache.lookup('getBrands[]');
      const excluded=['getCustomersFull[]','getVendorsFull[]','getAllMasterDropdowns[]','getProductCatalogPage[]','getProductById[]','getAllUsers[]','getStockMovementPage[]'].every(key=>!syyDiskCache.eligible(key));
      const sensitive=syyDiskCache.eligible('getBrands[]',JSON.stringify([{id:'X',Name:'X',password:'secret'}]));
      await new Promise(resolve=>{const request=indexedDB.open('syy-hybrid-cache',1);request.onsuccess=()=>{const db=request.result,tx=db.transaction('records','readwrite');tx.objectStore('records').put({...saved.record,raw:'{corrupt'});tx.oncomplete=()=>{db.close();resolve();};};});
      syyReadCache.clear();Object.keys(sessionStorage).filter(k=>k.startsWith('syy_data_v1:')).forEach(k=>sessionStorage.removeItem(k));const start=apiCalls.length;await new Promise((ok,fail)=>callApi('getBrands',[],ok,fail));
      const repaired=await syyDiskCache.lookup('getBrands[]');
      await syyDiskCache.put('getBrands[]',{...repaired.record,loadedAt:Date.now()-400000,expiresAt:Date.now()-1},repaired);
      syyReadCache.clear();Object.keys(sessionStorage).filter(k=>k.startsWith('syy_data_v1:')).forEach(k=>sessionStorage.removeItem(k));await new Promise((ok,fail)=>callApi('getBrands',[],ok,fail));
      return {excluded,sensitive,calls:apiCalls.length-start,versions:apiRequests.slice(-2).map(x=>x.metadata.version)};
    });assert.equal(result.excluded,true);assert.equal(result.sensitive,false);assert.equal(result.calls,2);assert.deepEqual(result.versions,[null,null]);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('IndexedDB isolates role/session changes and clears current-session records on logout',async()=>{
    const p=await hybridPage();await p.waitForFunction(()=>cache.length===1);
    const result=await p.evaluate(async()=>{
      const before=await syyDiskCache.lookup('getBrands[]');AUTH_TOKEN='different-session';document.querySelector('meta[name="syy-role"]').content='viewer';
      syyEnsureCacheIdentity();const isolated=await syyDiskCache.lookup('getBrands[]');
      await new Promise((ok,fail)=>callApi('getBrands',[],ok,fail));const after=await syyDiskCache.lookup('getBrands[]');await syyDiskCache.clear();const cleared=await syyDiskCache.lookup('getBrands[]');
      return {different:before.scope!==isolated.scope,isolated:!isolated.record,persisted:!!after.record,cleared:!cleared.record,version:apiRequests.at(-1).metadata.version};
    });assert.deepEqual(result,{different:true,isolated:true,persisted:true,cleared:true,version:null});assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('cross-tab invalidation rejects delayed responses and revision fences prevent old IndexedDB writes from resurrecting deleted snapshots',async()=>{
    const a=await hybridPage(),b=await hybridPage();await a.waitForFunction(()=>cache.length===1);await b.waitForFunction(()=>cache.length===1);
    await b.evaluate(()=>{window.oldStamp=null;window.oldRead=null;apiHold='getBrands';callApi('getBrands',[],()=>oldRead='accepted',e=>oldRead=e.message,{validate:true});});await b.waitForFunction(()=>apiPending.length===1);
    const before=await b.evaluate(()=>syyCacheStats.invalidations);const stamp=await a.evaluate(()=>syyDiskCache.lookup('getBrands[]'));
    await a.evaluate(()=>syyInvalidateReadScopes(['Master_Brands'],true));await b.waitForFunction(n=>syyCacheStats.invalidations>n,before);
    await b.evaluate(()=>{apiHold='';apiPending.splice(0).forEach(fn=>fn());});await b.waitForFunction(()=>oldRead!==null);assert.match(await b.evaluate(()=>oldRead),/เปลี่ยนแปลง/);
    const stale=await a.evaluate(async stamp=>{await syyDiskCache.put('getBrands[]',stamp.record,stamp);return syyDiskCache.lookup('getBrands[]');},stamp);assert.equal(stale.record,null);assert.equal(await b.evaluate(()=>syyReadCache.size),0);assert.deepEqual(a.errors,[]);assert.deepEqual(b.errors,[]);await a.close();await b.close();
  });
  await check('IndexedDB open failure and blocked open fall back to authenticated RPC and memory cache without breaking the page',async()=>{
    for(const blocked of [false,true]){
      const p=await hybridContext.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));await p.addInitScript(blocked=>{Object.defineProperty(window,'indexedDB',{value:{open(){if(blocked)return {};throw Error('private mode denied');}}});document.addEventListener('DOMContentLoaded',()=>{respond=()=>({__syyCache:1,version:'fallback-v1',data:[{id:'B1',Name:'Fallback'}]});});},blocked);
      await p.goto('http://127.0.0.1:'+port+'/?file=Master_Brands.html&role=staff');await p.waitForFunction(()=>cache.length===1);assert.match(await p.locator('#tbodyMain').innerText(),/Fallback/);
      const before=await p.evaluate(()=>apiCalls.length);await p.evaluate(()=>new Promise((ok,fail)=>callApi('getBrands',[],ok,fail)));assert.equal(await p.evaluate(()=>apiCalls.length),before);assert.deepEqual(errors,[]);await p.close();
    }
  });
  await check('local pagination preserves page two during refresh and retains rows on failure',async()=>{
    const p=await pageFor('Master_Products.html');
    await p.evaluate(()=>{respond=()=>Array.from({length:150},(_,i)=>({...fixtureProduct,id:'P'+i,productCode:'P'+i}));loadTable(true);});
    await p.waitForFunction(()=>!productLoading&&productsCache.length===150);
    const before=await p.evaluate(()=>apiCalls.length);
    await p.evaluate(()=>{nextPage();prevPage();nextPage();});
    assert.equal(await p.evaluate(()=>currentPage),2);
    assert.equal(await p.evaluate(()=>apiCalls.length),before);
    await p.evaluate(()=>{apiHold='getAllProducts';loadTable();});
    await p.waitForFunction(()=>apiPending.length===1);
    assert.equal(await p.locator('#productBody tr').count(),50);
    await p.evaluate(()=>{apiFailure='getAllProducts';apiHold='';apiPending.shift()();});
    await p.waitForFunction(()=>!productLoading);
    assert.match(await p.locator('#pageIndicator').innerText(),/หน้า 2/);
    assert.equal(await p.evaluate(()=>visibleProductRows()[0].productCode),'P50');
    await p.evaluate(()=>{apiFailure='';applyStockDeltaToProductPage([{productCode:'P50',currentStock:44}]);});
    assert.equal(await p.evaluate(()=>visibleProductRows()[0].currentStock),44);
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('IndexedDB evicts corrupt/expired records and bounds storage across sessions without blocking business reads',async()=>{
    const p=await hybridPage();await p.waitForFunction(()=>cache.length===1);
    const result=await p.evaluate(async()=>{
      const stamp=await syyDiskCache.lookup('getBrands[]');
      await new Promise(resolve=>{const request=indexedDB.open('syy-hybrid-cache',1);request.onsuccess=()=>{const db=request.result,tx=db.transaction('records','readwrite'),store=tx.objectStore('records');for(let i=0;i<100;i++)store.put({...stamp.record,id:'old-'+i,scope:'old-'+i,checkedAt:Date.now()-1000});store.put({...stamp.record,id:'bad',raw:undefined});store.put({...stamp.record,id:'expired',expiresAt:Date.now()-1});tx.oncomplete=()=>{db.close();resolve();};};});
      await syyDiskCache.put('getBrands[]',stamp.record,stamp);return {count:syyDiskCache.stats.entries,bytes:syyDiskCache.stats.bytes,evicted:syyDiskCache.stats.evictions,stillReadable:!!(await syyDiskCache.lookup('getBrands[]')).record};
    });assert(result.count<=80);assert(result.bytes<=8000000);assert(result.evicted>=23);assert.equal(result.stillReadable,true);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('IndexedDB quota/transaction exceptions never break successful business reads or memory fallback',async()=>{
    const p=await hybridPage();await p.waitForFunction(()=>cache.length===1);
    const result=await p.evaluate(async()=>{
      const stamp=await syyDiskCache.lookup('getBrands[]'),original=IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put=function(){throw new DOMException('fixture quota','QuotaExceededError');};
      try{const stored=await syyDiskCache.put('getBrands[]',stamp.record,stamp);const data=await new Promise((ok,fail)=>callApi('getBrands',[],ok,fail));return {failedSafely:stored===null,name:data[0].Name,errors:syyDiskCache.stats.errors};}finally{IDBObjectStore.prototype.put=original;}
    });assert.equal(result.failedSafely,true);assert.equal(result.name,'Honda');assert(result.errors>0);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('all six master pages retain existing rows during refresh and skip DOM replacement when content is unchanged',async()=>{
    for(const file of ['Master_Brands.html','Master_Categories.html','Master_Cars.html','Master_Customers.html','Master_Vendors.html','Master_Zones.html']){
      const p=await pageFor(file);await p.waitForFunction(()=>masterDataLoaded);
      await p.evaluate(()=>{const original=respond;respond=(fn,args)=>fn===API.list?[{id:'KEEP',Name:'Retained',Brand:'Retained',Customer_Name:'Retained',Vendor_name:'Retained',Area:'Retained'}]:original(fn,args);loadTable();});await p.waitForFunction(()=>!syyFreshState.busy&&cache[0]?.id==='KEEP');
      await p.evaluate(()=>{window.keptMasterRow=document.querySelector('#tbodyMain tr');apiHold=API.list;loadTable();});
      assert.equal(await p.evaluate(()=>keptMasterRow.isConnected&&document.getElementById('tbodyMain').contains(keptMasterRow)),true,file);
      const before=await p.evaluate(()=>apiCalls.length);await p.evaluate(()=>syyFreshState.refresh());assert.equal(await p.evaluate(()=>apiCalls.length),before);
      await p.evaluate(()=>{const original=respond;respond=(fn,args)=>fn===API.list?cache:original(fn,args);apiHold='';apiPending.splice(0).forEach(fn=>fn());});await p.waitForFunction(()=>!syyFreshState.busy);
      assert.equal(await p.evaluate(()=>keptMasterRow.isConnected),true,file);assert.deepEqual(p.errors,[]);await p.close();
    }
  });
  await check('document refresh locks page navigation until completion and failures release the pager without losing rows',async()=>{
    for(const [file,api] of [['Quotation.html','getQuotationPageData'],['Master_Tax_Invoice.html','getTaxInvoicePageData'],['Purchase_Orders.html','getPurchaseOrderPageData']]){
      const p=await pageFor(file);const before=await p.locator('#listBody,#taxBody,#historyTableBody').innerHTML();
      await p.evaluate(api=>{apiHold=api;if(typeof loadPageData==='function')loadPageData(currentPageYear,null,null,true);else if(typeof currentPageYear!=='undefined')loadAll(currentPageYear,null,null,true);else loadAll();},api);
      assert.equal(await p.evaluate(()=>documentPager.busy()),true,file);for(const button of await p.locator('.syy-pager button').all())assert.equal(await button.isDisabled(),true,file);
      await p.evaluate(api=>{apiFailure=api;apiHold='';apiPending.splice(0).forEach(fn=>fn());},api);await p.waitForFunction(()=>!documentPager.busy());assert.equal(await p.locator('#listBody,#taxBody,#historyTableBody').innerHTML(),before,file);assert.deepEqual(p.errors,[]);await p.close();
    }
  });
  await check('idle time, focus and returning to a cached page never poll business data; manual refresh and known changes still work',async()=>{
    for(const file of ['Master_Products.html','Master_Brands.html','Master_Zones.html','Purchase_Orders.html','Quotation.html','Master_Tax_Invoice.html','StockIssue.html','index.html']){
      const p=await context.newPage();p.errors=[];p.on('pageerror',e=>p.errors.push(e.message));await p.clock.install({time:new Date()});await p.goto('http://127.0.0.1:'+port+'/?file='+file+'&role=staff');await p.waitForTimeout(450);const before=await p.evaluate(()=>apiCalls.length);
      await p.clock.fastForward(5*60*1000);await p.evaluate(()=>{window.dispatchEvent(new Event('focus'));document.dispatchEvent(new Event('visibilitychange'));if(syyFreshState)syyFreshState.refresh();});
      if(file==='index.html')await p.evaluate(()=>switchPage('home'));
      assert.equal(await p.evaluate(()=>apiCalls.length),before,file);assert.deepEqual(p.errors,[]);await p.close();
    }
    const p=await pageFor('Master_Brands.html');const before=await p.evaluate(()=>apiCalls.length);await p.locator('button').filter({hasText:'รีเฟรช'}).click();await p.waitForFunction(n=>apiCalls.length>n,before);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('whole product catalog persists within the permission scope and validates before display',async()=>{
    const scoped=await browser.newContext({viewport:{width:1365,height:950}});await scoped.route('https://**/*',r=>r.abort());
    await scoped.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{
      const before=respond;window.productWorkers=0;respond=(fn,args,meta)=>{
        if(fn!=='getAllProducts')return before(fn,args,meta);
        if(meta?.version==='product-disk-v1')return {__syyCache:1,notModified:true,version:'product-disk-v1',expiresAt:Date.now()+30000};
        productWorkers++;
        const fields=['productCode','productName','partType','partNumber','barcode','barcodeGenerated','brandId','brandName','categoryId','categoryName','vendorId','vendorName','zoneId','zoneName','carIds','carModel','costPrice','sellingPrice','currentStock','minStock','status','hasImage'];
        const rows=Array.from({length:150},(_,i)=>['P'+i,'Product '+i,'','','',false,'','','','','','','','',[],'',0,10,1,0,'Active',i===0]);
        return {__syyCache:1,version:'product-disk-v1',expiresAt:Date.now()+30000,data:{catalogFormat:1,fields,rows}};
      };if(location.search.includes('hold=1'))apiHold='getAllProducts';
    }));
    const p=await pageFor('Master_Products.html','staff',scoped);await p.waitForFunction(()=>syyDiskCache.stats.writes>0);
    const key=await p.evaluate(()=>Array.from(syyReadCache.keys()).find(k=>k.startsWith('getAllProducts')));
    assert((await p.evaluate(k=>syyDiskCache.lookup(k),key)).record);
    const restored=await p.evaluate(()=>new Promise(resolve=>syyRestoreCatalog(resolve)));
    assert.equal(restored.products.length,150);
    assert.equal(restored.section.version,'product-disk-v1');
    assert.equal(Object.hasOwn(restored.products[0],'hasImage'),false);
    await p.goto('http://127.0.0.1:'+port+'/?file=Master_Products.html&role=staff&hold=1');await p.waitForFunction(()=>apiPending.length===1);
    assert.equal(await p.evaluate(()=>productsCache.length),0);
    assert.equal(await p.evaluate(()=>apiRequests[0].metadata.version),'product-disk-v1');
    await p.evaluate(()=>{apiHold='';apiPending.shift()();});await p.waitForFunction(()=>productsCache.length===150);
    await p.evaluate(()=>nextPage());assert.equal(await p.evaluate(()=>visibleProductRows()[0].productCode),'P50');
    assert.equal(await p.evaluate(()=>productWorkers),0);
    const removed=await p.evaluate(async key=>{const old=await syyDiskCache.lookup(key);syyInvalidateReadScopes(['Master_Products'],false);await syyDiskCache.put(key,old.record,old);return !(await syyDiskCache.lookup(key)).record;},key);
    assert.equal(removed,true);assert.deepEqual(p.errors,[]);await scoped.close();
  });
  await check('notifications, dirty activation and cross-module changes never start data requests on any loaded business page',async()=>{
    for(const file of ['Master_Products.html','Master_Brands.html','StockIssue.html','Purchase_Orders.html','Quotation.html','Master_Tax_Invoice.html','index.html']){
      const p=await pageFor(file);if(file==='StockIssue.html')await p.evaluate(()=>{const prior=respond;respond=(fn,args,meta)=>fn==='getProductImageBatch'?Object.fromEntries(args[0].map(id=>[id,{imageUrl:'',imageUrls:[],primaryImageIndex:0}])):prior(fn,args,meta);});await p.waitForTimeout(450);const count=await p.evaluate(()=>apiCalls.length);
      await p.evaluate(()=>{
        syyTrustedParentMessage=()=>true;syyTrustedChildMessage=()=>true;
        [{action:'CACHE_INVALIDATED',scopes:['Master_Products']},{action:'MASTER_DELTA',kind:'brands',item:{id:'B1',Brand_Name:'Changed'}},{action:'PRODUCT_DELTA',product:{...fixtureProduct,productName:'Changed'}},{action:'PRODUCT_DELTA',product:{...fixtureProduct,id:'NEW',productCode:'NEW',productName:'New item'}},{action:'STOCK_DELTA',productStocks:[{productCode:'P1',currentStock:8}]},{action:'REFRESH_PRODUCTS'},{action:'REFRESH_DROPDOWNS'},{action:'REFRESH_STOCK_FULL'},{action:'PAGE_ACTIVATED'}].forEach(data=>window.dispatchEvent(new MessageEvent('message',{data,source:window,origin:location.origin})));
        window.dispatchEvent(new Event('focus'));document.dispatchEvent(new Event('visibilitychange'));
      });await p.waitForTimeout(650);assert.equal(await p.evaluate(()=>apiCalls.length),count,file);assert.deepEqual(p.errors,[],file);await p.close();
    }
  });
  await check('unchanged manual document refresh retains page two and loaded rows while reporting cached validation',async()=>{
    for(const [file,api] of [['Quotation.html','getQuotationPageData'],['Master_Tax_Invoice.html','getTaxInvoicePageData'],['Purchase_Orders.html','getPurchaseOrderPageData']]){
      const p=await pageFor(file);await p.evaluate(api=>{
        const prior=respond;respond=(fn,args,meta)=>{
          if(fn!==api)return prior(fn,args,meta);if(meta?.version==='document-v1')return {__syyCache:1,version:'document-v1',notModified:true};
          const data=prior(fn,args),rows=Array.from({length:150},(_,i)=>api==='getTaxInvoicePageData'?{...fixtureInvoice,id:'TX'+i}:api==='getQuotationPageData'?{id:'QT'+i,quotationNo:'QT'+i,quotationDate:'2026-10-11',status:'ร่าง',customerName:'Buyer',items:[],grandTotal:100}:{id:'PO'+i,poNumber:'PO'+i,orderDate:'2026-10-11',vendorName:'Vendor',status:'Pending',items:[],totalAmount:100});
          data[api==='getTaxInvoicePageData'?'invoices':api==='getQuotationPageData'?'quotations':'purchaseOrders']=rows;data.pageInfo={hasMore:false,nextCursor:''};return {__syyCache:1,version:'document-v1',data};
        };if(api==='getQuotationPageData')loadPageData(currentPageYear,null,null,true);else if(api==='getTaxInvoicePageData')loadAll(currentPageYear,null,null,true);else {switchTab('history');loadAll();}
      },api);await p.waitForFunction(()=>!syyFreshState.busy);await p.evaluate(api=>switchTab(api==='getPurchaseOrderPageData'?'history':'list'),api);await p.locator('.syy-display-pages button').last().click();assert.equal(await p.evaluate(()=>documentPager.offset()),25,file);
      await p.getByRole('button',{name:/รีเฟรช/}).first().click();await p.waitForFunction(()=>!syyFreshState.busy);assert.equal(await p.evaluate(()=>documentPager.offset()),25,file);assert.equal(await p.evaluate(()=>syyLastReadSource),'validated-cache');assert.match(await p.locator('#syyDataStatus').innerText(),/Cache/);assert.deepEqual(p.errors,[]);await p.close();
    }
  });
  await check('POS has explicit version-first product refresh, keeps basket prices and retains displayed products after failure',async()=>{
    const p=await pageFor('StockIssue.html');await p.evaluate(()=>{
      const before=respond;respond=(fn,args,meta)=>fn==='getAllProducts'?{__syyCache:1,version:'pos-v1',...(meta?.version==='pos-v1'?{notModified:true}:{data:[fixtureProduct]})}:fn==='getProductImageBatch'?Object.fromEntries(args[0].map(id=>[id,{imageUrl:'',imageUrls:[]}])):before(fn,args,meta);loadProducts();
    });await p.waitForFunction(()=>!syyFreshState.busy);await p.evaluate(()=>{addToBasket('P1');basket[0].unitPrice=123;renderBasket();});await p.locator('#btnRefreshProducts').click();await p.waitForFunction(()=>!syyFreshState.busy);assert.equal(await p.evaluate(()=>syyLastReadSource),'validated-cache');assert.equal(await p.evaluate(()=>basket[0].unitPrice),123);
    await p.evaluate(()=>apiFailure='getAllProducts');await p.locator('#btnRefreshProducts').click();await p.waitForFunction(()=>!syyFreshState.busy);assert.match(await p.locator('#resultList').innerText(),/Test Part/);assert.equal(await p.evaluate(()=>basket[0].unitPrice),123);assert.equal(await p.locator('#btnRefreshProducts').isDisabled(),false);assert.match(await p.locator('#toastWrap').innerText(),/ข้อมูลเดิม/);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('POS refresh preserves category, expanded results and DOM for unchanged data; changed and removed categories reconcile safely',async()=>{
    const p=await pageFor('StockIssue.html');await p.evaluate(()=>{
      const old=respond;window.posVersion='v1';window.posRows=Array.from({length:131},(_,i)=>({...fixtureProduct,id:'P'+i,productCode:'P'+i,productName:'Part '+String(i).padStart(3,'0'),categoryName:i===130?'Oil':'Brakes'}));
      respond=(fn,args,meta)=>fn==='getAllProducts'?{__syyCache:1,version:posVersion,...(meta?.version===posVersion?{notModified:true}:{data:posRows})}:fn==='getProductImageBatch'?Object.fromEntries(args[0].map(id=>[id,{imageUrl:'',imageUrls:[]}])):old(fn,args,meta);loadProducts();
    });await p.waitForFunction(()=>!syyFreshState.busy);await p.selectOption('#filterCategory','Brakes');
    await p.locator('#resultList').evaluate(el=>{el.scrollTop=el.scrollHeight;});
    await p.waitForFunction(()=>resultRenderedCount===130);
    await p.evaluate(()=>{window.retainedRow=document.querySelector('#resultList .res-row');document.getElementById('resultList').scrollTop=120;window.retainedScroll=document.getElementById('resultList').scrollTop;});
    await p.locator('#btnRefreshProducts').click();await p.waitForFunction(()=>!syyFreshState.busy);
    assert.equal(await p.locator('#filterCategory').inputValue(),'Brakes');assert.equal(await p.evaluate(()=>resultRenderedCount),130);assert(await p.evaluate(()=>retainedRow===document.querySelector('#resultList .res-row')));assert(await p.evaluate(()=>document.getElementById('resultList').scrollTop===retainedScroll));
    await p.evaluate(()=>{posVersion='v2';posRows[60].currentStock=99;});await p.locator('#btnRefreshProducts').click();await p.waitForFunction(()=>!syyFreshState.busy);assert.equal(await p.locator('#filterCategory').inputValue(),'Brakes');assert.equal(await p.evaluate(()=>products.find(x=>x.productCode==='P60').currentStock),99);
    await p.evaluate(()=>{posVersion='v3';posRows=posRows.filter(x=>x.categoryName==='Oil');});await p.locator('#btnRefreshProducts').click();await p.waitForFunction(()=>!syyFreshState.busy);assert.equal(await p.locator('#filterCategory').inputValue(),'');assert.equal(await p.evaluate(()=>results.length),1);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Dashboard distinguishes original load time from cached validation, preserves snapshot age and advances only for new data',async()=>{
    const p=await pageFor('index.html');await p.waitForFunction(()=>!DASH.loading);await p.evaluate(()=>{
      const RealDate=Date;window.auditNow=RealDate.now();window.Date=class extends RealDate{constructor(...args){super(...(args.length?args:[auditNow]));}static now(){return auditNow;}};
      const old=respond;window.dashVersion='v1';respond=(fn,args,meta)=>fn==='getDashboardBootstrap'?{__syyCache:1,version:dashVersion,...(meta?.version===dashVersion?{notModified:true}:{data:{products:[fixtureProduct],movements:[],poVendorMap:{},serverTime:new Date().toISOString()}})}:old(fn,args,meta);dashLoad();
    });await p.waitForFunction(()=>!DASH.loading);const before=await p.locator('#lastUpdated').innerText(),age=await p.evaluate(()=>DASH.lastFullLoad);assert.match(before,/โหลดข้อมูลเมื่อ/);
    await p.evaluate(()=>auditNow+=60000);await p.locator('#btnRefresh').click();await p.waitForFunction(()=>!DASH.loading);const validated=await p.locator('#lastUpdated').innerText();assert(validated.startsWith(before+' · Cache · ตรวจล่าสุด '));assert.equal(await p.evaluate(()=>DASH.lastFullLoad),age);
    await p.evaluate(()=>dashLoad());await p.waitForFunction(()=>!DASH.loading);assert.equal(await p.locator('#lastUpdated').innerText(),before+' · Cache');assert.equal(await p.evaluate(()=>DASH.lastFullLoad),age);
    await p.evaluate(()=>{dashVersion='v2';auditNow+=1000;});await p.locator('#btnRefresh').click();await p.waitForFunction(()=>!DASH.loading);assert.doesNotMatch(await p.locator('#lastUpdated').innerText(),/Cache|ตรวจล่าสุด/);assert((await p.evaluate(()=>DASH.lastFullLoad))>age);
    await p.evaluate(()=>apiFailure='getDashboardBootstrap');await p.locator('#btnRefresh').click();await p.waitForFunction(()=>!DASH.loading);assert.match(await p.locator('#lastUpdated').innerText(),/โหลดไม่สำเร็จ/);assert.equal(await p.evaluate(()=>DASH.products.length),1);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('lazy menu frames never paint a second skeleton, allow explicit retry after timeout and reject the previous frame channel',async()=>{
    const p=await pageFor('index.html');const held=[];await p.route('**/*page=brands*',route=>{held.push(route);});await p.clock.install();await p.locator('#menu-brands').click();
    await p.locator('#menu-brands[aria-busy=true]').waitFor();
    assert.match(await p.locator('#syyNavAnnouncement').textContent(),/กำลังเปิดหน้า/);
    assert.equal(await p.locator('#homeScreen[inert]').isVisible(),true);
    assert.equal(await p.locator('#brandsForm .syy-frame-status').isVisible(),false);
    assert.equal(await p.locator('#brandsForm .syy-frame-status .sk').count(),0);const oldChannel=await p.locator('#iframe-brands').getAttribute('data-channel');
    await p.clock.fastForward(10001);const direct=p.locator('#brandsForm .syy-frame-status a');assert.equal(await direct.isVisible(),true);const directUrl=new URL(await direct.getAttribute('href'));assert.equal(directUrl.searchParams.get('page'),'login');assert.equal(directUrl.searchParams.has('token'),false);assert.equal(directUrl.searchParams.has('channel'),false);assert.equal(directUrl.searchParams.has('parentOrigin'),false);assert.equal(await direct.getAttribute('target'),'_blank');assert.match(await direct.getAttribute('rel'),/noopener/);
    await p.clock.fastForward(21000);assert.match(await p.locator('#brandsForm .syy-frame-status').innerText(),/ยังเปิดหน้าไม่สำเร็จ/);assert.equal(held.length,1,'timeout must not start automatic requests');
    await p.locator('#brandsForm .syy-frame-status button').click();const newChannel=await p.locator('#iframe-brands').getAttribute('data-channel');assert.notEqual(newChannel,oldChannel);await p.waitForFunction(()=>document.getElementById('iframe-brands').dataset.ready==='false');
    await p.evaluate(oldChannel=>{const f=document.getElementById('iframe-brands');window.dispatchEvent(new MessageEvent('message',{source:f.contentWindow,origin:location.origin,data:{action:'PAGE_READY',channel:oldChannel}}));},oldChannel);
    assert.equal(await p.locator('#iframe-brands').getAttribute('data-ready'),'false');
    assert.equal(await p.locator('#brandsForm .syy-frame-status').isVisible(),false);
    await p.unroute('**/*page=brands*');for(const route of held)await route.continue().catch(()=>{});await p.clock.resume();await p.frameLocator('#iframe-brands').locator('#searchInput').waitFor({state:'visible'});
    await p.waitForFunction(()=>document.getElementById('iframe-brands').dataset.ready==='true');assert.equal(await p.locator('#brandsForm .syy-frame-status').isVisible(),false);assert.equal(await p.locator('#iframe-brands').isVisible(),true);
    await p.locator('#menu-products').click();await p.frameLocator('#iframe-products').locator('#productBody .view').waitFor({state:'visible'});await p.locator('#menu-brands').click();assert.equal(await p.locator('#brandsForm .syy-frame-status').isVisible(),false);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('lazy menu frames retain only the last usable view on fast switches and never steal focus on late completion',async()=>{
    const p=await pageFor('index.html','admin');
    await p.locator('#menu-brands').click();
    await p.frameLocator('#iframe-brands').locator('#searchInput').waitFor();
    const held=[];
    await p.route('**/*page=categories*',r=>{held.push(r);});
    const requested=p.waitForRequest('**/*page=categories*');
    await p.locator('#menu-categories').click();await requested;
    assert.equal(await p.locator('#brandsForm[inert] iframe').isVisible(),true);
    assert.equal(await p.locator('.syy-frame-status:visible,.syy-frame-status .sk').count(),0);
    await p.locator('#menu-products').click();
    await p.frameLocator('#iframe-products').locator('#productBody .view').waitFor();
    for(const r of held)await r.continue();
    await p.waitForFunction(()=>document.getElementById('iframe-categories').dataset.ready==='true');
    assert.equal(await p.locator('.form-wrapper.active').getAttribute('id'),'productsForm');
    assert.equal(await p.locator('.syy-leaving,.syy-staged,.menu-item[aria-busy]').count(),0);
    await p.locator('#menu-categories').click();
    await p.frameLocator('#iframe-categories').locator('#searchInput').waitFor();
    assert.equal(held.length,1);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Profile and user-management frames announce readiness even without business freshness registration',async()=>{
    const p=await pageFor('index.html','admin');
    for(const id of ['profile','manageusers']){await p.evaluate(id=>switchPage(id),id);await p.waitForFunction(id=>document.getElementById('iframe-'+id).dataset.ready==='true',id);assert.equal(await p.locator('#'+id+'Form .syy-frame-status').isVisible(),false);assert.equal(await p.locator('#iframe-'+id).isVisible(),true);}
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Products keep first-load skeleton and apply the latest search to one complete response',async()=>{
    const p=await context.newPage();p.errors=[];p.on('pageerror',e=>p.errors.push(e.message));
    await p.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{
      apiHold='getAllProducts';const old=respond;respond=(fn,args)=>fn==='getAllProducts'?[{...fixtureProduct,productName:'Old initial result'},{...fixtureProduct,productCode:'P2',id:'P2',productName:'Newest search result'}]:old(fn,args);
    }));
    await p.goto('http://127.0.0.1:'+port+'/?file=Master_Products.html');await p.waitForFunction(()=>apiPending.length===1);
    assert.equal(await p.evaluate(()=>apiCalls[0].args[0].compact),true);
    await p.locator('#tableSearchInput').fill('Newest');assert(await p.locator('.syy-loading-table .sk').count()>0);
    assert.equal(await p.locator('#productBody .sk').count(),0);
    await p.evaluate(()=>apiPending.shift()());await p.waitForFunction(()=>document.getElementById('productBody').textContent.includes('Newest search result'));
    assert.doesNotMatch(await p.locator('#productBody').innerText(),/Old initial/);
    assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getAllProducts').length),1);
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Products render before a slow window asset loads, and edit dropdown failures cannot hide rows or open an incomplete form',async()=>{
    const p=await context.newPage();p.errors=[];p.on('pageerror',e=>p.errors.push(e.message));let heldAsset;
    await p.route('**/slow-display-asset',r=>{heldAsset=r;});
    await p.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{const img=new Image();img.src='/slow-display-asset';document.body.appendChild(img);}));
    await p.goto('http://127.0.0.1:'+port+'/?file=Master_Products.html',{waitUntil:'domcontentloaded'});await p.locator('#productBody .view').first().waitFor();
    assert.equal(await p.evaluate(()=>document.readyState),'interactive');
    assert.deepEqual(await p.evaluate(()=>apiCalls.map(call=>call.fn)),['getAllProducts','getProductImageCatalog']);
    await p.evaluate(()=>{apiFailure='getAllMasterDropdowns';openEditModal('P1');});await p.waitForFunction(()=>!productMastersLoading);
    assert.match(await p.locator('#productBody').innerText(),/Test Part/);assert.equal(await p.locator('#productModal.active').count(),1);
    assert.equal(await p.locator('#modalBtnSave').getAttribute('aria-disabled'),'true');
    await p.evaluate(()=>{apiFailure='';});await p.locator('#referenceStatus button').click();await p.waitForFunction(()=>productMastersReady);await p.locator('#productModal.active').waitFor();assert.equal(await p.locator('#inp_productName').inputValue(),'Test Part');
    assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getAllMasterDropdowns').length),2);await heldAsset.fulfill({status:204,body:''});await p.waitForLoadState();assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Malformed product responses show retry, preserve valid old rows and a valid empty result remains distinct',async()=>{
    const p=await pageFor('Master_Products.html');await p.evaluate(()=>{const old=respond;respond=(fn,args)=>fn==='getAllProducts'?{}:old(fn,args);productCatalogLoaded=false;productsCache=[];loadTable();});
    await p.waitForFunction(()=>document.getElementById('productBody').textContent.includes('รูปแบบข้อมูลสินค้าไม่ถูกต้อง'));assert.match(await p.locator('#recordCount').innerText(),/โหลดไม่สำเร็จ/);
    await p.evaluate(()=>{respond=()=>[fixtureProduct];loadTable();});await p.locator('#productBody .view').waitFor();
    await p.evaluate(()=>{respond=()=>({});loadTable();});await p.waitForFunction(()=>!productLoading);assert.match(await p.locator('#productBody').innerText(),/Test Part/);
    await p.evaluate(()=>{respond=()=>[];loadTable();});await p.waitForFunction(()=>!productLoading);assert.equal(await p.locator('#productBody .view').count(),0);assert.doesNotMatch(await p.locator('#productBody').innerText(),/โหลดไม่สำเร็จ/);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Read deadline releases observers while an explicit retry joins the physical request without a duplicate read',async()=>{
    const p=await pageFor('Master_Brands.html');await p.clock.install();await p.evaluate(()=>{
      apiHold='getDeadlineFixture';window.deadlineErrors=0;window.deadlineValues=[];
      for(let i=0;i<2;i++)callApi('getDeadlineFixture',[],x=>deadlineValues.push(x),e=>{if(e.timeout)deadlineErrors++;});
    });await p.clock.fastForward(45001);assert.equal(await p.evaluate(()=>deadlineErrors),2);assert.equal(await p.evaluate(()=>syyPendingReads.size),0);assert.equal(await p.evaluate(()=>syyUxBusy),0);assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getDeadlineFixture').length),1);
    await p.evaluate(()=>{respond=()=>({marker:'retry'});callApi('getDeadlineFixture',[],x=>deadlineValues.push(x));});
    assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getDeadlineFixture').length),1);await p.evaluate(()=>apiPending[0]());
    assert.deepEqual(await p.evaluate(()=>deadlineValues),[{marker:'retry'}]);assert.equal(await p.evaluate(()=>syyCacheStats.byApi.getDeadlineFixture.rpcCount),2);
    await p.evaluate(()=>{apiHold='saveProduct';window.writeSettled=0;callApi('saveProduct',[{docId:'P1'}],()=>writeSettled++,()=>writeSettled++);});await p.clock.fastForward(90000);assert.equal(await p.evaluate(()=>writeSettled),0);assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='saveProduct').length),1);await p.evaluate(()=>apiPending.at(-1)());assert.equal(await p.evaluate(()=>writeSettled),1);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Dashboard skeleton matches ten columns and all panels, table precedes analytics, errors recover and validated first data always renders',async()=>{
    const p=await context.newPage();p.errors=[];p.on('pageerror',e=>p.errors.push(e.message));await p.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{apiHold='getAllProducts';}));
    await p.goto('http://127.0.0.1:'+port+'/?file=index.html');await p.waitForFunction(()=>apiPending.length===1);
    assert.equal(await p.locator('#dashHealthHead th').count(),10);assert.equal(await p.locator('#dashHealthBody tr:first-child td').count(),10);assert.equal(await p.locator('#dashKpiRow .dash-kpi').count(),4);assert.equal(await p.locator('#dashAlertRow .dash-alert').count(),4);
    for(const id of ['dashChartSvgWrap','dashCatBars','dashFastMovers','dashSlowMovers','dashAging'])assert(await p.locator('#'+id+' .sk').count()>0,id);
    assert.equal(await p.locator('#btnDashExport').isDisabled(),true);assert.match(await p.locator('#dashYearSel').inputValue(),/^20/);
    assert.equal(await p.evaluate(()=>!!(document.getElementById('dashHealthCard').compareDocumentPosition(document.querySelector('.dash-row2'))&Node.DOCUMENT_POSITION_FOLLOWING)),true);
    await p.screenshot({path:path.join(output,'dashboard-loading-2026-10-19.png'),fullPage:true});
    await p.evaluate(()=>{apiFailure='getAllProducts';apiPending[0]();});assert.equal(await p.locator('#dashHealthBody td').getAttribute('colspan'),'10');assert.equal(await p.locator('#homeScreen .sk').count(),0);assert.equal(await p.locator('#btnRefresh').isEnabled(),true);
    await p.evaluate(()=>{apiFailure='';apiHold='';const transport=callApi;callApi=(fn,args,ok,fail,opts)=>transport(fn,args,data=>ok(data,{notModified:true}),fail,opts);dashLoad();});await p.waitForFunction(()=>DASH.loaded&&!DASH.loading);
    assert.equal(await p.locator('#dashKpiRow .dash-kpi').count(),4);assert.equal(await p.locator('#homeScreen .sk').count(),0);assert.equal(await p.locator('#btnDashExport').isEnabled(),true);
    await p.locator('#dashMode').click();
    assert.equal(await p.locator('#dashKpiRow').isVisible(),true);
    for(const [width,cols] of [[1440,4],[900,2],[390,1]]){await p.setViewportSize({width,height:950});assert.equal(await p.locator('#dashKpiRow').evaluate(x=>getComputedStyle(x).gridTemplateColumns.split(' ').length),cols);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await p.screenshot({path:path.join(output,'dashboard-ready-'+width+'-2026-10-19.png'),fullPage:true});}
    assert(await p.evaluate(()=>syyCacheStats.views.dashboard.last.rows===1));assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Lazy edit metadata preserves a recovering product draft while waiting or failing, then restores fields without a write',async()=>{
    const p=await pageFor('Master_Products.html');await p.waitForFunction(()=>syyDrafts.product.ready);await p.evaluate(()=>{
      apiHold='getAllMasterDropdowns';window.recoveryDraft={fields:{inp_productName:'Unsaved product',inp_brandId:'B1',inp_currentStock:'10'},editingDocId:'P1',originalStock:'10',cars:[],images:[],base64:[],primary:0,imageDirty:false};
      syyDrafts.product.adapter.restore(recoveryDraft);syyDraftFlush();
    });assert.equal(await p.evaluate(()=>syyLocalGet('draft','product').fields.inp_productName),'Unsaved product');
    await p.evaluate(()=>{apiFailure='getAllMasterDropdowns';apiPending.shift()();syyDraftFlush();});assert.equal(await p.evaluate(()=>syyLocalGet('draft','product').fields.inp_productName),'Unsaved product');
    await p.evaluate(()=>{apiFailure='';apiHold='';syyDrafts.product.adapter.restore(syyLocalGet('draft','product'));});await p.locator('#productModal.active').waitFor();assert.equal(await p.locator('#inp_productName').inputValue(),'Unsaved product');assert.equal(await p.locator('#inp_brandId').inputValue(),'B1');assert.equal(await p.evaluate(()=>apiCalls.some(x=>/^(save|issue|commit)/.test(x.fn))),false);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Dashboard renders only fifty of ten thousand matching rows while search, totals and scroll restoration use the entire data set without RPCs',async()=>{
    const p=await pageFor('index.html');await p.locator('#dashMode').click();await p.evaluate(()=>{
      apiCalls=[];DASH.products=Array.from({length:10000},(_,i)=>({...fixtureProduct,id:'P'+String(i).padStart(5,'0'),productCode:'P'+String(i).padStart(5,'0')}));allProducts=DASH.products;DASH.tab='all';DASH.sortKey='code';DASH.sortDir='asc';dashBuildAggregates();dashRenderAll();
    });assert.equal(await p.locator('#dashHealthBody tr').count(),50);assert.equal(await p.evaluate(()=>DASH._sortedRows.length),10000);assert.match(await p.locator('#dashHealthFoot').innerText(),/10,?000/);
    await p.locator('#dashHealthCard .table-wrap').evaluate(h=>h.scrollTop=h.scrollHeight);
    await p.waitForFunction(()=>DASH.healthWindow.start===9950);
    assert.match(await p.locator('#dashHealthBody tr:last-child').innerText(),/P09999/);
    await p.evaluate(()=>dashRenderAll());assert.equal(await p.evaluate(()=>DASH.healthWindow.start),9950);
    await p.locator('#btnDashExport').click();
    const exports=p.locator('dialog.syy-grid-dialog');
    assert.equal(await exports.locator('input[value="page"]').count(),0);
    assert.equal(await exports.locator('input[value="filtered"]').isChecked(),true);
    assert.match(await exports.innerText(),/ทั้งหมดตามตัวกรอง · 10000 รายการ/);
    await p.keyboard.press('Escape');
    const codeFilter=p.locator('#dashHealthHead [data-xlf-col="code"]');
    await codeFilter.click({timeout:4000});
    await p.locator('.xlf-report .xlf-search').fill('P0999');
    await p.locator('.xlf-report .xlf-btn-ok').click();
    assert.equal(await p.evaluate(()=>DASH._sortedRows.length),10);
    await p.locator('#btnDashExport').click();
    assert.match(await exports.innerText(),/ทั้งหมดตามตัวกรอง · 10 รายการ/);
    await p.keyboard.press('Escape');
    await p.evaluate(()=>dashClearFilters());
    assert.equal(await p.evaluate(()=>DASH._sortedRows.length),10000);
    await p.locator('#dashSearch').fill('P09999');await p.waitForFunction(()=>DASH._sortedRows.length===1);assert.equal(await p.locator('#dashHealthBody tr').count(),1);assert.match(await p.locator('#dashHealthBody').innerText(),/P09999/);assert.equal(await p.locator('#dashHealthPrev,#dashHealthNext').count(),0);assert.equal(await p.evaluate(()=>apiCalls.length),0);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Sales aliases are clickable by staff, fetch complete recorded details by internal identity and reuse validated cache',async()=>{
    const p=await pageFor('index.html');await p.evaluate(()=>{
      const ts=new Date();DASH.year=ts.getFullYear();DASH.month=ts.getMonth();
      const line={id:'SI-private-uuid-1',docNo:'SI-private-uuid',billNo:'SI-20261019-0001',type:'OUT',reason:'ขายหน้าร้าน',productCode:'P1',productName:'Saved part',qty:2,unitPrice:125,hasUnitPrice:true,stockBefore:10,stockAfter:8,timestamp:ts.toISOString(),ts};
      DASH.movements=[line];fixtureMovementDetails[line.docNo]={docNo:line.docNo,billNo:line.billNo,complete:true,movements:[line,{...line,id:'SI-private-uuid-2',productCode:'P2',productName:'Server-only line <unsafe>',qty:1,unitPrice:0}]};
      const original=respond;respond=(fn,args)=>fn==='getStockMovementDetail'?{__syyCache:1,version:'bill-test',expiresAt:Date.now()+120000,data:original(fn,args)}:original(fn,args);
      dashBuildAggregates();dashOpenDoc('sales');
    });const link=p.locator('[data-sales-doc="SI-private-uuid"]');assert.equal(await link.innerText(),'SI-25691019-0001');assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getStockMovementDetail').length),0);
    await link.click();await p.waitForFunction(()=>document.getElementById('dashBillBody').textContent.includes('Server-only line'));assert.match(await p.locator('#dashBillBody').innerText(),/250\.00/);assert.equal(await p.locator('#dashBillBody unsafe').count(),0);assert.match(await p.locator('#dashBillBody').innerText(),/SI-private-uuid/);assert.match(await p.locator('#dashBillBody').innerText(),/SI-25691019-0001/);
    assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getStockMovementDetail')[0].args[0]),'SI-private-uuid');assert.equal(await p.locator('#dashBillBody input, #dashBillBody select').count(),0);
    await p.keyboard.press('Escape');assert.equal(await p.locator('#dashBillModal.active').count(),0);assert.equal(await p.evaluate(()=>DASH.docType),'sales');assert.equal(await link.evaluate(x=>document.activeElement===x),true);
    await link.click();await p.waitForFunction(()=>document.getElementById('dashBillBody').textContent.includes('Server-only line'));assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getStockMovementDetail').length),1);
    await p.setViewportSize({width:390,height:844});assert.equal(await p.locator('#dashBillModal').evaluate(el=>el.getBoundingClientRect().right<=innerWidth),true);await p.screenshot({path:path.join(output,'sales-bill-detail-mobile-2026-10-19.png')});assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Sales detail handles network retry, coalesces double opens and ignores late responses after close',async()=>{
    const p=await pageFor('index.html');await p.evaluate(()=>{fixtureMovements=[{id:'SI-a-1',docNo:'SI-a',billNo:'SI-20261019-0002',qty:1,type:'OUT',productName:'Delayed bill',timestamp:new Date().toISOString()}];apiHold='getStockMovementDetail';dashOpenBill('SI-a');dashOpenBill('SI-a');});
    await p.locator('#dashBillBody tbody tr[data-syy-skeleton]').first().waitFor();assert.equal(await p.locator('#dashBillBody tbody tr[data-syy-skeleton]').first().locator('td').count(),await p.locator('#dashBillBody thead th').count());assert.equal(await p.locator('#dashBillBody .syy-loading-overlay').count(),0);
    assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getStockMovementDetail').length),1);await p.evaluate(()=>{dashCloseBill();apiPending.shift()();});await p.waitForTimeout(30);assert.equal(await p.locator('#dashBillModal.active').count(),0);
    await p.evaluate(()=>{apiFailure='getStockMovementDetail';dashOpenBill('SI-a');apiPending.shift()();});await p.getByRole('button',{name:'ลองอีกครั้ง',exact:true}).waitFor();
    await p.evaluate(()=>{apiHold='';apiFailure='';});await p.getByRole('button',{name:'ลองอีกครั้ง',exact:true}).click();await p.waitForFunction(()=>document.getElementById('dashBillBody').textContent.includes('Delayed bill'));assert.equal(await p.evaluate(()=>apiCalls.some(x=>/^(save|issue|commit)/.test(x.fn))),false);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Viewer keeps sales summaries without expanding staff-only movement detail permissions',async()=>{
    const p=await pageFor('index.html','viewer');await p.evaluate(()=>{const ts=new Date();DASH.year=ts.getFullYear();DASH.month=ts.getMonth();DASH.movements=[{id:'SI1-1',docNo:'SI1',billNo:'SI-20261019-0003',type:'OUT',reason:'ขายหน้าร้าน',qty:1,unitPrice:125,productCode:'P1',timestamp:ts.toISOString(),ts}];dashBuildAggregates();dashOpenDoc('sales');dashOpenBill('SI1');});
    assert.match(await p.locator('#dashDrawerRoot').innerText(),/SI-25691019-0003/);assert.equal(await p.locator('[data-sales-doc]').count(),0);assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getStockMovementDetail').length),0);assert.equal(await p.locator('#dashBillModal.active').count(),0);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Stock history searches human bill alias while detail still uses immutable Doc_No and legacy fallback',async()=>{
    const p=await pageFor('StockIssue.html');await p.evaluate(()=>{fixtureMovements=[{id:'SI-legacy-1',docNo:'SI-legacy',billNo:'SI-20261019-0004',type:'OUT',productCode:'P1',productName:'Saved part',qty:1,unitPrice:0,hasUnitPrice:true,timestamp:new Date().toISOString()}];switchTab('history');});await p.waitForFunction(()=>document.querySelector('#mvBody .movement-link'));
    await p.locator('#mvSearchInput').fill('SI-20261019-0004');assert.equal(await p.locator('#mvBody .movement-link').innerText(),'SI-20261019-0004');await p.locator('#mvBody .movement-link').click();await p.waitForFunction(()=>document.getElementById('movementDetailBody').textContent.includes('SI-20261019-0004'));assert.equal(await p.evaluate(()=>apiCalls.find(x=>x.fn==='getStockMovementDetail').args[0]),'SI-legacy');assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Product image badges and targeted fallback preserve the image gallery for view and edit',async()=>{
    const p=await pageFor('Master_Products.html');await p.evaluate(()=>{productsCache.forEach(p=>{p.imageDataLoaded=false;p.imageUrl='';p.imageUrls=[];});window.imageReads=0;const old=respond;respond=(fn,args,meta)=>{if(fn==='getProductImageBatch'){imageReads++;return {P1:{imageUrl:'https://example.invalid/detail.jpg',imageUrls:['https://example.invalid/detail.jpg'],imageUpdateTime:'image-v1',primaryImageIndex:0}};}return old(fn,args,meta);};apiHold='getProductImageBatch';filterAndRenderTable(true);});
    assert.equal(await p.locator('#productBody img').count(),0);assert.equal(await p.evaluate(()=>apiCalls.find(x=>x.fn==='getAllProducts').args[0].compact),true);assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getProductImageBatch').length),0);
    const badge=p.locator('#productBody .product-image-badge');
    for(const status of [true,false,null]){
      await p.evaluate(value=>{productsCache[0].hasImage=value;filterAndRenderTable(true);},status);
      assert.equal(await badge.count(),status===true?1:0);
    }
    assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getProductImageBatch').length),0);
    await p.evaluate(()=>{apiHold='getProductImageBatch';openViewModal('P1');openViewModal('P1');});
    await p.waitForFunction(()=>apiPending.length===1);
    assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getProductImageBatch').length),1);await p.evaluate(()=>{apiHold='';apiPending.shift()();});await p.locator('#viewProductModal.active').waitFor();assert.equal(await p.evaluate(()=>productsCache[0].imageUpdateTime),'image-v1');assert.equal(await badge.innerText(),'มีรูป');await p.evaluate(()=>{closeModal('viewProductModal');openEditModal('P1');});await p.locator('#productModal.active').waitFor();assert.equal(await p.evaluate(()=>imageReads),1);assert.equal(await p.evaluate(()=>productImageDraftDirty),false);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Admin correction requires a current preview, survives uncertain response/reload and retries the exact operation once',async()=>{
    const p=await pageFor('StockIssue.html','admin');await p.evaluate(()=>{window.correctionFixture={docNo:'SI-original',billNo:'SI-20261028-0001',complete:true,movements:[{id:'SI-original-1',docNo:'SI-original',type:'OUT',issueStatus:'active',issueRevision:0,productCode:'P1',productName:'Part',qty:5,unitPrice:200,hasUnitPrice:true,reason:'ขายหน้าร้าน'}]};const old=respond;respond=(fn,args)=>fn==='getStockIssueCorrectionPreview'?{previewToken:'confirmed-preview',oldAmount:1000,newAmount:600,changes:[{productCode:'P1',before:12,after:14,delta:2}],warning:'ตรวจใบกำกับแยกต่างหาก'}:old(fn,args);renderMovementDetail(correctionFixture);openModal('movementDetailModal');});
    await p.getByRole('button',{name:'แก้ไขรายการสินค้า',exact:true}).click();assert.equal(await p.locator('#correctionLines').isVisible(),true);assert.equal(await p.locator('#correctionAction').inputValue(),'replace');await p.locator('#correctionReason').fill('แก้ไขจำนวนที่บันทึกผิด');await p.locator('.correction-qty').fill('3');assert(await p.locator('#correctionConfirm').isDisabled());await p.locator('#correctionPreviewButton').click();await p.waitForFunction(()=>!correctionBusy&&correctionPayload);assert.match(await p.locator('#correctionPreview').innerText(),/12 → 14/);await p.screenshot({path:path.join(output,'stock-correction-preview-desktop.png')});await p.setViewportSize({width:390,height:844});assert.equal(await p.locator('#issueCorrectionModal .modal-box').evaluate(el=>el.getBoundingClientRect().right<=innerWidth),true);await p.screenshot({path:path.join(output,'stock-correction-preview-mobile.png')});await p.setViewportSize({width:1365,height:950});
    const request=await p.evaluate(()=>JSON.parse(JSON.stringify(correctionPayload)));await p.evaluate(()=>{apiHold='correctStockIssue';commitIssueCorrection();commitIssueCorrection();});assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='correctStockIssue').length),1);await p.evaluate(()=>{apiFailure='correctStockIssue';apiPending.shift()();});assert.equal(await p.evaluate(()=>correctionUncertain),true);assert(await p.locator('#correctionAction').isDisabled());
    await p.reload();await p.locator('#issueCorrectionModal.active').waitFor();assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='correctStockIssue').length),0);assert.equal(await p.evaluate(()=>correctionPayload.requestId),request.requestId);await p.evaluate(()=>{const old=respond;respond=(fn,args)=>fn==='correctStockIssue'?{success:true,action:'replace',replacementBillNo:'SI-20261028-0002',productStocks:[{productCode:'P1',currentStock:14}]}:old(fn,args);});await p.locator('#correctionConfirm').click();await p.waitForFunction(()=>!correctionPayload&&!correctionBusy);assert.deepEqual(await p.evaluate(()=>apiCalls.find(x=>x.fn==='correctStockIssue').args[0]),request);assert.equal(await p.evaluate(()=>products[0].currentStock),14);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('History edits quantities, restores removed lines and separates save from cancellation with safe retry',async()=>{
    const p=await pageFor('StockIssue.html','admin');await p.evaluate(()=>{
      const lines=[1,2,3].map(i=>({id:'BILL-'+i,docNo:'BILL',billNo:'SI-20261029-0001',type:'OUT',issueStatus:'active',issueRevision:0,productCode:'P'+i,productName:'Saved item '+i,qty:i,unitPrice:i*100,hasUnitPrice:true,reason:'ขายหน้าร้าน'}));
      fixtureMovements=[lines[0]];fixtureMovementDetails.BILL={docNo:'BILL',billNo:'SI-20261029-0001',complete:true,movements:lines};
      const old=respond;respond=(fn,args)=>fn==='getStockIssueCorrectionPreview'?{previewToken:'current-preview',oldAmount:1400,newAmount:args[0].action==='cancel'?0:900,changes:[{productCode:'P1',before:5,after:8,delta:3}],warning:'ตรวจใบกำกับแยกต่างหาก'}:old(fn,args);switchTab('history');
    });
    await p.locator('#mvBody .movement-link').click();await p.getByRole('button',{name:'แก้ไขรายการสินค้า',exact:true}).click();assert.equal(await p.locator('#correctionLines .correction-line').count(),3);assert.match(await p.locator('#correctionLines').innerText(),/Saved item 3/);
    const reads=await p.evaluate(()=>apiCalls.length);
    assert.equal(await p.locator('#correctionLines input:not(.correction-qty), #correctionProductSearch').count(),0);
    const line=p.locator('#correctionLines .correction-line').nth(1);
    await line.getByRole('button',{name:/ลบรายการสินค้า/}).click();assert(await line.locator('.correction-qty').isDisabled());
    await line.getByRole('button',{name:/คืนรายการสินค้า/}).click();assert(await line.locator('.correction-qty').isEnabled());
    await line.getByRole('button',{name:/ลบรายการสินค้า/}).click();await p.locator('.correction-qty').first().fill('3');
    assert.equal(await p.evaluate(()=>apiCalls.length),reads);
    await p.locator('#correctionReason').fill('แก้ไขรายการสินค้าในบิล');
    await p.locator('#correctionPreviewButton').click();await p.waitForFunction(()=>!!correctionPayload&&!correctionBusy);
    assert.equal(await p.evaluate(()=>correctionPayload.action),'replace');
    assert.deepEqual(await p.evaluate(()=>correctionPayload.items),[{productCode:'P1',qty:'3',unitPrice:100},{productCode:'P3',qty:'3',unitPrice:300}]);
    assert(await line.locator('.correction-qty').isDisabled());assert(await p.locator('#correctionConfirm').isEnabled());
    await p.locator('#correctionCancelBill').click();assert.equal(await p.locator('#correctionConfirm').isVisible(),false);assert.equal(await p.locator('#correctionCancelConfirm').isVisible(),true);assert(await p.locator('#correctionCancelConfirm').isDisabled());assert.equal(await p.evaluate(()=>apiCalls.some(x=>x.fn==='correctStockIssue')),false);
    await p.locator('#correctionPreviewButton').click();await p.waitForFunction(()=>!!correctionPayload&&!correctionBusy);assert.equal(await p.evaluate(()=>correctionPayload.action),'cancel');assert.deepEqual(await p.evaluate(()=>correctionPayload.items),[]);
    await p.screenshot({path:path.join(output,'history-cancel-separate-buttons.png')});const payload=await p.evaluate(()=>JSON.parse(JSON.stringify(correctionPayload)));
    await p.evaluate(()=>apiHold='correctStockIssue');await p.locator('#correctionCancelConfirm').click();await p.evaluate(()=>{apiFailure='correctStockIssue';apiPending.shift()();});assert.equal(await p.evaluate(()=>correctionUncertain),true);assert(await p.locator('#correctionCancelBill').isDisabled());
    await p.reload();await p.locator('#issueCorrectionModal.active').waitFor();assert.equal(await p.locator('#correctionConfirm').isVisible(),false);assert.equal(await p.locator('#correctionCancelConfirm').innerText(),'ตรวจผลคำขอเดิม');assert.equal(await p.evaluate(()=>apiCalls.some(x=>x.fn==='correctStockIssue')),false);
    await p.evaluate(()=>{const old=respond;respond=(fn,args)=>fn==='correctStockIssue'?{success:true,action:'cancel',productStocks:[]}:old(fn,args);});await p.locator('#correctionCancelConfirm').click();await p.waitForFunction(()=>!correctionBusy&&!correctionPayload);assert.deepEqual(await p.evaluate(()=>apiCalls.find(x=>x.fn==='correctStockIssue').args[0]),payload);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Staff sees correction status, related bills and paged audit but never an Admin correction button',async()=>{
    const p=await pageFor('StockIssue.html');await p.evaluate(()=>{const row={id:'OLD-1',docNo:'OLD',type:'OUT',qty:5,unitPrice:200,hasUnitPrice:true,issueStatus:'replaced',replacedBy:'NEW',correctionId:'SC-request-12345'};fixtureMovementDetails.NEW={docNo:'NEW',complete:true,movements:[{...row,id:'NEW-1',docNo:'NEW',issueStatus:'active',replacedBy:''}]};const old=respond;respond=(fn,args)=>fn==='getStockIssueCorrectionHistory'?{entries:[{action:'replace',user:'admin',reason:'แก้จำนวน <unsafe>',previousNote:'old',note:'new',timestamp:'2026-10-28T05:00:00Z'}],nextCursor:''}:old(fn,args);renderMovementDetail({docNo:'OLD',complete:true,movements:[row],correction:{user:'admin',reason:'changed'}});openModal('movementDetailModal');});
    assert.equal(await p.getByRole('button',{name:'แก้ไขรายการสินค้า',exact:true}).count(),0);assert.equal(await p.evaluate(()=>apiCalls.some(x=>x.fn==='getStockIssueCorrectionHistory')),false);await p.getByRole('button',{name:'ดูประวัติการแก้ไข',exact:true}).click();await p.waitForFunction(()=>document.querySelector('.syy-audit-rows').textContent.includes('แก้จำนวน'));assert.equal(await p.locator('.syy-audit-rows unsafe').count(),0);await p.locator('[data-related-doc="NEW"]').click();await p.waitForFunction(()=>movementDetailDocNo==='NEW'&&document.getElementById('movementDetailBody').textContent.includes('NEW'));assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Dashboard correction ledger nets sales, cost, quantity and bill count without inventing receipts, including cross-month reversal',async()=>{
    const p=await pageFor('index.html');const same=await p.evaluate(()=>{DASH.year=2026;DASH.month=9;DASH.gran='m';const base={docNo:'OLD',type:'OUT',reason:'ขายหน้าร้าน',productCode:'P1',unitPrice:200,costPrice:100,qty:5,timestamp:'2026-10-01T05:00:00Z',ts:new Date('2026-10-01T05:00:00Z'),issueStatus:'replaced'};DASH.movements=[base,{...base,docNo:'REV',qty:-5,reversal:true,billCountDelta:-1,timestamp:'2026-10-28T05:00:00Z',ts:new Date('2026-10-28T05:00:00Z')},{...base,docNo:'NEW',qty:3,issueStatus:'active',timestamp:'2026-10-28T05:00:00Z',ts:new Date('2026-10-28T05:00:00Z')}];dashBuildAggregates();return dashPeriod().cur;});
    assert.equal(same.salesQty,3);assert.equal(same.salesValue,600);assert.equal(same.salesBills,1);assert.equal(same.issueValue,300);assert.equal(same.recvQty,0);
    const cross=await p.evaluate(()=>{DASH.movements[0].timestamp='2026-09-30T05:00:00Z';DASH.movements[0].ts=new Date(DASH.movements[0].timestamp);dashBuildAggregates();return dashPeriod().cur;});assert.equal(cross.salesQty,-2);assert.equal(cross.salesValue,-400);assert.equal(cross.salesBills,0);assert.equal(cross.recvQty,0);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Tax list does not wait for editor catalog and preserves a pending recovered draft across editor failure/retry',async()=>{
    const p=await pageFor('Master_Tax_Invoice.html');await p.evaluate(()=>{invoiceEditorReady=false;productsCache=[];customersCache=[];window.editorCalls=0;const old=respond;respond=(fn,args)=>{if(fn==='getTaxInvoicePageData'){editorCalls++;return args[1]?.deferSections?{invoices:[fixtureInvoice],availableYears:[2569]}:old(fn,args);}return old(fn,args);};loadAll(2569,null,null,true);});await p.waitForFunction(()=>!syyFreshState.busy);assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getTaxInvoicePageData').at(-1).args[1].deferSections),true);assert.equal(await p.evaluate(()=>invoiceEditorReady),false);
    await p.evaluate(()=>{apiHold='getTaxInvoicePageData';window.invoiceRecovery={fields:{modalBuyerName:'Pending buyer'},items:[{name:'Draft item',qty:2,unitPrice:55,unit:'ชิ้น'}]};syyDrafts.invoice.adapter.restore(invoiceRecovery);});await p.waitForFunction(()=>apiPending.length>0);await p.evaluate(()=>{apiFailure='getTaxInvoicePageData';apiPending.shift()();syyDraftFlush();});assert.equal(await p.evaluate(()=>syyLocalGet('draft','invoice').fields.modalBuyerName),'Pending buyer');await p.evaluate(()=>{apiFailure='';apiHold='';syyDrafts.invoice.adapter.restore(invoiceRecovery);});await p.locator('#invoiceModal.active').waitFor();assert.equal(await p.locator('#modalBuyerName').inputValue(),'Pending buyer');assert.equal(await p.locator('.item-name').inputValue(),'Draft item');assert.equal(await p.evaluate(()=>apiCalls.some(x=>x.fn==='saveTaxInvoice')),false);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('PO history can load while create data is held; refreshing a separate pending summary never resurrects stale history rows',async()=>{
    const p=await pageFor('Purchase_Orders.html');await p.evaluate(()=>{purchaseHistoryLoaded=false;purchaseCreateLoaded=false;const old=respond;respond=(fn,args)=>fn==='getPurchaseOrderPageData'&&args[0]?.section==='history'?{purchaseOrders:[{poId:'PO1',poNumber:'PO1',status:'Pending',totalAmount:100,totalQty:1,vendorName:'Vendor',items:[{productCode:'P1',qty:1}],orderDate:'2026-10-28'}],pendingSummary:{orders:{PO1:{status:'Pending',codes:['P1']}},pendingCount:1},pageInfo:{hasMore:false}}:fn==='getPurchaseOrderPageData'&&args[0]?.section==='create'?{lowStockItems:[],pendingSummary:{orders:{},pendingCount:0}}:old(fn,args);switchTab('history');});await p.waitForFunction(()=>!syyFreshState.busy);assert.equal(await p.evaluate(()=>purchaseHistoryLoaded),true);assert.equal(await p.evaluate(()=>purchaseCreateLoaded),false);assert.equal(await p.locator('#statLowCount').innerText(),'—');assert.equal(await p.locator('#statPendingPO').innerText(),'1');await p.evaluate(()=>{apiHold='getPurchaseOrderPageData';switchTab('create');});await p.waitForFunction(()=>apiPending.length===1);await p.evaluate(()=>switchTab('history'));assert.equal(await p.locator('#historyTableBody tr').count(),1);await p.evaluate(()=>{apiHold='';apiPending.shift()();});await p.waitForFunction(()=>purchaseCreateLoaded);assert.equal(await p.locator('#statPendingPO').innerText(),'0');assert.equal(await p.evaluate(()=>!!pendingProductCodes.P1),false);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Purchase picker searches 10000 local SKUs, handles hostile labels and splits 201 lines without extra requests',async()=>{
    const p=await pageFor('Purchase_Orders.html');
    const calls=await p.evaluate(()=>{
      purchaseVendors=[{vendorId:'VX',vendorName:'Vendor <img onerror="window.injected=1">'}];
      lowStockItems=Array.from({length:10000},(_,i)=>({...fixtureProduct,productCode:'SKU'+i,
        productName:i===9999?'<img src=x onerror="window.injected=1"> ผ้าเบรก':'Part '+i,
        vendorId:'VX',currentStock:0,minStock:2,barcode:'B'+i,brandName:'Maker',partNumber:'PN'+i}));
      purchaseCreateLoaded=true;renderCreateTab();
      return apiCalls.length;
    });
    assert.equal(await p.locator('.order-table tbody tr').count(),50);
    await p.locator('[data-act=page]').last().click();
    assert.equal(await p.locator('#poQty_SKU50').count(),1);
    await p.locator('#createSearchBar').fill('ผ้าเบรก PN9999');
    assert.equal(await p.locator('.order-table tbody tr').count(),1);
    for(const width of [1365,1024,768,390,320]){
      await p.setViewportSize({width,height:844});
      const overflow=await p.evaluate(()=>[document.documentElement,...document.querySelectorAll('#syy-purchase,.order-table,.board>.pane:first-child')].filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>[el.tagName,el.className,el.scrollWidth,el.clientWidth]));
      assert.deepEqual(overflow,[],'width '+width+': '+JSON.stringify(overflow));
    }
    await p.locator('#createSearchBar').fill('B9999');
    await p.locator('#createSearchBar').press('Enter');
    assert.equal(await p.locator('#poCartCount').innerText(),'1');
    await p.locator('#tabBtnCart').click();
    assert.equal(await p.locator('#syy-purchase img').count(),0);
    assert.equal(await p.evaluate(()=>window.injected),undefined);
    const sizes=await p.evaluate(()=>{
      pickBatch(lowStockItems.slice(0,200),true);openConfirmModal(null);
      return [pendingConfirmVendor,...orderQueue].map(g=>g.items.length);
    });
    assert.deepEqual(sizes,[200,1]);
    assert.equal(await p.evaluate(()=>apiCalls.length),calls);
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Purchase workspace uses real supplier IDs, separates unpriced first purchases, splits PO and retries failed supplier only',async()=>{
    const p=await pageFor('Purchase_Orders.html');
    await p.evaluate(()=>{
      const previous=respond;
      window.sentOrders=[];
      respond=(name,args,meta)=>{
        if(name==='getPurchaseOrderPageData'&&args[0].section==='history')return {purchaseOrders:structuredClone(purchaseOrders),pageInfo:{hasMore:false}};
        if(name==='getPurchaseOrderPageData'&&args[0].section==='prices')return {prices:{V1:{cost:80}}};
        if(name==='savePurchaseOrder'){
          const req=structuredClone(args[0]);sentOrders.push(req);
          return sentOrders.length===2?{success:false,message:'retry'}:{success:true,id:'PO-'+sentOrders.length};
        }
        return previous(name,args,meta);
      };
      purchaseVendors=['ไทยรุ่งอะไหล่','สยามออโต้พาร์ท'].map((vendorName,i)=>({vendorId:'V'+(i+1),vendorName}));
      lowStockItems=Array.from({length:56},(_,i)=>({...fixtureProduct,productCode:'A'+i,productName:i?'อะไหล่ '+i:'ผ้าเบรกหน้า',
        vendorId:i===2?'':'V1',currentStock:0,minStock:4,barcode:'BAR'+i}));
      pendingSummary={orders:{P:{poId:'P',status:'PartiallyReceived',codes:['A1'],orderDate:businessDate(),vendorId:'V1',totalAmount:300,totalQty:3,items:[{productCode:'A1',qty:3,receivedQty:1}]}}};
      rebuildPendingProductCodes();renderCreateTab();
    });
    assert.equal(await p.locator('[data-act=bulk]').innerText(),'เลือกทั้งหมด (54)');
    await p.locator('#po-page-check').check();
    assert.equal(await p.locator('#poCartCount').innerText(),'48');
    await p.locator('[data-act=bulk]').click();
    assert.equal(await p.locator('#poCartCount').innerText(),'54');
    await p.locator('[data-act=unpick]').click();
    await p.locator('[data-pick="0"]').check();
    await p.locator('[data-act=compare][data-id="0"]').click();
    await p.locator('.offer').filter({hasText:'สยามออโต้พาร์ท'}).click();
    await p.locator('[data-act=holdPrice]').click();
    assert.deepEqual(await p.evaluate(()=>purchaseDraft().inquiries.A0),{vendorId:'V2',qty:4});
    await p.locator('#tabBtnCart').click();
    assert.equal(await p.locator('[data-act=review]').count(),0);
    await p.locator('[data-act=compare]').click();
    await p.locator('#po-price').fill('25.123');
    assert(await p.locator('[data-act=applySource]').isDisabled());
    await p.locator('#po-price').fill('25.25');
    await p.locator('[data-act=applySource]').click();
    assert.equal(await p.locator('[data-line="0"]').innerText(),'฿101');
    await p.locator('#tabBtnCreate').click();
    await p.locator('[data-pick="1"]').check();
    assert.equal(await p.locator('#poQty_A1').inputValue(),'2');
    await p.locator('#tabBtnCart').click();
    await p.locator('[data-act=review][data-id=all]').click();
    assert.equal(await p.locator('#confirmTotalAmount').innerText(),'฿ 301');
    await p.locator('#btnConfirmSave').click();
    await p.waitForFunction(()=>sentOrders.length===2&&!orderBusy);
    assert.equal(await p.evaluate(()=>purchaseSelection(lowStockItems).selected.length),1);
    await p.locator('#btnConfirmSave').click();
    await p.waitForFunction(()=>createdOrders.length===2);
    assert.deepEqual(await p.evaluate(()=>sentOrders.map(r=>[r.vendorId,r.items[0].productCode,r.items[0].costPrice])),[['V2','A0',25.25],['V1','A1',100],['V1','A1',100]]);
    assert.equal(await p.evaluate(()=>lowStockItems[0].vendorId),'V1');
    await p.locator('#btnConfirmClose').click();
    await p.locator('#tabBtnReceive').click();
    assert.equal(await p.locator('#poIncoming tr').count(),1);
    await p.locator('#tabBtnCreate').click();
    await p.locator('[data-act=compare][data-id="2"]').click();
    await p.waitForFunction(()=>!poCompare.loading);
    await p.locator('.offer').first().click();
    assert.equal(await p.locator('#po-price').inputValue(),'80');
    await p.locator('[data-act=applySource]').click();
    assert.equal(await p.evaluate(()=>poSources.A2.vendorId),'V1');
    await p.locator('#tabBtnHistory').click();
    await p.evaluate(()=>openDetailModal('PO-1'));
    await p.getByRole('button',{name:'ตัวอย่างก่อนพิมพ์'}).click();
    assert.match(await p.locator('#poPaper').textContent(),/สยามออโต้พาร์ท/);
    await p.locator('#poPreview .btn-ghost').click();
    await p.getByRole('button',{name:'คัดลอกใบสั่งซื้อ'}).click();
    assert.equal(await p.evaluate(()=>poSources.A0.costPrice),25.25);
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Purchase tables use Master controls, keep staff actions scoped and search the history section once',async()=>{
    const p=await pageFor('Purchase_Orders.html','staff');
    await p.evaluate(()=>{
      purchaseHistoryLoaded=false;purchaseCreateLoaded=true;
      lowStockItems=[{productCode:'CODE-70',productName:'Brake shoe',vendorId:'V1',vendorName:'Vendor',suggestedQty:2,costPrice:15}];
      renderCreateTab();
      const rows=[['PO-1','Pending',100],['PO-2','Received',20]].map(([poId,status,totalAmount])=>({
        poId,status,totalAmount,orderDate:'2026-10-28',vendorName:'Vendor',totalQty:1,items:[{productCode:'CODE-70',qty:1}]
      }));
      const old=respond;
      respond=(fn,args)=>{
        if(fn!=='getPurchaseOrderPageData'||args[0]?.section!=='history')return old(fn,args);
        const search=args[0].search||{};
        return {purchaseOrders:rows.filter(row=>!search.number||row.poId===search.number),pageInfo:{hasMore:false,search}};
      };
    });
    await p.locator('#createSearchBar').fill('CODE-70');
    assert.match(await p.locator('#purchaseCreateCount').innerText(),/1 รายการ/);
    await p.locator('#tabBtnHistory').click();
    await p.waitForFunction(()=>purchaseHistoryLoaded&&!documentPager.busy());
    const reads=await p.evaluate(()=>apiCalls.length);
    await p.locator('#historyThead [data-xlf-col=totalAmount]').click();
    await p.locator('.xlf-sort-btn[data-dir=asc]').click();
    assert.equal(await p.locator('#historyTableBody .po-number').first().innerText(),'PO-2');
    await p.locator('#statusPills [data-status=Pending]').click();
    assert.equal(await p.locator('#statusPills [data-status=Pending]').getAttribute('aria-pressed'),'true');
    assert.equal(await p.locator('#historyTableBody .po-number').innerText(),'PO-1');
    assert.equal(await p.locator('#historyTableBody button.receive').count(),1);
    assert.equal(await p.locator('#historyTableBody button.del').count(),0);
    await p.locator('#historyTableBody .po-number').click();
    await p.locator('#detailModal.active').waitFor();
    assert.match(await p.locator('#detailItemsBody').innerText(),/CODE-70.*—/s);
    assert.equal(await p.evaluate(()=>apiCalls.length),reads);
    await p.locator('#detailModal .modal-close').click();
    await p.locator('#statusPills [data-status=all]').click();
    await p.locator('.syy-document-search [name=number]').fill('PO-2');
    await p.locator('.syy-document-search [type=submit]').click();
    await p.waitForFunction(()=>!documentPager.busy());
    assert.equal(await p.locator('#historyTableBody .po-number').innerText(),'PO-2');
    assert.equal(await p.evaluate(()=>apiCalls.length),reads+1);
    assert.equal(await p.evaluate(()=>apiCalls.at(-1).args[0].section),'history');
    await p.locator('#btnRefresh').click();
    await p.waitForFunction(()=>!purchaseLoadingSection&&!documentPager.busy());
    assert.equal(await p.locator('.syy-document-search [name=number]').inputValue(),'PO-2');
    assert.equal(await p.locator('#historyTableBody .po-number').innerText(),'PO-2');
    assert.equal(await p.evaluate(()=>apiCalls.length),reads+2);
    await p.evaluate(()=>{XLF.clearAll('orders');renderHistoryTab();syyLocalSet('view','purchaseOrders',null);});
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Bill UX basket cards recalculate without RPC, preserve a new sale and never submit F4 in edit mode',async()=>{
    const p=await pageFor('StockIssue.html','admin');await p.waitForFunction(()=>apiCalls.some(call=>call.fn==='getProductImageBatch'));await p.evaluate(()=>{
      basket=[];addToBasket('P1');document.getElementById('inpNote').value='new-sale-draft';products[0].currentStock=12;products[0].costPrice=999;
      renderMovementDetail({docNo:'B',billNo:'SI-20261028-0003',complete:true,movements:[{id:'B-1',docNo:'B',billNo:'SI-20261028-0003',timestamp:'2026-10-28T05:00:00Z',type:'OUT',issueStatus:'active',productCode:'P1',productName:'Recorded Part',qty:5,unitPrice:200,costPrice:100,hasUnitPrice:true,hasCostPrice:true}]});openIssueCorrection('replace');
    });
    const calls=await p.evaluate(()=>apiCalls.length);assert.match(await p.locator('#correctionLines').innerText(),/Recorded Part/);assert.match(await p.locator('#correctionSumSell').innerText(),/1,000\.00/);
    await p.getByRole('button',{name:'ลดจำนวนสินค้า',exact:true}).click();await p.getByRole('button',{name:'ลดจำนวนสินค้า',exact:true}).click();assert.equal(await p.locator('.correction-qty').inputValue(),'3');assert.match(await p.locator('#correctionSumSell').innerText(),/600\.00/);assert.match(await p.locator('#correctionSumCost').innerText(),/300\.00/);assert.match(await p.locator('#correctionSumProfit').innerText(),/300\.00/);assert.match(await p.locator('#correctionStockEstimate').innerText(),/12 → 14/);
    assert.equal(await p.locator('#correctionLines input').count(),1);assert.match(await p.locator('#correctionLines').innerText(),/ราคาต่อหน่วยในบิล/);
    await p.locator('.correction-qty').fill('7');assert.match(await p.locator('#correctionStockEstimate').innerText(),/12 → 10/);
    assert.match(await p.locator('#correctionSumSell').innerText(),/1,400\.00/);
    await p.keyboard.press('F4');assert.equal(await p.evaluate(()=>apiCalls.length),calls,JSON.stringify(await p.evaluate(()=>apiCalls.map(x=>x.fn))));assert.equal(await p.evaluate(()=>basket[0].qty),1);assert.equal(await p.locator('#inpNote').inputValue(),'new-sale-draft');
    await p.locator('#correctionReason').fill('แก้จำนวนที่บันทึกผิด');
    for(const width of [390,320]){await p.setViewportSize({width,height:844});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.equal(await p.locator('#issueCorrectionModal .modal-footer').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight+1),true);await p.locator('#issueCorrectionModal .modal-body').evaluate(el=>el.scrollTop=0);assert.equal(await p.locator('.correction-basket-panel').evaluate(el=>el.getBoundingClientRect().top<document.getElementById('correctionTotals').getBoundingClientRect().top),true);}
    await p.getByRole('button',{name:/ลบรายการสินค้า/}).click();
    await p.locator('#correctionPreviewButton').click();assert.match(await p.locator('#correctionPreview').innerText(),/ต้องเหลือสินค้า/);
    await p.locator('#correctionCancelBill').click();assert.equal(await p.locator('#correctionOriginalLines .b-line').count(),1);assert.match(await p.locator('#correctionStockEstimate').innerText(),/12 → 17/);assert.equal(await p.locator('#correctionConfirm').isVisible(),false);assert.equal(await p.evaluate(()=>apiCalls.length),calls);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Bill UX history uses six columns, groups all lines, searches hidden products and pages without extra detail calls',async()=>{
    const p=await pageFor('StockIssue.html','admin');await p.evaluate(()=>{
      fixtureMovements=Array.from({length:65},(_,i)=>[0,1].map(j=>({id:'B'+i+'-'+j,docNo:'B'+i,billNo:'SI-20261028-'+String(i+1).padStart(4,'0'),timestamp:new Date(Date.UTC(2026,9,28,10,0,i)).toISOString(),type:'OUT',productCode:'P'+j,productName:j?'Hidden searchable part':'Part',qty:1,unitPrice:10.25,costPrice:5,hasUnitPrice:true,hasCostPrice:true,issueStatus:i===3?'cancelled':'active',user:'recorded-user',reason:'ขายหน้าร้าน'}))).flat();switchTab('history');
    });await p.waitForFunction(()=>!mvPage.busy&&movements.length>0);assert.equal(await p.locator('#panelHistory thead th').count(),6);assert.equal(await p.locator('#mvBody tr').count(),25);assert.match(await p.locator('#mvBody').innerText(),/20\.50/);assert.equal(await p.evaluate(()=>apiCalls.some(x=>x.fn==='getStockMovementDetail')),false);
    await p.locator('#mvAll').click();await p.waitForFunction(()=>mvPage.complete&&!mvPage.busy);assert.equal(await p.locator('#mvBody tr').count(),50);const reads=await p.evaluate(()=>apiCalls.length);await p.locator('#mvViewNext').click();assert.equal(await p.locator('#mvBody tr').count(),15);assert.equal(await p.evaluate(()=>mvViewPage),2);await p.locator('#mvViewPrev').click();assert.equal(await p.evaluate(()=>mvViewPage),1);assert.equal(await p.evaluate(()=>apiCalls.length),reads);
    await p.locator('#mvThead [data-xlf-col=billLabel]').click();
    await p.locator('.xlf-sort-btn[data-dir=asc]').click();
    assert.equal(await p.locator('#mvBody .movement-link').first().innerText(),'SI-20261028-0001');
    await p.locator('#mvPageSize').selectOption('25');
    assert.equal(await p.locator('#mvBody tr').count(),25);
    await p.locator('#mvPageSize').selectOption('50');
    await p.evaluate(()=>{XLF.clearAll('stockHistory');renderMovements();});
    await p.locator('#mvSearchInput').fill('Hidden searchable');
    assert.equal(await p.locator('#mvBody tr').count(),50);
    assert.equal(await p.evaluate(()=>movementBillRows().length),65);
    assert.equal(await p.evaluate(()=>apiCalls.length),reads);
    await p.locator('#mvViewNext').click();
    await p.evaluate(()=>{apiHold='getStockMovementPage';loadMovements();});
    await p.waitForFunction(()=>apiPending.length===1);
    assert.equal(await p.locator('#mvBody tr').count(),15);
    assert.equal(await p.locator('#mvViewStatus').innerText(),'หน้า 2 / 2');
    await p.evaluate(()=>{apiFailure='getStockMovementPage';apiHold='';apiPending.shift()();});
    await p.waitForFunction(()=>!mvPage.busy);
    assert.match(await p.locator('#mvPageStatus').innerText(),/แสดงข้อมูลที่โหลดสำเร็จ/);
    assert.equal(await p.locator('#mvBody tr').count(),15);
    await p.evaluate(()=>{apiFailure='';loadMovements();});
    await p.waitForFunction(()=>!mvPage.busy&&!mvPage.restoreView);
    assert.equal(await p.evaluate(()=>mvViewPage),2);
    assert.equal(await p.locator('#mvSearchInput').inputValue(),'Hidden searchable');
    assert.equal(await p.locator('#mvBody tr').count(),15);
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Bill UX Dashboard shows Thai date, original actor and decimal money, scrolls locally and retains net correction ledger',async()=>{
    const p=await pageFor('index.html');await p.evaluate(()=>{
      DASH.loaded=true;DASH.loading=false;DASH.year=2026;DASH.month=9;DASH.gran='m';DASH.movements=Array.from({length:65},(_,i)=>{var timestamp=new Date(Date.UTC(2026,9,28,17,1,i)).toISOString();return {id:'B'+i,docNo:'B'+i,billNo:'SI-20261029-'+String(i+1).padStart(4,'0'),timestamp,ts:new Date(timestamp),type:'OUT',reason:'ขายหน้าร้าน',qty:1,unitPrice:10.25+i/100,costPrice:1,user:'original-actor',issueStatus:i===2?'replaced':'active',productCode:'P1'};});dashBuildAggregates();dashOpenDoc('sales');
    });const calls=await p.evaluate(()=>apiCalls.length);assert.equal(await p.locator('#dashDrawerRoot tbody tr').count(),50);assert.match(await p.locator('#dashDrawerRoot').innerText(),/วันที่–เวลา/);assert.match(await p.locator('#dashDrawerRoot').innerText(),/original-actor/);assert.match(await p.locator('#dashDrawerRoot tbody').innerText(),/00:01/);assert.match(await p.locator('#dashDrawerRoot tbody').innerText(),/10\.89/);
    await p.locator('#dashDrawerRoot .dash-drawer-body').evaluate(h=>h.scrollTop=h.scrollHeight);
    await p.waitForFunction(()=>DASH.docWindow.start===15);
    assert.match(await p.locator('#dashDocsGrid tr:last-child').innerText(),/SI-25691029-0001/);
    await p.locator('#dashDocSearch').fill('SI-20261029-0006');assert.equal(await p.locator('#dashDocsGrid tr').count(),1);
    await p.locator('#dashDocSearch').fill('');await p.locator('select[aria-label="เรียงรายการบิล"]').selectOption('amount');assert.equal(await p.locator('#dashDrawerRoot tbody tr').count(),50);assert.equal(await p.evaluate(()=>apiCalls.length),calls);await p.screenshot({path:path.join(output,'dashboard-bill-date-actor.png')});
    await p.evaluate(()=>{dashCloseDoc();DASH.docType='sales';DASH.movements=[{id:'old',docNo:'OLD',billNo:'SI-20261028-0001',timestamp:'2026-10-28T05:00:00Z',ts:new Date('2026-10-28T05:00:00Z'),type:'OUT',reason:'ขายหน้าร้าน',qty:5,unitPrice:200,costPrice:100,productCode:'P1',issueStatus:'cancelled'},{id:'reverse',docNo:'REV',timestamp:'2026-10-29T05:00:00Z',ts:new Date('2026-10-29T05:00:00Z'),type:'OUT',reason:'ขายหน้าร้าน',qty:-5,unitPrice:200,costPrice:100,productCode:'P1',reversal:true,billCountDelta:-1}];dashBuildAggregates();dashRenderDrawers();});assert.equal(await p.evaluate(()=>dashPeriod().cur.salesValue),0);assert.equal(await p.evaluate(()=>dashPeriod().cur.salesBills),0);assert.match(await p.locator('#dashDrawerRoot').innerText(),/รายการย้อนผล/);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Bill UX discards a server preview if a stock notification arrives during validation',async()=>{
    const p=await pageFor('StockIssue.html','admin');await p.evaluate(()=>{renderMovementDetail({docNo:'B',complete:true,movements:[{id:'B-1',docNo:'B',type:'OUT',productCode:'P1',productName:'Part',qty:1,unitPrice:200,costPrice:100,issueStatus:'active'}]});openIssueCorrection('replace');document.querySelector('.correction-qty').value='2';document.getElementById('correctionReason').value='เปลี่ยนรายการสินค้า';const old=respond;respond=(fn,args)=>fn==='getStockIssueCorrectionPreview'?{previewToken:'stale-token',warning:'',oldAmount:200,newAmount:400,changes:[]}:old(fn,args);apiHold='getStockIssueCorrectionPreview';previewIssueCorrection();syyFreshState.revision++;apiPending.shift()();});
    assert.equal(await p.evaluate(()=>correctionPayload),null);assert.equal(await p.locator('#correctionConfirm').isEnabled(),false);assert.match(await p.locator('#correctionPreview').innerText(),/เปลี่ยนระหว่างตรวจผล/);assert.equal(await p.evaluate(()=>apiCalls.some(x=>x.fn==='correctStockIssue')),false);assert.deepEqual(p.errors,[]);await p.close();
  });

  await check('Bill UX Thai business dates and monthly buckets remain consistent in a foreign browser timezone',async()=>{
    const foreign=await browser.newContext({viewport:{width:1365,height:950},timezoneId:'America/Los_Angeles'});await foreign.route('https://**/*',r=>r.abort());const p=await pageFor('index.html','staff',foreign);
    await p.evaluate(()=>{DASH.year=2026;DASH.month=10;DASH.gran='m';const timestamp='2026-10-31T17:01:00Z';DASH.movements=[{id:'boundary',docNo:'B',billNo:'SI-20261101-0001',timestamp,ts:new Date(timestamp),type:'OUT',reason:'ขายหน้าร้าน',qty:1,unitPrice:10.25,costPrice:1,user:'original',productCode:'P1'}];dashBuildAggregates();dashOpenDoc('sales');});
    assert.equal(await p.evaluate(()=>dashPeriod().cur.salesValue),10.25);assert.match(await p.locator('#dashDrawerRoot tbody').innerText(),/01\/11\/2569/);assert.match(await p.locator('#dashDrawerRoot tbody').innerText(),/00:01/);const detail=await p.evaluate(()=>syyMovementDetailHtml({docNo:'B',complete:true,movements:[{qty:1,unitPrice:10.25,hasUnitPrice:true,timestamp:'2026-10-31T17:01:00Z'}]}));assert.match(detail,/01\/11\/2569/);assert.match(detail,/00:01/);const missing=await p.evaluate(()=>syyMovementDetailHtml({docNo:'B',complete:true,movements:[{qty:0,hasQty:false,unitPrice:0,hasUnitPrice:true,timestamp:null}]}));assert.match(missing,/ไม่ทราบจำนวนครบ/);assert.match(missing,/ไม่ระบุวันเวลา/);assert.doesNotMatch(missing,/฿ 0\.00/);assert.deepEqual(p.errors,[]);await foreign.close();
  });
  await check('Product gallery preloads visible assets and shares metadata with view and edit',async()=>{
    const p=await pageFor('Master_Products.html');
    const assets=new Set();
    await p.route('https://images.invalid/**',route=>{
      assets.add(new URL(route.request().url()).pathname);
      return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40"/></svg>'});
    });
    await p.evaluate(()=>{
      productImageCache.clear();productsCache=[];productCatalogLoaded=false;apiCalls=[];apiHold='getProductImageCatalog';
      const old=respond, rows=Array.from({length:125},(_,i)=>({...fixtureProduct,id:'P'+i,productCode:'P'+i,productName:'Part '+i,barcode:'',hasImage:null,imageDataLoaded:false,imageUrl:'',imageUrls:[]}));
      const images=Object.fromEntries(rows.filter((row,i)=>i%20===0||i===124).map(row=>{
        const url='https://images.invalid/'+row.id+'.jpg';
        return [row.id,{imageUrl:url,imageUrls:[url],primaryImageIndex:0,imageUpdateTime:'image-v1',productName:'Do not overwrite'}];
      }));
      respond=(fn,args)=>fn==='getAllProducts'?rows:fn==='getProductImageCatalog'?{images}:old(fn,args);
      syyReadFresh=true;loadTable(true);syyReadFresh=false;
    });
    await p.waitForFunction(()=>!productLoading&&apiPending.length===1);
    assert.equal(await p.locator('#productBody tr').count(),50);
    await p.evaluate(()=>openViewModal('P0'));await p.locator('#viewProductModal.active').waitFor();assert.equal(await p.locator('#viewProductName').innerText(),'Part 0');assert(await p.locator('#viewImgBox .sk').count()>0);
    await p.evaluate(()=>{closeModal('viewProductModal');openEditModal('P0');});await p.locator('#productModal.active').waitFor();assert.equal(await p.locator('#inp_productName').inputValue(),'Part 0');assert(await p.locator('#productImageSlots .sk').count()>0);await p.locator('#inp_productName').fill('User draft');
    await p.evaluate(()=>{apiHold='';apiPending.shift()();});await p.waitForFunction(()=>productImagesReady);assert.equal(await p.locator('#inp_productName').inputValue(),'User draft');assert.equal(await p.evaluate(()=>productImageUrls[0]),'https://images.invalid/P0.jpg');assert.equal(await p.evaluate(()=>syyDraftDirty('product')),true);await p.locator('#inp_productName').fill('Part 0');assert.equal(await p.evaluate(()=>syyDraftDirty('product')),false);
    await p.waitForFunction(()=>productImageQueue.length===0&&activeImagePreloads===0);
    assert.equal(assets.size,3);
    assert(!assets.has('/P124.jpg'));
    await p.evaluate(()=>{closeProductModal(true);openViewModal('P124');});
    assert.equal(await p.locator('#viewImgBox .sk').count(),0);
    assert.equal(await p.locator('#viewProductName').innerText(),'Part 124');
    assert.equal(await p.evaluate(()=>productsCache.every(row=>row.imageDataLoaded)),true);
    assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getProductImageCatalog').length),1);
    assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getProductImageBatch').length),0);
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Loading UX image failures keep text usable, require explicit retry and never reopen a closed product',async()=>{
    const p=await pageFor('Master_Products.html');await p.evaluate(()=>{productsCache[0].imageDataLoaded=false;productImageCache.clear();apiHold='getProductImageBatch';openViewModal('P1');});await p.waitForFunction(()=>apiPending.length===1);await p.evaluate(()=>{closeModal('viewProductModal');apiFailure='getProductImageBatch';apiHold='';apiPending.shift()();});assert.equal(await p.locator('#viewProductModal.active').count(),0);assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getProductImageBatch').length),1);
    await p.evaluate(()=>openViewModal('P1'));await p.getByRole('button',{name:'ลองโหลดรูปอีกครั้ง',exact:true}).waitFor();assert.equal(await p.locator('#viewProductName').innerText(),'Test Part');assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getProductImageBatch').length),2);
    await p.evaluate(()=>{apiFailure='';apiHold='getProductImageBatch';loadViewProductImages('P1',productModalIntent);});await p.waitForFunction(()=>apiPending.length===1);await p.evaluate(()=>{syyInvalidateReadScopes(['Product_Images'],false);apiHold='';apiPending.shift()();});assert.equal(await p.evaluate(()=>productsCache[0].imageDataLoaded),false);await p.getByRole('button',{name:'ลองโหลดรูปอีกครั้ง',exact:true}).waitFor();await p.getByRole('button',{name:'ลองโหลดรูปอีกครั้ง',exact:true}).click();await p.waitForFunction(()=>productsCache[0].imageDataLoaded===true);assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getProductImageBatch').length),4);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Product gallery slow index falls back per item and missing photo filter distinguishes failure from empty',async()=>{
    const p=await pageFor('Master_Products.html');
    await p.evaluate(()=>{
      productsCache[0].imageDataLoaded=false;
      productsCache[0].hasImage=null;
      apiCalls=[];apiHold='getProductImageCatalog';
      prefetchProductImages(productsCache);
    });
    await p.getByRole('checkbox',{name:'ไม่มีรูป',exact:true}).check();
    await p.getByText('กำลังตรวจสอบรูปสินค้า',{exact:true}).waitFor();
    await p.evaluate(()=>openViewModal('P1'));
    await p.waitForFunction(()=>apiCalls.some(call=>call.fn==='getProductImageBatch'));
    await p.waitForFunction(()=>!document.querySelector('#viewImgBox .syy-skeleton-block'));
    await p.evaluate(()=>{closeModal('viewProductModal');productsCache[0].hasImage=null;productImageCache.clear();filterAndRenderTable();apiFailure='getProductImageCatalog';apiHold='';apiPending.shift()();});
    await p.getByRole('button',{name:'ลองโหลดสถานะรูปอีกครั้ง',exact:true}).waitFor();
    assert.equal(await p.getByText('ไม่พบสินค้าที่ตรงกับตัวกรอง',{exact:true}).count(),0);
    await p.evaluate(()=>{apiFailure='';});
    await p.getByRole('button',{name:'ลองโหลดสถานะรูปอีกครั้ง',exact:true}).click();
    await p.locator('#productBody tr[data-row-key="P1"]').waitFor();
    assert.equal(await p.evaluate(()=>apiCalls.filter(call=>call.fn==='getProductImageBatch').length),1);
    assert.deepEqual(p.errors,[]);
    await p.close();
  });
  await check('Product gallery retries a failed asset on the next catalog load',async()=>{
    const p=await pageFor('Master_Products.html');
    const url='https://images.invalid/retry-product.jpg';
    let requests=0;
    await p.route(url,route=>{
      requests++;
      return requests===1?route.abort():route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'});
    });
    await p.evaluate(url=>{
      const old=respond;
      respond=(fn,args)=>fn==='getProductImageCatalog'?{images:{P1:{imageUrl:url,imageUrls:[url],primaryImageIndex:0,imageUpdateTime:''}}}:old(fn,args);
      prefetchProductImages(productsCache);
    },url);
    await p.waitForFunction(()=>!productGalleryRead&&activeImagePreloads===0);
    assert.equal(requests,1);
    await p.evaluate(()=>prefetchProductImages(productsCache));
    await p.waitForFunction(()=>!productGalleryRead&&activeImagePreloads===0);
    assert.equal(requests,2);
    assert.deepEqual(p.errors,[]);
    await p.close();
  });
  await check('Loading UX every business page shows a skeleton during refresh and clears it on success or failure',async()=>{
    const routes=[['Master_Brands.html','getBrands','loadTable()'],['Master_Categories.html','getCategories','loadTable()'],['Master_Vendors.html','getVendorsFull','loadTable()'],['Master_Customers.html','getCustomersFull','loadTable()'],['Master_Zones.html','getZonesFull','loadTable()'],['Master_Cars.html','getCarsFull','loadTable()'],['Master_Products.html','getAllProducts','loadTable(true)'],['StockIssue.html','getAllProducts','loadProducts()'],['Quotation.html','getQuotationPageData','loadPageData(null,null,null,true)'],['Master_Tax_Invoice.html','getTaxInvoicePageData','loadAll()'],['Purchase_Orders.html','getPurchaseOrderPageData','loadAll()'],['index.html','getDashboardBootstrap','dashLoad(true)']];
    for(const [file,api,start] of routes){const p=await pageFor(file);for(const fail of [false,true]){await p.evaluate(({api,start})=>{apiHold=api;syyReadFresh=true;(0,eval)(start);syyReadFresh=false;},{api,start});await p.waitForFunction(()=>apiPending.length>0,{},{timeout:8000}).catch(async error=>{throw Error(file+' '+api+' '+fail+' '+JSON.stringify(await p.evaluate(()=>apiCalls.map(x=>x.fn)))+' '+error.message);});assert(await p.locator('.syy-loading-overlay .sk').count()>0,file);await p.evaluate(({api,fail})=>{apiFailure=fail?api:'';apiHold='';apiPending.splice(0).forEach(fn=>fn());},{api,fail});await p.waitForFunction(()=>document.querySelectorAll('.syy-loading-overlay').length===0);await p.waitForFunction(()=>!syyFreshState||!syyFreshState.busy);}assert.equal(await p.evaluate(()=>apiCalls.some(x=>/^(save|delete|commit|issue)/.test(x.fn))),false,file);assert.deepEqual(p.errors,[],file);await p.close();}
    const profile=await pageFor('Profile.html');await profile.evaluate(()=>{apiHold='authGetMyProfile';loadProfile();});assert(await profile.locator('.syy-loading-overlay .sk').count()>0);await profile.evaluate(()=>{apiHold='';apiPending.shift()();});assert.equal(await profile.locator('.syy-loading-overlay').count(),0);await profile.evaluate(()=>{apiHold='getActivityLog';loadActivityLog();});assert(await profile.locator('#logTableBody .sk').count()>0);await profile.evaluate(()=>{apiHold='';apiPending.shift()();});assert.equal(await profile.locator('#logTableBody .sk').count(),0);assert.deepEqual(profile.errors,[]);await profile.close();
    const users=await pageFor('Manage_Users.html','admin');await users.waitForFunction(()=>usersLoaded&&!usersLoading);
    await users.evaluate(()=>{const prior=respond;respond=(fn,args)=>fn==='getAllUsers'?[{id:'U1',username:'retained-user',role:'admin',status:'Active'}]:prior(fn,args);loadTable();});
    await users.getByText('retained-user',{exact:true}).waitFor();
    await users.evaluate(()=>{apiHold='getAllUsers';loadTable();});
    await users.locator('#userBody[aria-busy=true]').waitFor();
    assert(await users.getByText('retained-user',{exact:true}).isVisible());
    await users.evaluate(()=>{apiHold='';apiPending.shift()();});
    await users.waitForFunction(()=>!usersLoading);
    assert.deepEqual(users.errors,[]);await users.close();
  });
  await check('Loading UX skeleton matches actual desktop columns and mobile document cards',async()=>{
    const product=await pageFor('Master_Products.html');
    const widths=await product.evaluate(()=>{
      const body=document.getElementById('productBody'),stop=syyStartLoading(body);
      const real=Array.from(document.querySelector('#productTable thead tr').cells,c=>c.getBoundingClientRect().width);
      const loading=Array.from(document.querySelector('.syy-loading-table tbody tr').cells,c=>c.getBoundingClientRect().width);
      stop();return {real,loading};
    });
    assert.equal(widths.real.length,widths.loading.length);
    widths.real.forEach((width,i)=>assert(Math.abs(width-widths.loading[i])<3, JSON.stringify(widths)));
    await product.close();
    const invoice=await pageFor('Master_Tax_Invoice.html');
    await invoice.setViewportSize({width:390,height:900});
    const card=await invoice.evaluate(()=>{
      const body=document.getElementById('taxBody'),stop=syyStartLoading(body),loading=document.querySelector('.syy-loading-table'),cells=loading.tBodies[0].rows[0].cells;
      const result={view:getComputedStyle(cells[0]).display,columns:cells.length,head:body.closest('table').tHead.rows[0].cells.length,one:document.querySelectorAll('.syy-loading-overlay').length};
      stop();return result;
    });
    assert.equal(card.one,1);assert.equal(card.view,'grid');assert.equal(card.columns,card.head);
    assert.deepEqual(invoice.errors,[]);await invoice.close();
  });
  await check('Loading UX overlapping reads retain one skeleton, preserve existing DOM and do not issue a request',async()=>{
    const p=await pageFor('Master_Products.html');const result=await p.evaluate(async()=>{const before=apiCalls.length,body=document.getElementById('productBody'),row=body.firstElementChild,stopA=syyStartLoading(body),stopB=syyStartLoading(body);stopA();const retained=document.querySelectorAll('.syy-loading-overlay').length===1&&row.inert===false&&body.inert;stopB();const restored=body.firstElementChild===row&&!body.inert;const box=document.createElement('div');document.body.appendChild(box);const finish=syyStartLoading(box);box.innerHTML='<button>cached</button>';await new Promise(resolve=>setTimeout(resolve,0));const survived=!!box.querySelector('.syy-loading-overlay');finish();const enabled=!box.querySelector('button').inert;box.remove();return {retained,restored,survived,enabled,reads:apiCalls.length-before};});assert.deepEqual(result,{retained:true,restored:true,survived:true,enabled:true,reads:0});assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Deploy audit image retry consumes a completed background cache without another RPC and preserves text edits',async()=>{
    for(const mode of ['view','edit']){const p=await pageFor('Master_Products.html');await p.evaluate(()=>{const old=respond;respond=(fn,args)=>fn==='getProductImageBatch'?{P1:{imageUrl:'https://images.invalid/ready.jpg',imageUrls:['https://images.invalid/ready.jpg'],primaryImageIndex:0,imageUpdateTime:'ready-v1'}}:old(fn,args);productsCache[0].imageDataLoaded=false;productImageCache.clear();apiFailure='getProductImageBatch';});
      await p.evaluate(mode=>mode==='view'?openViewModal('P1'):openEditModal('P1'),mode);await p.getByRole('button',{name:'ลองโหลดรูปอีกครั้ง',exact:true}).waitFor();if(mode==='edit')await p.locator('#inp_productName').fill('Keep this draft');
      await p.evaluate(()=>{apiFailure='';requestProductImages(productsCache);});await p.waitForFunction(()=>productsCache[0].imageDataLoaded===true);const count=await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getProductImageBatch').length);
      await p.getByRole('button',{name:'ลองโหลดรูปอีกครั้ง',exact:true}).click();assert.equal(await p.getByRole('button',{name:'ลองโหลดรูปอีกครั้ง',exact:true}).count(),0,mode);assert.equal(await p.evaluate(()=>apiCalls.filter(x=>x.fn==='getProductImageBatch').length),count);
      if(mode==='view')assert.equal(await p.evaluate(()=>viewProductImageUrls[0]),'https://images.invalid/ready.jpg');else{assert.equal(await p.evaluate(()=>productImagesReady),true);assert.equal(await p.locator('#inp_productName').inputValue(),'Keep this draft');assert.equal(await p.evaluate(()=>syyDraftDirty('product')),true);}assert.deepEqual(p.errors,[]);await p.close();
    }
  });
  await check('Deploy audit image metadata cannot replace product business fields with unexpected response properties',async()=>{
    const p=await pageFor('Master_Products.html');await p.evaluate(()=>{const old=respond;respond=(fn,args)=>fn==='getProductImageBatch'?{P1:{imageUrl:'',imageUrls:[],primaryImageIndex:0,imageUpdateTime:'image-v2',productName:'Wrong name',currentStock:9999}}:old(fn,args);productsCache[0].imageDataLoaded=false;productImageCache.clear();requestProductImages(productsCache);});await p.waitForFunction(()=>productsCache[0].imageDataLoaded===true);assert.equal(await p.evaluate(()=>productsCache[0].productName),'Test Part');assert.equal(await p.evaluate(()=>productsCache[0].currentStock),10);assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Backdated POS validates dates, retries the identical payload after reload and resets to normal',async()=>{
    const p=await pageFor('StockIssue.html');
    await p.waitForFunction(()=>products.some(product=>product.productCode==='P1'));
    await p.evaluate(()=>addToBasket('P1'));
    await p.locator('#issuePast').check();
    const yesterday=await p.evaluate(()=>addCalendarDays(businessDate(),-1));
    for(const width of [390,768,1365]){
      await p.setViewportSize({width,height:840});
      assert.ok(await p.locator('#pastFields').evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().right<=innerWidth+1));
    }
    const thaiYesterday=await p.evaluate(day=>thDate(day),yesterday);
    assert.equal(await p.locator('#issueDay').getAttribute('data-max-date'),yesterday);
    assert.equal(await p.getByRole('button',{name:/เมื่อวาน|2 วันก่อน|7 วันก่อน/}).count(),0);
    assert.equal(await p.locator('#inpRefNo').count(),0);
    const dayField=p.locator('#issueDay');
    assert.equal(await dayField.isEditable(),false);
    await dayField.click();
    await p.getByRole('dialog',{name:'เลือกวันที่ พ.ศ.'}).waitFor();
    await p.keyboard.press('Escape');
    await dayField.focus();
    await p.keyboard.type('01012569');
    assert.equal(await dayField.inputValue(),'');
    await p.evaluate(()=>syySetDateInput(document.getElementById('issueDay'),businessDate()));
    await p.keyboard.press('F4');
    await p.locator('#pastFields').getByRole('button',{name:'เปิดปฏิทิน พ.ศ.'}).click();
    const calendar=p.getByRole('dialog',{name:'เลือกวันที่ พ.ศ.'});
    await calendar.getByRole('button',{name:thaiYesterday,exact:true}).click();
    assert.equal(await p.locator('#issueDay').inputValue(),thaiYesterday);
    await p.keyboard.press('F4');
    assert.equal(await p.evaluate(()=>apiCalls.some(c=>c.fn==='issueStock')),false);
    await p.locator('#pastReason').fill('<b>offline</b>');
    await p.evaluate(()=>{apiFailure='issueStock';});
    await p.locator('#btnConfirm').click();
    try{await p.waitForFunction(()=>issueUncertain()&&!issueBusy,null,{timeout:5000});}
    catch(error){
      const state=await p.evaluate(()=>({busy:issueBusy,uncertain:issueUncertain(),basket:basket.length,
        calls:apiCalls.map(call=>call.fn),alerts:alerts.map(dialog=>dialog.title),
        date:document.getElementById('issueDay').value,notice:document.getElementById('pastNotice').textContent,
        toast:document.getElementById('toastWrap').textContent}));
      throw Error('Backdated submission did not settle: '+JSON.stringify({state,errors:p.errors}),{cause:error});
    }
    const sent=await p.evaluate(()=>apiCalls.find(c=>c.fn==='issueStock').args[0]);
    assert.equal(sent.businessDate,yesterday);
    assert.equal(sent.backdateReason,'<b>offline</b>');assert.equal(sent.refNo,undefined);
    assert.ok(await p.evaluate(()=>alerts.some(a=>a.html?.includes('&lt;b&gt;offline'))));
    await p.reload();
    await p.waitForFunction(()=>issueUncertain()&&basket.length);
    assert.equal(await p.locator('#issueDay').inputValue(),thaiYesterday);
    assert.ok(await p.locator('#issuePast').isDisabled());
    await p.locator('#btnConfirm').click();
    await p.waitForFunction(()=>!issueBusy&&!basket.length&&products.length);
    assert.deepEqual(await p.evaluate(()=>apiCalls.find(c=>c.fn==='issueStock').args[0]),sent);
    assert.ok(await p.locator('#issueNormal').isChecked());
    assert.ok(await p.locator('#pastFields').isHidden());
    await p.evaluate(()=>{addToBasket('P1');confirmIssue();});
    await p.waitForFunction(()=>apiCalls.filter(c=>c.fn==='issueStock').length===2);
    assert.equal(await p.evaluate(()=>apiCalls.filter(c=>c.fn==='issueStock')[1].args[0].businessDate),undefined);
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Backdated history filters, shows both dates and escapes the reason',async()=>{
    const p=await pageFor('StockIssue.html','admin');
    await p.evaluate(()=>{
      const line={id:'one',docNo:'A',billNo:'SI-20261231-0001',type:'OUT',productCode:'P1',qty:1,unitPrice:200,reason:'ขายหน้าร้าน',timestamp:'2027-01-01T19:00:00Z',refNo:'legacy-reference-should-be-hidden'};
      fixtureMovements=[{...line,businessDate:'2026-12-31',backdateReason:'<img src=x>'},{...line,id:'two',docNo:'B',billNo:'SI-20270102-0001'}];
      switchTab('history');
    });
    await p.locator('#mvBody .movement-link').first().waitFor();
    await p.locator('[name=posting][value=normal]').check();
    assert.equal(await p.locator('#mvBody .movement-link').allTextContents().then(a=>a.join()),'SI-20270102-0001');
    await p.locator('[name=posting][value=past]').check();
    assert.equal(await p.locator('#mvBody .movement-link').count(),1);
    assert.match(await p.locator('#mvBody').innerText(),/31\/12\/2569/);
    await p.locator('#mvBody .movement-link').click();
    await p.locator('#movementDetailBody').getByText('เวลาบันทึกจริง').waitFor();
    const details=await p.locator('#movementDetailBody').innerText();
    assert.match(details,/ย้อนหลัง 2 วัน/);
    assert.match(details,/02\/01\/2570 02:00/);
    assert.doesNotMatch(details,/legacy-reference-should-be-hidden|เลขอ้างอิง/);
    assert.equal(await p.locator('#movementDetailBody img').count(),0);
    assert.deepEqual(p.errors,[]);await p.close();
  });
  await check('Backdated Dashboard uses Bangkok sale day for packed rows and reversals across years',async()=>{
    const p=await pageFor('index.html');
    const totals=await p.evaluate(()=>{
      const row={id:'one',docNo:'A',type:'OUT',reason:'ขายหน้าร้าน',productCode:'P1',qty:3,unitPrice:100,costPrice:70,timestamp:'2027-01-01T03:00:00Z',businessDate:'2026-12-31'};
      const packed={movementFormat:1,fields:Object.keys(row),rows:[Object.values(row)]};
      const sale=syyDecodeRead({movements:packed}).movements[0];
      sale.ts=new Date(sale.timestamp);
      DASH.movements=[sale];dashBuildAggregates();
      const values=[dashFinalize(DASH.byDay['2026-11-31']).salesValue,dashFinalize(DASH.byYear['2027']).salesValue];
      DASH.movements.push({...sale,docNo:'R',reversal:true,qty:-3,billCountDelta:-1});
      dashBuildAggregates();
      return values.concat([dashFinalize(DASH.byYear['2026']).salesValue,dashFinalize(DASH.byYear['2026']).salesBills]);
    });
    assert.deepEqual(totals,[300,0,0,0]);assert.deepEqual(p.errors,[]);await p.close();
  });
  await require('./support/quality-ui.cjs')({pageFor,check,context,output});
  await require('./support/grid-ui.cjs')({pageFor,check,output});
  await hybridContext.close();
  console.log('PASS: '+cases+' browser regression groups');
  fs.writeFileSync(path.join(output,'browser-result.json'),JSON.stringify({passed:cases,failed:0,environment:'Local Chromium with mocked Apps Script gateway; no production access'},null,2));
}
if(manualUat) {
  server.listen(0,'127.0.0.1',()=>console.log('Local UAT: http://127.0.0.1:'+server.address().port+'/'));
} else {
  main().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{if(browser)await browser.close();server.close();});
}
