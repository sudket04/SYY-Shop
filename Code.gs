// Browser RPC surface: doGet, apiGateway and the five pre-login auth endpoints.
// Helpers, business workers and maintenance handlers end in '_' so HtmlService
// cannot invoke them directly. Keep API operation names in API_REGISTRY unchanged.
// ==========================================
// 0. ฟังก์ชัน URL ของ Web App
// ==========================================
function getWebAppUrl_() {
  try {
    return ScriptApp.getService().getUrl();
  } catch (e) {
    return "";
  }
}

// ==========================================
// 1. ระบบจัดการหน้าเว็บ (Routing)
// ==========================================
function doGet(e) {
  var page = (e && e.parameter && e.parameter.page) ? e.parameter.page : 'home';
  var token = (e && e.parameter && e.parameter.token) ? e.parameter.token : '';
  var mode   = (e && e.parameter && e.parameter.mode)   ? e.parameter.mode   : '';
  var rtoken = (e && e.parameter && e.parameter.rtoken) ? e.parameter.rtoken : '';
  var frameChannel = (e && e.parameter && e.parameter.channel) || '';
  frameChannel = /^[A-Za-z0-9-]{16,80}$/.test(String(frameChannel)) ? String(frameChannel) : '';
  var frameParentOrigin = (e && e.parameter && e.parameter.parentOrigin) || '';
  frameParentOrigin = frameChannel && /^https:\/\/(?:script\.google\.com|script\.googleusercontent\.com|[a-z0-9-]+-script\.googleusercontent\.com)$/.test(String(frameParentOrigin)) ? String(frameParentOrigin) : '';

  // ★ NEW: ดึง User-Agent จาก request headers เพื่อผูก session กับเบราว์เซอร์ที่ login ไว้
  //   e.parameter ไม่มี user-agent ตรงๆ — Apps Script HtmlService ไม่ส่ง header มาให้ doGet โดยตรง
  //   จึงต้องอ่านจาก property ที่ Apps Script รองรับเท่าที่มี (ดูหมายเหตุด้านล่าง)
  var userAgent = (e && e.parameter && e.parameter.ua) ? e.parameter.ua : '';

  var files = {
    'login'      : 'login',
    'home'       : 'index',
    'brands'     : 'Master_Brands',
    'categories' : 'Master_Categories',
    'vendors'    : 'Master_Vendors',
    'zones'      : 'Master_Zones',
    'products'   : 'Master_Products',
    'cars'       : 'Master_Cars',
    'orders'     : 'Purchase_Orders',
    'taxinvoice' : 'Master_Tax_Invoice',
    'quotation'  : 'Quotation',
    'customers'  : 'Master_Customers',
    'profile'    : 'Profile',
    'manageusers': 'Manage_Users',
    'stockissue' : 'StockIssue'
  };

  var ticket = e && e.parameter && e.parameter.ticket;
  var session = null, connectionUnavailable = false;
  if(ticket && page !== 'login'){
    try { token = redeemPageTicket_(ticket, page); }
    catch (unavailable) { token = ''; } // Do not fall back to a supplied bearer token.
    connectionUnavailable = !token && !!frameChannel;
  }
  try { session = page === 'login' ? null : getSession_(token, userAgent, true); }
  catch (error) { if(error.code !== 'AUTH_UNAVAILABLE')throw error; connectionUnavailable = true; }
  var embeddedSessionExpired = page !== 'login' && !session && !connectionUnavailable && !!frameChannel;

  // ★ FIX: เดิมเช็ค session เฉพาะ page==='home' เท่านั้น — เปิด URL ตรงๆ เช่น ?page=manageusers
  //   โดยไม่มี token เลยก็ยังได้ template หน้านั้นเต็มๆ กลับมา (ช่องโหว่จริง ดูรายละเอียดที่ callApi()
  //   ใน Shared.html ประกอบ) ทุกหน้าที่ไม่ใช่ login ต้องมี session ที่ถูกต้องเท่านั้น ไม่งั้นบังคับไปหน้า login เสมอ
  if (page !== 'login' && !session) {
    page = 'login';
  }

  if (page === 'login') {
    var loginTemplate = HtmlService.createTemplateFromFile(files['login']);
    loginTemplate.webAppUrl = getWebAppUrl_();
    loginTemplate.frameChannel = frameChannel;
    loginTemplate.frameParentOrigin = frameParentOrigin;
    loginTemplate.connectionUnavailable = connectionUnavailable;
    loginTemplate.ticketUnavailable = !!(connectionUnavailable && ticket && !token && frameChannel);
    loginTemplate.connectionRetryUrl = loginTemplate.webAppUrl + '?page=login';
    loginTemplate.embeddedSessionExpired = embeddedSessionExpired;
    loginTemplate.resetMode = mode;
    loginTemplate.resetToken = rtoken;
    return loginTemplate
      .evaluate()
      .setTitle('เข้าสู่ระบบ — SYY Shop Control')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  }

  return renderAuthenticatedPage_(files[page] || 'index', page, session, token, frameChannel, frameParentOrigin, mode, rtoken);
}

function renderAuthenticatedPage_(file, page, session, token, frameChannel, frameParentOrigin, mode, rtoken) {
  var template = HtmlService.createTemplateFromFile(file);
  template.webAppUrl = getWebAppUrl_();
  template.authToken = token;
  if(file==='index'){
    try{template.menuTickets=issuePageTickets_(token);}
    catch(ignored){template.menuTickets={};} // retry on the first menu request
  }
  template.frameChannel = frameChannel;
  template.frameParentOrigin = frameParentOrigin;
  template.userRole  = session.role;
  template.userName  = session.fullName || session.username;
  template.username  = session.username;
  template.resetMode  = mode;
  template.resetToken = rtoken;
  if (page === 'taxinvoice') template.invoiceMathSource = calcTaxInvoiceTotals_.toString();
  if (page === 'stockissue' || page === 'orders') template.stockQuantitySource = addStockQuantity_.toString();
  if (page === 'stockissue') template.stockCorrectionAmountSource = stockCorrectionLineAmount_.toString();

  return template
    .evaluate()
    .setTitle('SYY Shop Control')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

// A route URL is usable once, briefly. Every request still checks account status.
function issuePageTickets_(token) {
  var entries={}, tickets={}, expires=Date.now()+300000;
  var pages=['stockissue','products','orders','taxinvoice','quotation','brands','categories','vendors','customers','zones','cars','manageusers','profile'];
  pages.forEach(function(page){
    var ticket=Utilities.getUuid();
    tickets[page]=ticket;
    entries['nav_'+ticket]=JSON.stringify({page:page,token:token,expires:expires});
  });
  CacheService.getScriptCache().putAll(entries,300);
  return tickets;
}

function getPageTickets_(){
  return issuePageTickets_(validatedGatewaySession_.token);
}

function redeemPageTicket_(ticket,page){
  if(typeof ticket!=='string'||!/^[a-zA-Z0-9-]{8,80}$/.test(ticket))return '';
  return withCacheGuard_(function(){
    var cache=CacheService.getScriptCache(), key='nav_'+ticket;
    var entry=JSON.parse(cache.get(key)||'null');
    if(!entry||entry.page!==page||entry.expires<=Date.now())return '';
    cache.remove(key);
    return entry.token;
  },function(){return '';});
}

function loginResponse_(session,includeHome,message){
  var result={success:true,token:session.token,profile:session.profile,message:message};
  // Render only after all password, OTP and account checks have succeeded.
  if(includeHome===true){
    try{
      result.homeHtml=renderAuthenticatedPage_('index','home',session.profile,session.token,'','','','').getContent();
    }catch(error){
      console.warn('Home template unavailable at login');
    }
  }
  return result;
}

function getThaiAddressData_(){
  var source=include_('ThaiAddressData');
  var match=source.match(/var THAI_ADDRESS_DATA\s*=\s*(\[[\s\S]*\])\s*;/);
  if(!match)throw Error('ไม่พบข้อมูลที่อยู่');
  return JSON.parse(match[1]);
}

function getHomeScreen_() {
  var auth = validatedGatewaySession_;
  return renderAuthenticatedPage_('index', 'home', auth.session, auth.token, '', '', '', '').getContent();
}

// ==========================================
// ตั้งค่า Project ID
// ==========================================
var PROJECT_ID = "syy-shop";

// ==========================================
// 2. Helper: Authorization Header
// ==========================================
function getAuthHeader_() {
  return {
    "Authorization": "Bearer " + ScriptApp.getOAuthToken(),
    "Content-Type" : "application/json"
  };
}

// ==========================================
// 2a. ★ รูปสินค้า — Google Drive (แทน Firebase Storage เดิม ซึ่งต้องอัปเกรดเป็น Blaze plan
//   ผูกบัตรเครดิตก่อนถึงจะเปิดใช้ได้ แม้จะอยู่ในโควตาฟรีก็ตาม — Drive ไม่ต้องผูกบัตรเลย และสิทธิ์
//   "https://www.googleapis.com/auth/drive" มีประกาศอยู่ใน appsscript.json แล้ว ไม่ต้องขอสิทธิ์เพิ่ม)
//   เก็บไฟล์จริงไว้ในโฟลเดอร์ Drive เดียว (สร้างอัตโนมัติครั้งแรก จำ folder id ไว้ใน Script Properties)
//   ตั้งชื่อไฟล์ตาม productCode เสมอ — อัปโหลดใหม่ = ลบไฟล์เก่าทิ้งก่อนแล้วสร้างไฟล์ใหม่ (ไม่ใช่แก้ไฟล์เดิม
//   เพราะ Drive file id เปลี่ยนทุกครั้งที่สร้างไฟล์ใหม่ — ได้ cache-busting ให้ฟรีในตัว ไม่ต้องแปะ ?t=)
//   ต่างจาก Storage เดิมตรงที่ Drive ไม่มี "path คงที่" ให้คำนวณ URL จาก productCode ตรงๆ ได้ (ต้องรู้
//   file id) จึงเก็บ URL ไว้ใน collection แยกต่างหาก "Product_Images" (1 doc/สินค้า คีย์ = productCode)
//   Master_Products เก็บเฉพาะสถานะ Has_Image เพื่อให้ตารางอ่านได้โดยไม่ต้องโหลด gallery
// ==========================================
var PRODUCT_IMAGE_FOLDER_PROP_KEY = "PRODUCT_IMAGE_DRIVE_FOLDER_ID";
var PRODUCT_IMAGE_FOLDER_NAME     = "SYY Shop - Product Images";
var PRODUCT_IMAGES_COLLECTION     = "Product_Images";

function getProductImageFolder_() {
  var props    = PropertiesService.getScriptProperties();
  var folderId = props.getProperty(PRODUCT_IMAGE_FOLDER_PROP_KEY);
  if (folderId) {
    try { return DriveApp.getFolderById(folderId); } catch (e) { /* โฟลเดอร์เดิมหายไปแล้ว สร้างใหม่ด้านล่าง */ }
  }
  var existing = DriveApp.getFoldersByName(PRODUCT_IMAGE_FOLDER_NAME);
  var folder   = existing.hasNext() ? existing.next() : DriveApp.createFolder(PRODUCT_IMAGE_FOLDER_NAME);
  props.setProperty(PRODUCT_IMAGE_FOLDER_PROP_KEY, folder.getId());
  return folder;
}

function normalizeProductImageData_(imageUrl, driveFileId, imageUrls, driveFileIds, primaryIndex) {
  var urls = Array.isArray(imageUrls) ? imageUrls.slice(0, 3) : [];
  var ids  = Array.isArray(driveFileIds) ? driveFileIds.slice(0, 3) : [];

  // Backward compatibility: เอกสารเดิมมีเพียง Image_Url / Drive_File_Id
  if (!urls.length && imageUrl) urls = [String(imageUrl)];
  if (!ids.length && driveFileId) ids = [String(driveFileId)];

  // ทำให้ URL/File ID เดินคู่กัน และไม่ปล่อย sparse array ลง Firestore
  var len = Math.min(3, Math.max(urls.length, ids.length));
  var pairs = [];
  for (var i = 0; i < len; i++) {
    var u = urls[i] ? String(urls[i]) : '';
    var id = ids[i] ? String(ids[i]) : '';
    // URL เป็นตัวกำหนดว่าช่องนี้มีรูปจริง ถ้าไม่มี URL ไม่เก็บ orphan metadata
    if (u) pairs.push({ url: u, id: id });
  }

  urls = pairs.map(function(p) { return p.url; });
  ids  = pairs.map(function(p) { return p.id; });
  primaryIndex = parseInt(primaryIndex, 10) || 0;
  primaryIndex = Math.max(0, Math.min(primaryIndex, Math.max(0, urls.length - 1)));

  return {
    urls: urls,
    ids: ids,
    primaryIndex: primaryIndex,
    primaryUrl: urls[primaryIndex] || urls[0] || '',
    primaryId: ids[primaryIndex] || ids[0] || ''
  };
}

function saveProductImageDoc_(productCode, imageUrl, driveFileId, imageUrls, driveFileIds, primaryIndex, expectedUpdateTime, product) {
  var data = normalizeProductImageData_(imageUrl, driveFileId, imageUrls, driveFileIds, primaryIndex);
  var payload = {
    Image_Url: data.primaryUrl,             // legacy compatibility
    Drive_File_Id: data.primaryId,          // legacy compatibility
    Image_Urls: data.urls,                  // V2 gallery, max 3
    Drive_File_Ids: data.ids,
    Primary_Index: data.primaryIndex
  };
  payload.Images_JSON = JSON.stringify(data.urls.map(function(url,i){return {url:url,fileId:data.ids[i]||""};}));
  data.updateTime = persistProductImageDoc_(productCode, mapToFirestoreFields_(payload), expectedUpdateTime, product);
  return data;
}

function productImageStatus_(fields) {
  var status = fields && fields.Has_Image;
  return status && typeof status.booleanValue === 'boolean' ? status.booleanValue : null;
}

function productBarcodeGenerated_(fields) {
  var value = parseFirestoreValue_(fields.Barcode_Generated);
  return value === true || value === "true";
}

// Gallery callers hold the script lock. A missing product is allowed only for orphan cleanup.
function persistProductImageDoc_(productCode, fields, expectedUpdateTime, product) {
  if (expectedUpdateTime === undefined) throw new Error('ต้องระบุเวอร์ชันข้อมูลรูปสินค้า');
  if (!fields && !expectedUpdateTime) return '';
  var hasImage = !!fields;
  var changeStatus = product && productImageStatus_(product.fields) !== hasImage;
  var path = fsDocPath_(PRODUCT_IMAGES_COLLECTION, productCode);
  var message = (hasImage ? 'บันทึก' : 'ลบ') + 'ข้อมูลรูปไม่สำเร็จ กรุณารีเฟรชแล้วลองใหม่';
  try {
    if (changeStatus) {
      var galleryWrite = hasImage ? {update:{name:path,fields:fields}} : {delete:path};
      galleryWrite.currentDocument = expectedUpdateTime ? {updateTime:expectedUpdateTime} : {exists:false};
      var result = fsCommit_([galleryWrite, {
        update:{name:fsDocPath_('Master_Products',productCode),fields:{Has_Image:{booleanValue:hasImage}}},
        updateMask:{fieldPaths:['Has_Image']},
        currentDocument:{exists:true}
      }], hasImage);
      if (!result.ok) throw new Error(message);
      return hasImage ? result.writeResults[0].updateTime : '';
    }

    var condition = expectedUpdateTime ? 'currentDocument.updateTime='+encodeURIComponent(expectedUpdateTime) : 'currentDocument.exists=false';
    var options = {method:hasImage?'patch':'delete',headers:getAuthHeader_(),muteHttpExceptions:true};
    if (hasImage) options.payload = JSON.stringify({fields:fields});
    var response = UrlFetchApp.fetch('https://firestore.googleapis.com/v1/'+path+'?'+condition, options);
    var status = response.getResponseCode();
    if (status !== 200 && (hasImage || status !== 204)) throw new Error(message);
    return hasImage ? JSON.parse(response.getContentText()).updateTime : '';
  } finally {
    // The request can reach Firestore even if its response is lost.
    clearCollectionCache_(PRODUCT_IMAGES_COLLECTION, true);
    if (changeStatus) clearCollectionCache_('Master_Products', true);
    try {CacheService.getScriptCache().remove('pimgv2_'+productCode);} catch (ignored) {}
  }
}

// ★ อ่าน URL รูปของสินค้าทั้งหมดครั้งเดียวเป็น map ให้ getAllProducts() ใช้
// รองรับทั้ง schema เดิม (Image_Url) และ V2 gallery โดยไม่เพิ่ม N+1 reads
function getProductImageUrlMap_() {
  var map=Object.create(null);
  fetchCollectionDocsCached_(PRODUCT_IMAGES_COLLECTION).forEach(function(doc){
    var data=imageDataFromFields_(doc.fields);
    map[doc.id]={primary:data.primaryUrl,urls:data.urls,primaryIndex:data.primaryIndex,updateTime:doc.updateTime||""};
  });
  return map;
}

function getProductImageUrlSingle_(productCode) {
  try {
    var url = "https://firestore.googleapis.com/v1/projects/" + PROJECT_ID
            + "/databases/(default)/documents/" + PRODUCT_IMAGES_COLLECTION + "/" + encodeURIComponent(productCode);
    var res = UrlFetchApp.fetch(url, { method: "get", headers: getAuthHeader_(), muteHttpExceptions: true });
    if (res.getResponseCode() === 200) {
      var f = (JSON.parse(res.getContentText()).fields || {});
      var data = normalizeProductImageData_(
        parseFirestoreValue_(f.Image_Url),
        parseFirestoreValue_(f.Drive_File_Id),
        parseFirestoreValue_(f.Image_Urls),
        parseFirestoreValue_(f.Drive_File_Ids),
        parseFirestoreValue_(f.Primary_Index)
      );
      return data.primaryUrl;
    }
  } catch (e) {
    console.error("getProductImageUrlSingle_ error:", e);
  }
  return "";
}

/**
 * อ่าน metadata รูปสินค้าและ normalize schema เก่า → schema V2 ในหน่วยความจำ
 * จะเขียน V2 ลง Firestoreเมื่อผู้ใช้แก้ไขรูปจริงเท่านั้น (lazy migration)
 */
function getProductImageDocData_(productCode) {
  var url="https://firestore.googleapis.com/v1/"+fsDocPath_(PRODUCT_IMAGES_COLLECTION,productCode);
  var res=UrlFetchApp.fetch(url,{method:"get",headers:getAuthHeader_(),muteHttpExceptions:true});
  if(res.getResponseCode()===404) return {urls:[],ids:[],primaryIndex:0,updateTime:""};
  if(res.getResponseCode()!==200) throw new Error("อ่านข้อมูลรูปสินค้าไม่สำเร็จ กรุณาลองใหม่");
  var doc=JSON.parse(res.getContentText()),data=imageDataFromFields_(doc.fields);
  if(!doc.updateTime) throw new Error("ไม่พบเวอร์ชันข้อมูลรูปสินค้า");
  data.updateTime=doc.updateTime;
  return data;
}

function uploadProductImage_(productCode, base64Data, slot) {
  try {
    var cur=getProductImageDocData_(productCode),items=cur.urls.map(function(url){return {url:url};});
    slot=slot==null ? items.length : Number(slot);
    if(!Number.isInteger(slot)||slot<0||slot>items.length||slot>=3) throw new Error("ตำแหน่งรูปไม่ถูกต้อง");
    items[slot]={base64:base64Data};
    return commitProductImageDraft_(productCode,{items:items,primaryIndex:cur.primaryIndex,expectedUpdateTime:cur.updateTime});
  } catch(e) {return {success:false,message:e.message};}
}

function deleteProductImage_(productCode, slot) {
  try {
    var cur=getProductImageDocData_(productCode),items=cur.urls.map(function(url){return {url:url};}), primary=cur.primaryIndex;
    if(slot==null||slot==="") items=[];
    else {
      slot=Number(slot); if(!Number.isInteger(slot)||slot<0||slot>=items.length) throw new Error("ไม่พบรูปที่ต้องการลบ");
      items.splice(slot,1); if(primary===slot) primary=0; else if(primary>slot) primary--;
    }
    return commitProductImageDraft_(productCode,{items:items,primaryIndex:primary,expectedUpdateTime:cur.updateTime});
  }catch(e){return {success:false,message:e.message};}
}

function setPrimaryProductImage_(productCode, slot) {
  try{
    var cur=getProductImageDocData_(productCode);slot=Number(slot);
    if(!Number.isInteger(slot)||slot<0||slot>=cur.urls.length) throw new Error("ไม่พบรูป");
    return commitProductImageDraft_(productCode,{items:cur.urls.map(function(url){return {url:url};}),primaryIndex:slot,expectedUpdateTime:cur.updateTime});
  }catch(e){return {success:false,message:e.message};}
}


function moveProductImage_(productCode, fromSlot, toSlot) {
  try {
    productCode = String(productCode || "").trim();
    if (!productCode) return { success: false, message: "ไม่พบรหัสสินค้า" };
    var cur = getProductImageDocData_(productCode);
    fromSlot = parseInt(fromSlot, 10);
    toSlot = parseInt(toSlot, 10);
    if (isNaN(fromSlot) || isNaN(toSlot)) return { success: false, message: "ตำแหน่งรูปไม่ถูกต้อง" };
    if (fromSlot < 0 || toSlot < 0 || fromSlot >= cur.urls.length || toSlot >= cur.urls.length) {
      return { success: false, message: "ตำแหน่งรูปอยู่นอกช่วง" };
    }
    if (fromSlot === toSlot) {
      var same = normalizeProductImageData_("", "", cur.urls, cur.ids, cur.primaryIndex);
      return { success: true, imageUrl: same.primaryUrl, imageUrls: same.urls, primaryIndex: same.primaryIndex };
    }

    var oldPrimary = cur.primaryIndex;
    var movedUrl = cur.urls.splice(fromSlot, 1)[0];
    var movedId = cur.ids.splice(fromSlot, 1)[0] || "";
    cur.urls.splice(toSlot, 0, movedUrl);
    cur.ids.splice(toSlot, 0, movedId);

    if (oldPrimary === fromSlot) cur.primaryIndex = toSlot;
    else if (fromSlot < oldPrimary && toSlot >= oldPrimary) cur.primaryIndex = oldPrimary - 1;
    else if (fromSlot > oldPrimary && toSlot <= oldPrimary) cur.primaryIndex = oldPrimary + 1;

    return commitProductImageDraft_(productCode,{items:cur.urls.map(function(url){return {url:url};}),primaryIndex:cur.primaryIndex,expectedUpdateTime:cur.updateTime});
  } catch (e) {
    return { success: false, message: e.message };
  }
}


/**
 * Phase A: บันทึก Product Gallery จาก draft ฝั่ง browser ครั้งเดียวตอนกดบันทึกสินค้า
 * - ไม่เปลี่ยน schema Product_Images เดิม
 * - รูปเดิมที่ยังถูกอ้างอิงจะ reuse URL/File ID เดิม
 * - รูปใหม่สร้างใน Drive ก่อน แล้วค่อยเขียน metadata; ถ้า metadata ล้มเหลวจะ trash ไฟล์ใหม่
 * - ไฟล์เดิมที่ผู้ใช้ลบออกจะ trash หลัง metadata สำเร็จเท่านั้น
 */
function commitProductImageDraft_(productCode, draft) {
  var newFileIds = [], lock=LockService.getScriptLock();
  if(!lock.tryLock(10000)) return {success:false,message:"ระบบกำลังบันทึกรูป กรุณาลองใหม่"};
  try {
    productCode = String(productCode || "").trim();
    if (!productCode) return { success: false, message: "ไม่พบรหัสสินค้า" };
    draft = draft || {};
    var items = Array.isArray(draft.items) ? draft.items.slice(0, 3) : [];
    var product = readExistingDocument_("Master_Products",productCode);
    var cur = getProductImageDocData_(productCode);
    if(draft.expectedUpdateTime===undefined || String(draft.expectedUpdateTime||"")!==cur.updateTime) throw new Error("รูปสินค้าเปลี่ยนแปลงแล้ว กรุณาปิดฟอร์มและรีเฟรชก่อนแก้ไขรูป");
    if(!Array.isArray(draft.items) || draft.items.length>3) throw new Error("เพิ่มรูปได้สูงสุด 3 รูป");
    var oldByUrl = {};
    cur.urls.forEach(function(url, i) { if (url) oldByUrl[url] = cur.ids[i] || ""; });

    var folder = null, urls = [], ids = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i] || {};
      var existingUrl = String(it.url || "").trim();
      var base64 = String(it.base64 || "").trim();
      if (base64) {
        var bytes = Utilities.base64Decode(base64);
        if (bytes.length > 5 * 1024 * 1024) throw new Error("ไฟล์รูปใหญ่เกิน 5MB หลังประมวลผล");
        if (!(bytes.length > 3 && (bytes[0] & 255) === 255 && (bytes[1] & 255) === 216 && (bytes[2] & 255) === 255)) {
          throw new Error("รูปหลังประมวลผลไม่ใช่ JPEG ที่ถูกต้อง");
        }
        if (!folder) folder = getProductImageFolder_();
        var file = folder.createFile(Utilities.newBlob(bytes, "image/jpeg", productCode + "_" + (i + 1) + ".jpg"));
        newFileIds.push(file.getId());
        file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
        var fileId = file.getId();
        urls.push("https://lh3.googleusercontent.com/d/" + fileId);
        ids.push(fileId);

      } else if (existingUrl && Object.prototype.hasOwnProperty.call(oldByUrl, existingUrl)) {
        urls.push(existingUrl);
        ids.push(oldByUrl[existingUrl]);
      } else {throw new Error("รูปเดิมไม่ตรงกับข้อมูลล่าสุด กรุณารีเฟรช");}
    }

    var primaryIndex = Math.max(0, Math.min(parseInt(draft.primaryIndex, 10) || 0, Math.max(0, urls.length - 1)));
    var saved;
    try {
      if (!urls.length) {
        persistProductImageDoc_(productCode,null,cur.updateTime,product);
        saved = { primaryUrl: "", urls: [], ids: [], primaryIndex: 0 };
      } else {
        saved = saveProductImageDoc_(productCode, "", "", urls, ids, primaryIndex,cur.updateTime,product);
      }
    } catch (saveErr) {
      trashUnreferencedImageFiles_(productCode,newFileIds);
      throw saveErr;
    }

    var retained = {};
    (saved.ids || ids).forEach(function(id) { if (id) retained[id] = true; });
    trashUnreferencedImageFiles_(productCode,cur.ids);
    return {
      success: true,
      imageUrl: saved.primaryUrl || "",
      imageUrls: (saved.urls || []).slice(0, 3),
      imageUpdateTime:saved.updateTime || "",
      primaryIndex: saved.primaryIndex || 0
    };
  } catch (e) {
    trashUnreferencedImageFiles_(productCode,newFileIds);
    return { success: false, message: e.message };
  } finally {lock.releaseLock();}
}

// ==========================================
// 3. ระบบรันเลข ID อัตโนมัติ
// ==========================================

// ★ FIX: เลขที่เอกสาร (เลขที่ใบกำกับภาษี/ใบเสนอราคา) เดิมคำนวณด้วยการอ่านเลขสูงสุดที่มีอยู่แล้ว +1
//   แล้วเขียนเป็น field ธรรมดา — Firestore ไม่ได้บังคับว่าค่า field ต้องไม่ซ้ำกัน ต่างจาก document ID
//   ที่บังคับไม่ซ้ำอยู่แล้วโดยตัว Firestore เอง (saveMasterData ใช้ประโยชน์จากตรงนี้อยู่แล้วตอนกัน
//   docId ชนกัน) ถ้า 2 คำขอบันทึกพร้อมกันพอดี ทั้งคู่จะคำนวณเลขเดียวกันได้ (เลขที่ใบกำกับภาษีซ้ำ
//   มีผลทางบัญชี/สรรพากรจริง) — ฟังก์ชันนี้ใช้หลักการเดียวกับ getNextAutoId (อาศัย document ID
//   ที่ Firestore บังคับไม่ซ้ำ) มา "จอง" เลขที่แบบ atomic ก่อนเขียนเอกสารจริง
//   คืน true = จองสำเร็จ (เลขนี้ยังไม่มีใครใช้), false = มีคนจองเลขนี้ไปก่อนแล้ว (409) ต้องลองเลขถัดไป
var DOC_NO_RESERVATION_COLLECTION = "Doc_No_Reservations";
function reserveDocNo_(docType, docNoValue) {
  var safeId = docType + "__" + String(docNoValue).replace(/[^A-Za-z0-9]/g, "_");
  var url = "https://firestore.googleapis.com/v1/projects/" + PROJECT_ID
          + "/databases/(default)/documents/" + DOC_NO_RESERVATION_COLLECTION
          + "?documentId=" + encodeURIComponent(safeId);
  var res = UrlFetchApp.fetch(url, {
    method            : "post",
    headers           : getAuthHeader_(),
    payload           : JSON.stringify({
      fields: {
        Doc_No      : { stringValue: String(docNoValue) },
        Reserved_At : { stringValue: new Date().toISOString() }
      }
    }),
    muteHttpExceptions: true
  });
  if(res.getResponseCode()===200)return true;
  if(res.getResponseCode()===409)return false;
  throw new Error('จองเลขเอกสารไม่สำเร็จ กรุณาลองใหม่ภายหลัง');
}

// ★ FIX (โควตา Firestore Reads): ก่อนหน้านี้ "เลขถัดไปของเดือนนี้" (getNextInvoiceRunningNumber/
//   getNextQuoteRunningNumber) คำนวณด้วยการสแกนทั้ง collection Master_Tax_Invoice/Quotation ทุกครั้ง
//   ที่บันทึก 1 ใบ — และถูกเรียกซ้ำในลูป retry สูงสุด 10 รอบ (เผื่อเลขชน) ทำให้ 1 ใบอาจอ่านทั้งประวัติ
//   ซ้ำได้ถึง 10 รอบ สองตารางนี้โตไม่จำกัดตลอดอายุร้านและถูกเขียนบ่อยที่สุดในระบบ จึงเป็นตัวกินโควตา
//   Reads มากที่สุด — เปลี่ยนมาใช้ "ตัวนับ" แบบเอกสารเดียวต่อเดือน (Doc_Running_Numbers) แทน:
//     - เดือนที่มีตัวนับอยู่แล้ว (ใช้งานปกติ 29-30 วันจาก 30 วัน): อ่าน 1 ครั้ง + เขียน 1 ครั้งต่อใบ
//       แทนการสแกนทั้ง collection
//     - เดือนแรกที่ยังไม่เคยมีตัวนับ (เอกสารแรกของเดือน หรือเดือนแรกที่เริ่มใช้ระบบนี้): สแกนครั้งเดียว
//       ผ่าน seedFn (คือฟังก์ชัน getNextInvoiceRunningNumber/getNextQuoteRunningNumber เดิม ยังเก็บไว้
//       ไม่ลบ) เพื่อตั้งต้นตัวนับให้ตรงกับเลขสูงสุดที่เคยออกไปแล้วจริง กันเลขชนกับของเก่า — หลังจากนั้น
//       เดือนเดียวกันจะไม่สแกนซ้ำอีกเลย
//   reserveDocNo_ ยังคงเป็นตัวกันชนสุดท้ายเหมือนเดิม (defense-in-depth) เผื่อกรณีนอกเหนือคาดคิด
var RUNNING_NUMBER_COLLECTION = "Doc_Running_Numbers";
function nextRunningNumber_(docType, periodKey, seedFn) {
  var docId  = docType + "_" + periodKey;
  var getUrl = "https://firestore.googleapis.com/v1/projects/" + PROJECT_ID
             + "/databases/(default)/documents/" + RUNNING_NUMBER_COLLECTION + "/" + docId;

  for (var attempt = 0; attempt < 5; attempt++) {
    var getRes = UrlFetchApp.fetch(getUrl, { method: "get", headers: getAuthHeader_(), muteHttpExceptions: true });

    if (getRes.getResponseCode() === 200) {
      // ตัวนับของเดือนนี้มีอยู่แล้ว — increment แบบผูก precondition กับ updateTime ที่เพิ่งอ่านมา
      // กันสองคำขอพร้อมกันอ่านค่าเดิมแล้วเขียนทับกัน (ใครมาทีหลัง precondition จะไม่ตรง ต้องวนใหม่)
      var doc     = JSON.parse(getRes.getContentText());
      var current = parseInt(parseFirestoreValue_((doc.fields || {}).Value) || 0, 10);
      var next    = current + 1;
      var commit  = fsCommit_([{
        update: {
          name  : fsDocPath_(RUNNING_NUMBER_COLLECTION, docId),
          fields: { Value: { integerValue: String(next) } }
        },
        updateMask      : { fieldPaths: ["Value"] },
        currentDocument  : { updateTime: doc.updateTime }
      }]);
      if (commit.ok) return next;
      if (!isPreconditionFailure_(commit.message)) {
        console.error("nextRunningNumber_ commit error:", commit.message);
        return null; // Do not reserve a number after a failed counter write.
      }
      continue; // ชนกับคนอื่นที่ increment พร้อมกันพอดี — วนอ่าน-เขียนใหม่
    }

    if (getRes.getResponseCode() === 404) {
      // ยังไม่เคยมีตัวนับของเดือนนี้ — ตั้งต้นด้วยเลขสูงสุดที่เคยออกไปแล้วจริง (สแกนครั้งเดียว)
      var seeded    = (seedFn ? seedFn() : 0) || 1;
      var createRes = UrlFetchApp.fetch(
        "https://firestore.googleapis.com/v1/projects/" + PROJECT_ID
          + "/databases/(default)/documents/" + RUNNING_NUMBER_COLLECTION
          + "?documentId=" + encodeURIComponent(docId),
        {
          method: "post", headers: getAuthHeader_(), muteHttpExceptions: true,
          payload: JSON.stringify({ fields: { Value: { integerValue: String(seeded) } } })
        }
      );
      if (createRes.getResponseCode() === 200) return seeded;
      if(createRes.getResponseCode()!==409)return null;
      continue; // สร้างไม่สำเร็จ (409 = มีคนสร้างตัวนับของเดือนนี้ไปพร้อมกันพอดี) — วนไปอ่าน/increment ใหม่จากบนสุด
    }

    console.error("nextRunningNumber_ GET HTTP " + getRes.getResponseCode() + ": " + getRes.getContentText());
    return null; // Caller fails safely without rescanning history.
  }
  return null;
}

function getNextAutoId_(collectionName, prefix, forceFresh) {
  try {
    var docs = forceFresh ? fetchAllPagesRaw_(collectionName).docs
                          : fetchCollectionDocsCached_(collectionName);
    var maxNum = 0;
    docs.forEach(function(doc) {
      var numStr = doc.id.startsWith(prefix) ? doc.id.substring(prefix.length) : "";
      if (/^\d+$/.test(numStr)) {
        var num = parseInt(numStr, 10);
        if (num > maxNum) maxNum = num;
      }
    });
    return prefix + (maxNum + 1).toString().padStart(4, '0');
  } catch (e) {
    console.error("getNextAutoId error:", e);
    return prefix + "0001";
  }
}


function autoIdSequenceKey_(collectionName, prefix) {
  return "AUTO_ID_SEQ__" + String(collectionName).replace(/[^A-Za-z0-9_]/g, "_")
       + "__" + String(prefix).replace(/[^A-Za-z0-9_]/g, "_");
}

function allocateNextAutoId_(collectionName, prefix, forceReseed) {
  var lock = LockService.getScriptLock();
  var ownsLock=!referenceMutationLocked_;if(ownsLock)lock.waitLock(10000);
  try {
    var props = PropertiesService.getScriptProperties();
    var key = autoIdSequenceKey_(collectionName, prefix);
    var current = forceReseed ? NaN : parseInt(props.getProperty(key), 10);
    if (isNaN(current)) {
      var seededNext = getNextAutoId_(collectionName, prefix, true);
      var seededDigits = String(seededNext).substring(String(prefix).length);
      current = /^\d+$/.test(seededDigits) ? Math.max(0, parseInt(seededDigits, 10) - 1) : 0;
    }
    current++;
    props.setProperty(key, String(current));
    return prefix + String(current).padStart(4, '0');
  } finally {
    try { if(ownsLock)lock.releaseLock(); } catch (e) {}
  }
}

// ==========================================
// 4. แปลงข้อมูลเป็น Firestore Format
// ==========================================
var FORCE_STRING_FIELDS = ["Part_Number", "Product_Name", "Brand_Name", "Category_Name",
                            "Vendor_name", "Phone", "Area", "Build", "Floor", "Rack_no", "Rack_Level",
                            "Tax_ID", "Branch", "Invoice_No", "Buyer_Tax_ID", "Buyer_Branch",
                            "Customer_Name", "Address_No", "Address_Moo", "Address_Road",
                            "Subdistrict", "District", "Province", "Postal_Code", "Invoice_Date",
                            "Quote_No", "Customer_Tax_ID", "Customer_Phone", "Customer_Branch",
                            "Customer_PO", "Quote_Date", "Valid_Until", "Barcode"];

function mapToFirestoreFields_(dataObject) {
  var fields = {};
  for (var key in dataObject) {
    if (!dataObject.hasOwnProperty(key)) continue;
    var val = dataObject[key];

    if (key === 'Has_Image' && typeof val === 'boolean') {
      fields[key] = {booleanValue:val};
      continue;
    }

    if (Array.isArray(val)) {
      fields[key] = {
        arrayValue: {
          values: val.filter(function(v) { return v !== null && v !== undefined && v !== ""; })
                      .map(function(v) { return { stringValue: String(v) }; })
        }
      };
      continue;
    }

    if (val !== null && typeof val === 'object') {
      val = JSON.stringify(val);
    }

    if (FORCE_STRING_FIELDS.indexOf(key) > -1) {
      fields[key] = { "stringValue": String(val != null ? val : "") };
      continue;
    }

    var isNumber = (typeof val === 'number' && !isNaN(val))
                || (typeof val === 'string' && val.trim() !== "" && !isNaN(Number(val)));
    if (isNumber && typeof val !== 'boolean') {
      fields[key] = { "doubleValue": parseFloat(val) };
    } else {
      fields[key] = { "stringValue": String(val != null ? val : "") };
    }
  }
  return fields;
}

// ==========================================
// 5. Helper: แปลง Firestore field value → JS value
// ==========================================
function parseFirestoreValue_(f) {
  if (!f) return "";
  if (f.stringValue  !== undefined) return f.stringValue;
  if (f.timestampValue !== undefined) return f.timestampValue;
  if (f.doubleValue  !== undefined) return parseFloat(f.doubleValue);
  if (f.integerValue !== undefined) return parseInt(f.integerValue, 10);
  if (f.booleanValue !== undefined) return f.booleanValue;
  if (f.arrayValue   !== undefined) {
    return (f.arrayValue.values || []).map(parseFirestoreValue_);
  }
  return "";
}

// ==========================================
// 6. ดึงรายการ Master (Dropdown + เช็คซ้ำ)
// ==========================================
function getFirestoreRawList_(collectionName) {
  var list = [];
  try {
    var docs = fetchCollectionDocsCached_(collectionName);
    docs.forEach(function(doc) {
      var f = doc.fields || {};
      var displayName =
          (f.Customer_Name ? f.Customer_Name.stringValue : null) ||
          (f.Brand_Name    ? f.Brand_Name.stringValue    : null) ||
          (f.Category_Name ? f.Category_Name.stringValue : null) ||
          (f.Vendor_name   ? f.Vendor_name.stringValue   : null) ||
          (f.Area          ? f.Area.stringValue          : null) ||
          (f.Product_Name  ? f.Product_Name.stringValue  : null) || "";

      list.push({
        id        : doc.id,
        updateTime:doc.updateTime||"",
        Name      : displayName.trim(),
        name      : normalizedDuplicateKey_(displayName)
      });
    });
  } catch (e) { console.error("getFirestoreRawList_ read failed", e); throw e; }
  return list;
}

// ==========================================
// 7. ลบเอกสาร
// ==========================================
function deleteFirestoreDocument_(collectionName,docId) {
  if(!referenceMutationLocked_)return withReferenceMutationLock_(function(){return deleteFirestoreDocument_(collectionName,docId);});
  var attempted=false;
  try {
    var document=readExistingDocument_(collectionName,docId);assertDeleteAllowed_(collectionName,docId,document);
    var url='https://firestore.googleapis.com/v1/projects/'+PROJECT_ID+'/databases/(default)/documents/'+collectionName+'/'+encodeURIComponent(docId)+'?currentDocument.updateTime='+encodeURIComponent(document.updateTime);
    attempted=true;
    var res=UrlFetchApp.fetch(url,{method:'delete',headers:getAuthHeader_(),muteHttpExceptions:true});
    if(res.getResponseCode()>=500)clearCollectionCache_(collectionName);
    if(res.getResponseCode()!==200)return {success:false,message:'ลบไม่สำเร็จหรือข้อมูลเปลี่ยนแปลงแล้ว กรุณารีเฟรชก่อนลองใหม่'};
    clearCollectionCache_(collectionName);return {success:true,title:'สำเร็จ',message:'ลบข้อมูลเรียบร้อย'};
  }catch(e){if(attempted)clearCollectionCache_(collectionName);return {success:false,title:'ลบไม่ได้',message:e.message};}
}

// ==========================================
// 8. บันทึก / อัปเดต ข้อมูล (UPSERT)
// ==========================================
function saveMasterData_(collectionName, prefix, docId, dataObject, checkDuplicateName, editOptions) {
  try {
    if (docId && !validDocumentId_(docId)) return {success:false, message:"รหัสเอกสารไม่ถูกต้อง"};
    dataObject=Object.assign({},dataObject);
    var expected=dataObject._expectedUpdateTime;delete dataObject._expectedUpdateTime;
    if(docId && !editOptions){
      var existing=readExistingDocument_(collectionName,docId);
      if(expected && expected!==existing.updateTime)return {success:false,title:'ข้อมูลเปลี่ยนแปลง',message:'ข้อมูลถูกแก้ไขแล้ว กรุณารีเฟรชก่อนบันทึก'};
      editOptions={updateTime:existing.updateTime};
    }
    if (checkDuplicateName) {
      var field={Master_Brands:'Brand_Name',Master_Categories:'Category_Name',Master_Vendors:'Vendor_name',Master_Customers:'Customer_Name'}[collectionName];
      if(field && hasNormalizedDuplicate_(collectionName,field,checkDuplicateName,docId))return {success:false,title:'ข้อมูลซ้ำ!',message:'ชื่อนี้มีในระบบแล้ว'};
      var list        = field ? [] : getFirestoreRawList_(collectionName);
      var compareName = normalizedDuplicateKey_(checkDuplicateName);
      var isDuplicate = list.some(function(item) {
        return item.name === compareName && item.id !== docId;
      });
      if (isDuplicate) {
        return { success: false, title: "ข้อมูลซ้ำ!", message: 'ชื่อ "' + checkDuplicateName + '" มีในระบบแล้ว' };
      }
    }

    var payload = { fields: mapToFirestoreFields_(dataObject) };

    if (!docId) {
      var newId  = allocateNextAutoId_(collectionName, prefix, false);
      var lastErr = "";

      for (var attempt = 0; attempt < 10; attempt++) {
        var createUrl = "https://firestore.googleapis.com/v1/projects/" + PROJECT_ID
                      + "/databases/(default)/documents/" + collectionName
                      + "?documentId=" + encodeURIComponent(newId);
        var createRes = UrlFetchApp.fetch(createUrl, {
          method            : "post",
          headers           : getAuthHeader_(),
          payload           : JSON.stringify(payload),
          muteHttpExceptions: true
        });

        var code = createRes.getResponseCode();
        if (code >= 500) clearCollectionCache_(collectionName);
        if (code === 200) {
          clearCollectionCache_(collectionName);
          if(collectionName===AUTH_USERS_COLLECTION)CacheService.getScriptCache().remove("auth_legacy_index_"+PROJECT_ID);
          return { success: true, title: "สำเร็จ", message: "บันทึกข้อมูลเรียบร้อย", id: newId, data: dataObject, updateTime:JSON.parse(createRes.getContentText()).updateTime||"" };
        }
        if (code === 409) {
          newId = allocateNextAutoId_(collectionName, prefix, attempt === 0);
          continue;
        }
        lastErr = createRes.getContentText();
        break;
      }
      return { success: false, title: "ล้มเหลว", message: lastErr || "ไม่สามารถสร้างรหัสใหม่ได้ กรุณาลองอีกครั้ง" };
    }

    var id  = docId;
    var url = "https://firestore.googleapis.com/v1/projects/" + PROJECT_ID
            + "/databases/(default)/documents/" + collectionName + "/" + encodeURIComponent(id);

    if (editOptions) {
      var params = (editOptions.fieldPaths || Object.keys(dataObject)).map(function(field) {
        return "updateMask.fieldPaths=" + encodeURIComponent(field);
      });
      params.push(editOptions.updateTime
        ? "currentDocument.updateTime=" + encodeURIComponent(editOptions.updateTime)
        : "currentDocument.exists=true");
      url += "?" + params.join("&");
    }

    var res = UrlFetchApp.fetch(url, {
      method            : "patch",
      headers           : getAuthHeader_(),
      payload           : JSON.stringify(payload),
      muteHttpExceptions: true
    });

    if (res.getResponseCode() === 200) {
      clearCollectionCache_(collectionName);
      return { success: true, title: "สำเร็จ", message: "บันทึกข้อมูลเรียบร้อย", id: id, data: dataObject, updateTime:JSON.parse(res.getContentText()).updateTime||"" };
    }
    if (res.getResponseCode() >= 500) clearCollectionCache_(collectionName);
    if (editOptions && /FAILED_PRECONDITION|NOT_FOUND/.test(res.getContentText())) {
      return { success: false, title: "ข้อมูลเปลี่ยนแปลง", message: "ข้อมูลถูกแก้ไขหรือลบโดยผู้ใช้อื่น กรุณารีเฟรชและตรวจสอบก่อนบันทึกอีกครั้ง" };
    }
    return { success: false, title: "ล้มเหลว", message: res.getContentText() };
  } catch (e) {
    clearCollectionCache_(collectionName);
    return { success: false, title: "ข้อผิดพลาด", message: e.message };
  }
}

function bumpAutoId_(currentId, prefix) {
  var numStr = String(currentId).indexOf(prefix) === 0 ? String(currentId).substring(prefix.length) : "";
  var num    = /^\d+$/.test(numStr) ? parseInt(numStr, 10) : 0;
  var width  = numStr.length || 4;
  return prefix + (num + 1).toString().padStart(width, '0');
}

function buildMapFromDocs_(docs, nameField) {
  var map = {};
  (docs || []).forEach(function(doc) {
    var f = doc.fields || {};
    map[doc.id] = f[nameField] ? parseFirestoreValue_(f[nameField]) : doc.id;
  });
  return map;
}

function buildZoneMapFromDocs_(docs) {
  var map = {};
  (docs || []).forEach(function(doc) {
    var f     = doc.fields || {};
    var label = zoneDisplayLabel_(f, doc.id);
    map[doc.id] = label || doc.id;
  });
  return map;
}

function zoneDisplayLabel_(f, id) {
  var area = parseFirestoreValue_(f.Area) || id || "";
  var build = parseFirestoreValue_(f.Build) || "";
  var floor = parseFirestoreValue_(f.Floor) || "";
  var rack = parseFirestoreValue_(f.Rack_no) || "";
  var level = parseFirestoreValue_(f.Rack_Level) || "";
  var label = area;
  if (build || floor) label += " — " + [build, floor].filter(Boolean).join(" ");
  if (rack) label += " (Rack " + rack + (level ? " · ระดับ " + level : "") + ")";
  else if (level) label += " · ระดับ " + level;
  return label;
}

function carDisplayLabel_(f,id){
  var brand=parseFirestoreValue_(f.Brand),model=parseFirestoreValue_(f.Model);
  var year=parseFirestoreValue_(f.Year),type=parseFirestoreValue_(f.Type_Car);
  var code=parseFirestoreValue_(f.Model_Code);
  var label=[brand,model].filter(Boolean).join(' ')||id;
  return label+(year?' ('+year+')':'')+(type?' — '+type:'')+(code?' ['+code+']':'');
}
function buildCarMapFromDocs_(docs) {
  var map = {};
  (docs||[]).forEach(function(doc){map[doc.id]=carDisplayLabel_(doc.fields||{},doc.id);});
  return map;
}

// ==========================================
// 10. ★ getAllProducts
// ==========================================
// Gateway adapters stay local so the registry can initialize in any file order.
function getAllProducts_(options) { return catalogGetAllProducts_(options); }
function getProductCatalogPage_(options) { return catalogGetProductCatalogPage_(options); }
function getProductCatalogFacets_(options, column) { return catalogGetProductCatalogFacets_(options, column); }
function getProductImageBatch_(codes) { return catalogGetProductImageBatch_(codes); }
function getProductImageCatalog_() { return catalogGetProductImageCatalog_(); }
function getProductById_(productCode) { return catalogGetProductById_(productCode); }

// ==========================================
// 12. ★ getAllMasterDropdowns
// ==========================================
function getAllMasterDropdowns_(preloadedMasters) {

  function buildBrands() {
    return buildSimpleList("Master_Brands", function(f, id) {
      return parseFirestoreValue_(f.Brand_Name) || id;
    });
  }

  function buildCategories() {
    return buildSimpleList("Master_Categories", function(f, id) {
      return parseFirestoreValue_(f.Category_Name) || id;
    });
  }

  function buildVendors() {
    return buildSimpleList("Master_Vendors", function(f, id) {
      var name  = parseFirestoreValue_(f.Vendor_name) || id;
      var phone = parseFirestoreValue_(f.Phone) || "";
      return phone ? name + " (" + phone + ")" : name;
    });
  }

  function buildZones() {
    return buildSimpleList("Master_Zones", function(f, id) {
      return zoneDisplayLabel_(f, id);
    });
  }

  function buildCars() {
    return buildSimpleList("Master_Cars", carDisplayLabel_);
  }

  function buildSimpleList(collectionName, labelFn) {
    var list = [];
    try {
      var docs = (PRELOADED_MASTER_DOCS && PRELOADED_MASTER_DOCS[collectionName])
                   ? PRELOADED_MASTER_DOCS[collectionName]
                   : fetchCollectionDocsCached_(collectionName);
      docs.forEach(function(doc) {
        var f       = doc.fields || {};
        var display = labelFn(f, doc.id);
        list.push({
          id   : doc.id,
          Name : display,
          name : display.toLowerCase()
        });
      });
    } catch (e) {
      console.error("getAllMasterDropdowns " + collectionName + " error:", e);
    }
    return list;
  }

  var PRELOADED_MASTER_DOCS = preloadedMasters || fetchCollectionsParallel_(
    ["Master_Brands", "Master_Categories", "Master_Vendors", "Master_Zones", "Master_Cars"]
  );

  return {
    brands     : buildBrands(),
    categories : buildCategories(),
    vendors    : buildVendors(),
    zones      : buildZones(),
    cars       : buildCars()
  };
}

// ==========================================
// 13. saveProduct
// ==========================================
function saveProduct_(d) {
  d = d || {};
  if (typeof d.productName!=="string" || !d.productName.trim() || d.productName.length>500) return {success:false, message:"กรุณาระบุชื่อสินค้า"};
  var numeric = ["costPrice","sellingPrice","currentStock","minStock"];
  if (numeric.some(function(k) {return d[k] != null && !validBusinessNumber_(d[k],0,false);})) return {success:false, message:"ราคาและจำนวนต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป"};
  if (["Active","Inactive"].indexOf(d.status || "Active") < 0) return {success:false, message:"สถานะสินค้าไม่ถูกต้อง"};
  var refs = {brandId:"Master_Brands",categoryId:"Master_Categories",vendorId:"Master_Vendors",zoneId:"Master_Zones"};
  try {
    Object.keys(refs).forEach(function(k) {if (d[k] && d[k] !== "PENDING") readExistingDocument_(refs[k], d[k]);});
    (Array.isArray(d.carIds) ? d.carIds : []).forEach(function(id) {readExistingDocument_("Master_Cars", id);});
  } catch (e) {return {success:false, message:"ข้อมูลอ้างอิงไม่ถูกต้อง: " + e.message};}
  var carIds = Array.isArray(d.carIds) ? d.carIds.filter(Boolean) : [];

  var dataObject = {
    Product_Name      : String(d.productName   || "").trim(),
    Part_Type         : String(d.partType      || "").trim() || "PENDING", // ★ ไม่บังคับเลือก — ว่างไว้ได้ (แสดงเป็น "รอดำเนินการ" เหมือน Zone_ID)
    Part_Number       : String(d.partNumber    || "").trim(),
    Barcode           : String(d.barcode       || "").trim(),
    Brand_ID          : String(d.brandId       || ""),
    Category_ID       : String(d.categoryId    || ""),
    Default_Vendor_ID : String(d.vendorId      || ""),
    Zone_ID           : String(d.zoneId        || "").trim() || "PENDING",
    Car_IDs           : carIds,
    Cost_Price        : Number(d.costPrice || 0),
    Selling_Price     : Number(d.sellingPrice || 0),
    Current_Stock     : Number(d.currentStock || 0),
    Min_Stock         : Number(d.minStock || 0),
    Status            : String(d.status        || "Active")
  };

  var docId = d.productCode || d.docId || null;
  if (!docId) dataObject.Has_Image = false;

  // ★ FIX (โควตา Firestore Reads): เดิมสแกน Master_Products ทั้ง collection ทุกครั้งที่บันทึกสินค้า
  //   1 ครั้ง (เพื่อเช็ค Part_Number/Barcode ซ้ำ + หาเอกสารเดิมของตัวเอง) — เปลี่ยนเป็น targeted query
  //   (.where เทียบค่าตรงตัว) แยกฟิลด์ + อ่านเอกสารเดิมด้วย ID ตรงๆ ผ่าน getProductRawFields_ ที่มีอยู่
  //   แล้ว แทนการสแกนหา ลด reads จากทั้งร้านเหลือแค่ไม่กี่ document ต่อการบันทึก 1 ครั้ง
  //   หมายเหตุ: query เทียบค่าตรงตัว (case-sensitive) ต่างจาก scan เดิมที่ไม่สนตัวพิมพ์เล็ก/ใหญ่ —
  //   Barcode เป็นตัวเลขล้วนไม่กระทบ ส่วน Part_Number ถ้าพิมพ์ตัวพิมพ์ต่างกันอาจไม่ถูกจับว่าซ้ำ (data
  //   quality guard เท่านั้น ไม่ใช่ข้อจำกัดด้านความปลอดภัย)
  var existingDoc = null;
  if (docId) {
    try { existingDoc = readExistingDocument_("Master_Products", docId); }
    catch (e) { return { success:false, message:e.message }; }
  }
  var existingFields = existingDoc ? existingDoc.fields || {} : null;
  var editOptions = null;
  if (existingDoc) {
    // Older clients have no stock baseline: their cached stock is never written back.
    var stockChanged = d.originalStock !== undefined && d.originalStock !== null &&
      Number(d.currentStock) !== Number(d.originalStock);
    if (stockChanged) {
      if (!isFinite(Number(d.originalStock)) || !isFinite(Number(d.currentStock)) || Number(d.currentStock) < 0) {
        return { success:false, message:"จำนวนสต๊อกต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป" };
      }
      if (Number(d.originalStock) !== Number(parseFirestoreValue_(existingFields.Current_Stock) || 0)) {
        return { success:false, message:"สต๊อกเปลี่ยนแปลงแล้ว กรุณารีเฟรชและตรวจสอบจำนวนก่อนแก้ไขสต๊อก" };
      }
      editOptions = { updateTime:existingDoc.updateTime };
    } else {
      delete dataObject.Current_Stock;
      editOptions = {};
    }
  } else if (!isFinite(Number(d.currentStock || 0)) || dataObject.Current_Stock < 0) {
    return { success:false, message:"จำนวนสต๊อกต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป" };
  }

  try {
    var duplicateFields=[['Product_Name','ชื่อสินค้า'],['Part_Number','Part Number'],['Barcode','บาร์โค้ด']],duplicateReadMemo={};
    for(var i=0;i<duplicateFields.length;i++){
      var key=duplicateFields[i][0];
      if(dataObject[key] && hasNormalizedDuplicate_('Master_Products',key,dataObject[key],docId,duplicateReadMemo))
        return {success:false,title:'ข้อมูลซ้ำ!',message:duplicateFields[i][1]+' มีอยู่ในระบบแล้ว'};
    }
  }catch(e){return {success:false,message:'ตรวจสอบข้อมูลซ้ำไม่สำเร็จ กรุณาลองใหม่'};}

  // ★ Barcode_Generated ไม่ได้อยู่ในฟอร์มแก้ไขสินค้า (ตั้งค่าแยกผ่าน generateProductBarcode())
  //   แต่ saveProduct → saveMasterData เป็น PATCH แบบไม่มี updateMask (ทับทั้งเอกสาร) — ถ้าไม่จัดการ
  //   ตรงนี้ การแก้ไขสินค้าเรื่องอื่น (เช่นราคา) จะลบธง "สร้างเอง" ทิ้งเงียบๆ ทุกครั้ง ทำให้เมนูพิมพ์
  //   บาร์โค้ดหายไปทั้งที่บาร์โค้ดยังเป็นอันที่ระบบสร้างอยู่เหมือนเดิม — คงธงไว้ถ้าค่าบาร์โค้ดไม่เปลี่ยน
  //   จากที่ระบบเคยสร้างให้, ถือเป็นบาร์โค้ดจริงถ้าผู้ใช้พิมพ์/แก้ไขค่าใหม่เอง
  dataObject.Barcode_Generated = "false";
  if (existingFields) {
    var existingBarcode   = String(parseFirestoreValue_(existingFields.Barcode) || "").trim();
    var existingGenerated = productBarcodeGenerated_(existingFields);
    if (existingGenerated && existingBarcode && existingBarcode === dataObject.Barcode) {
      dataObject.Barcode_Generated = "true";
    }
  }

  var saveRes = saveMasterData_("Master_Products", "P", docId, dataObject, null, editOptions);
  if (saveRes && saveRes.success) {
    try { saveRes.product = getProductById_(saveRes.id); }
    catch (e) {saveRes.refreshWarning = "บันทึกแล้ว แต่โหลดข้อมูลล่าสุดไม่สำเร็จ กรุณารีเฟรช";}
    if (saveRes.product) saveRes.product.id = saveRes.id;else saveRes.refreshWarning="บันทึกแล้ว แต่โหลดข้อมูลล่าสุดไม่สำเร็จ กรุณารีเฟรช";
  }
  return saveRes;
}

function getProductRawFields_(docId) {
  if (!validDocumentId_(docId)) return null;
  try {
    var url = "https://firestore.googleapis.com/v1/projects/" + PROJECT_ID
            + "/databases/(default)/documents/Master_Products/" + encodeURIComponent(docId);
    var res = UrlFetchApp.fetch(url, { method: "get", headers: getAuthHeader_(), muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return null;
    return JSON.parse(res.getContentText()).fields || {};
  } catch (e) {
    return null;
  }
}

/**
 * ★ สร้างบาร์โค้ดให้สินค้าที่ยังไม่มีบาร์โค้ดจริงจากโรงงาน — ใช้ช่วง EAN-13 20-29
 *   ที่ GS1 กันไว้สำหรับใช้ภายในร้านเท่านั้น (In-Store use) จึงมั่นใจได้ว่าไม่ชนกับบาร์โค้ด
 *   สินค้าจริงใบไหนในโลก และยังเป็นมาตรฐาน EAN-13 ให้เครื่องสแกน/POS ทั่วไปอ่านได้ปกติ
 *   เลข 10 หลักถัดจาก prefix ดึงจากตัวเลขในรหัสสินค้าเอง (unique อยู่แล้ว) จึงไม่ต้องมีตัวนับแยก
 */
function generateProductBarcode_(productCode) {
  try {
    productCode = String(productCode || "").trim();
    if (!productCode) return { success: false, message: "ไม่พบรหัสสินค้า" };

    var fields = getProductRawFields_(productCode);
    if (!fields) return { success: false, message: "ไม่พบสินค้านี้ในระบบ — อาจถูกลบไปแล้ว" };

    var existing  = String(parseFirestoreValue_(fields.Barcode) || "").trim();
    var generated = productBarcodeGenerated_(fields);

    if (existing && generated) {
      return { success: true, message: "สินค้านี้มีบาร์โค้ดที่สร้างไว้แล้ว", barcode: existing, generated: true };
    }
    if (existing && !generated) {
      return { success: false, message: 'สินค้านี้มีบาร์โค้ดจริงอยู่แล้ว ("' + existing + '") ไม่ต้องสร้างใหม่' };
    }

    var numPart = productCode.replace(/\D/g, "");
    if (!numPart) numPart = String(Math.abs(hashCode_(productCode)));
    numPart = ("0000000000" + numPart).slice(-10); // เติม 0 ด้านหน้าให้ครบ 10 หลัก (หรือตัดเอา 10 หลักท้ายถ้ายาวเกิน) กันชนกันของรหัสที่ตัวเลขเป็น prefix ของกันเอง

    var body12  = "20" + numPart;
    var barcode = body12 + computeEan13CheckDigit_(body12);

    // กันชนซ้ำ (ทางทฤษฎีแทบเป็นไปไม่ได้เพราะดึงจากรหัสสินค้าที่ unique อยู่แล้ว แต่เช็คไว้ให้ชัวร์)
    var dupBarcode = checkBarcodeDuplicate_(barcode, productCode);
    if (dupBarcode) return { success: false, message: "สร้างบาร์โค้ดชนกับสินค้าอื่น กรุณาลองใหม่หรือกรอกเอง" };

    var url = "https://firestore.googleapis.com/v1/projects/" + PROJECT_ID
            + "/databases/(default)/documents/Master_Products/" + productCode
            + "?updateMask.fieldPaths=Barcode&updateMask.fieldPaths=Barcode_Generated";
    var res = UrlFetchApp.fetch(url, {
      method  : "patch",
      headers : getAuthHeader_(),
      payload : JSON.stringify({ fields: mapToFirestoreFields_({ Barcode: barcode, Barcode_Generated: "true" }) }),
      muteHttpExceptions: true
    });
    if (res.getResponseCode() !== 200) {
      return { success: false, message: "บันทึกบาร์โค้ดไม่สำเร็จ: " + res.getContentText() };
    }
    clearCollectionCache_("Master_Products");

    return { success: true, message: "สร้างบาร์โค้ดสำเร็จ", barcode: barcode, generated: true };
  } catch (e) {
    return { success: false, message: e.message };
  }
}

function computeEan13CheckDigit_(body12) {
  var sum = 0;
  for (var i = 0; i < 12; i++) {
    var d = parseInt(body12.charAt(i), 10);
    sum += (i % 2 === 0) ? d : d * 3;
  }
  return String((10 - (sum % 10)) % 10);
}

function hashCode_(str) {
  var h = 0;
  for (var i = 0; i < str.length; i++) { h = ((h << 5) - h + str.charCodeAt(i)) | 0; }
  return h;
}

function checkPartNumberDuplicate_(partNumber, excludeDocId) {
  var value = String(partNumber || "").trim();
  if (!value) return null;
  var duplicate = queryByEqualityField_("Master_Products", "Part_Number", value)
    .some(function(doc) { return doc.id !== excludeDocId; });
  if (!duplicate) {
    var cached = peekCollectionDocsCache_("Master_Products");
    if (cached) {
      var lower = value.toLowerCase();
      duplicate = cached.some(function(doc) {
        return doc.id !== excludeDocId && String(parseFirestoreValue_((doc.fields || {}).Part_Number) || "").trim().toLowerCase() === lower;
      });
    }
  }
  return duplicate ? { success:false, title:"ข้อมูลซ้ำ!", message:'รหัสจากผู้ผลิต (Part Number) "' + value + '" มีอยู่ในระบบแล้ว' } : null;
}

function checkBarcodeDuplicate_(barcode, excludeDocId) {
  var value = String(barcode || "").trim();
  if (!value) return null;
  var duplicate = queryByEqualityField_("Master_Products", "Barcode", value)
    .some(function(doc) { return doc.id !== excludeDocId; });
  return duplicate ? { success:false, title:"ข้อมูลซ้ำ!", message:'บาร์โค้ด "' + value + '" มีอยู่ในระบบแล้ว' } : null;
}

function deleteProduct_(docId) {
  return deleteFirestoreDocument_("Master_Products", docId);
}

// ==========================================
// 14. Master — Brands
// ==========================================
function saveBrand_(d) {
  return saveCatalogLabel_(d,"Master_Brands","B","brandName","Brand_Name");
}
function getBrands_()        { return getFirestoreRawList_("Master_Brands"); }
function deleteBrand_(docId) { return deleteFirestoreDocument_("Master_Brands", docId); }

// ==========================================
// 15. Master — Categories
// ==========================================
function saveCategory_(d) {
  return saveCatalogLabel_(d,"Master_Categories","C","categoryName","Category_Name");
}

function saveCatalogLabel_(d, collection, prefix, nameKey, field) {
  var allowed = [nameKey,'description','status','docId','expectedUpdateTime'];
  if (!d || typeof d !== 'object' || Array.isArray(d) || Object.keys(d).some(function(key){return !allowed.includes(key);}) ||
      typeof d[nameKey] !== 'string' || !d[nameKey].trim() || d[nameKey].trim().length > 500 ||
      (d.docId != null && d.docId !== '' && !validDocumentId_(d.docId)) ||
      (d.expectedUpdateTime != null && (typeof d.expectedUpdateTime !== 'string' || d.expectedUpdateTime.length > 100)) ||
      (d.description != null && (typeof d.description !== 'string' || d.description.length > 5000)) ||
      (d.status != null && !['Active','Inactive'].includes(d.status))) {
    return {success:false,message:'ชื่อ สถานะ หรือข้อมูลที่ส่งมาไม่ถูกต้อง'};
  }
  var name = d[nameKey].trim(), fields = {_expectedUpdateTime:d.expectedUpdateTime || ''};
  fields[field] = name;
  if (d.description != null) fields.Description = d.description.trim();
  if (d.status != null || !d.docId) fields.Status = d.status || 'Active';
  return withReferenceMutationLock_(function(){return saveMasterData_(collection,prefix,d.docId || null,fields,name);});
}

// Older templates use the generic RPC. Translate only the fields their forms support.
function saveLegacyCatalogLabel_(collection,prefix,docId,fields) {
  var brand = collection === 'Master_Brands';
  if ((!brand && collection !== 'Master_Categories') || prefix !== (brand?'B':'C') ||
      !fields || typeof fields !== 'object' || Array.isArray(fields)) {
    return {success:false,message:'ไม่อนุญาตให้บันทึกข้อมูลลงชุดข้อมูลนี้'};
  }
  var nameField=brand?'Brand_Name':'Category_Name';
  if (Object.keys(fields).some(function(key){return ![nameField,'Description','Status','_expectedUpdateTime'].includes(key);})) {
    return {success:false,message:'พบฟิลด์ที่ไม่อนุญาตให้บันทึก'};
  }
  var data={docId:docId,expectedUpdateTime:fields._expectedUpdateTime,description:fields.Description,status:fields.Status};
  data[brand?'brandName':'categoryName']=fields[nameField];
  return brand ? saveBrand_(data) : saveCategory_(data);
}
function getCategories_()        { return getFirestoreRawList_("Master_Categories"); }
// ★ FIX: แก้ typo "eleteCategory" → "deleteCategory" (เดิมขาดตัว d ทำให้ apiGateway/ปุ่มลบเรียกไม่เจอ)
function deleteCategory_(docId)  { return deleteFirestoreDocument_("Master_Categories", docId); }
// ==========================================
// 16. Master — Vendors
// ==========================================
function buildFullAddress_(f) {
  var parts = [];
  if (f.addressNo)   parts.push("เลขที่ " + f.addressNo);
  if (f.addressMoo)  parts.push("หมู่ " + f.addressMoo);
  if (f.addressRoad) parts.push("ถนน" + f.addressRoad);
  if (f.subdistrict) parts.push("ตำบล/แขวง" + f.subdistrict);
  if (f.district)    parts.push("อำเภอ/เขต" + f.district);
  if (f.province)    parts.push("จังหวัด" + f.province);
  if (f.postalCode)  parts.push(f.postalCode);
  var joined = parts.join(" ");
  return joined || f.address || "";
}

function saveVendor_(d) {
  var taxId = String(d.taxId || "").replace(/\D/g, '');

  if (!taxId) {
    return { success: false, title: "ข้อมูลไม่ครบ", message: "กรุณากรอกเลขประจำตัวผู้เสียภาษีอากร (จำเป็นสำหรับออกใบกำกับภาษี)" };
  }
  if (taxId.length !== 13) {
    return { success: false, title: "ข้อมูลไม่ถูกต้อง", message: "เลขประจำตัวผู้เสียภาษีอากรต้องมี 13 หลัก (กรอกมา " + taxId.length + " หลัก)" };
  }

  var dataObject = {
    _expectedUpdateTime:d.expectedUpdateTime||"",
    Vendor_name  : String(d.vendorName  || ""),
    Contact_name : String(d.contact     || ""),
    Phone        : String(d.phone       || ""),
    Email        : String(d.email       || ""),
    Address_No   : String(d.addressNo   || ""),
    Address_Moo   : String(d.addressMoo  || ""),
    Address_Road  : String(d.addressRoad || ""),
    Subdistrict   : String(d.subdistrict || ""),
    District      : String(d.district    || ""),
    Province      : String(d.province    || ""),
    Postal_Code   : String(d.postalCode  || ""),
    Address      : String(d.address     || ""),
    Tax_ID       : taxId,
    Branch       : String(d.branch || "").trim() || "สำนักงานใหญ่",
    Status       : String(d.status      || "Active")
  };
  return saveMasterData_("Master_Vendors", "V", d.docId || null, dataObject, d.vendorName);
}

function getVendorsFull_() {
  var list = [];
  try {
    var docs = fetchCollectionDocsCached_("Master_Vendors");
    docs.forEach(function(doc) {
      var f = doc.fields || {};
      list.push({
        id           : doc.id,
        updateTime:doc.updateTime||"",
        Vendor_name  : parseFirestoreValue_(f.Vendor_name)  || "",
        Contact_name : parseFirestoreValue_(f.Contact_name) || "",
        Phone        : parseFirestoreValue_(f.Phone)        || "",
        Email        : parseFirestoreValue_(f.Email)        || "",
        Address_No   : parseFirestoreValue_(f.Address_No)   || "",
        Address_Moo   : parseFirestoreValue_(f.Address_Moo)  || "",
        Address_Road  : parseFirestoreValue_(f.Address_Road) || "",
        Subdistrict   : parseFirestoreValue_(f.Subdistrict)  || "",
        District      : parseFirestoreValue_(f.District)     || "",
        Province      : parseFirestoreValue_(f.Province)      || "",
        Postal_Code   : parseFirestoreValue_(f.Postal_Code)    || "",
        Address      : buildFullAddress_({
          addressNo: parseFirestoreValue_(f.Address_No), addressMoo: parseFirestoreValue_(f.Address_Moo),
          addressRoad: parseFirestoreValue_(f.Address_Road), subdistrict: parseFirestoreValue_(f.Subdistrict),
          district: parseFirestoreValue_(f.District), province: parseFirestoreValue_(f.Province),
          postalCode: parseFirestoreValue_(f.Postal_Code), address: parseFirestoreValue_(f.Address)
        }),
        Tax_ID       : String(parseFirestoreValue_(f.Tax_ID) || ""),
        Branch       : parseFirestoreValue_(f.Branch)        || "",
        Status       : parseFirestoreValue_(f.Status)       || ""
      });
    });
  } catch (e) { console.error("getVendorsFull_ read failed", e); throw e; }
  return list;
}

function deleteVendor_(docId) { return deleteFirestoreDocument_("Master_Vendors", docId); }

// ==========================================
// ★ Master — Customers
// ==========================================
var CUSTOMER_TYPES = ["ลูกค้าทั่วไป", "อู่ซ่อมรถ", "บริษัท/องค์กร", "หน่วยงานราชการ"];

function saveCustomer_(d) {
  var taxId = String(d.taxId || "").replace(/\D/g, '');

  if (taxId && taxId.length !== 13) {
    return { success: false, title: "ข้อมูลไม่ถูกต้อง", message: "เลขประจำตัวผู้เสียภาษีอากรต้องมี 13 หลัก (กรอกมา " + taxId.length + " หลัก) หรือเว้นว่างไว้ถ้าไม่มี" };
  }

  var customerName = String(d.customerName || "").trim();
  if (!customerName) {
    return { success: false, title: "ข้อมูลไม่ครบ", message: "กรุณากรอกชื่อลูกค้า" };
  }

  var docId = d.docId || null;

  // ★ FIX: เดิมเช็คซ้ำแค่ชื่อลูกค้า (ผ่าน checkDuplicateName ใน saveMasterData) ไม่เคยเช็คเลขประจำตัว
  //   ผู้เสียภาษีเลย — ทำให้ลูกค้าคนละชื่อ (เช่น พิมพ์ชื่อผิด/สาขาเดียวกันแต่คนละบันทึก) ใส่เลขผู้เสียภาษี
  //   เดียวกันซ้ำได้ ซึ่งเป็นปัญหาตอนออกใบกำกับภาษี — เดิมสแกนทั้ง collection มาเช็ค เปลี่ยนเป็น
  //   targeted query (.where เทียบค่าตรงตัว) แทน — Tax_ID เป็นตัวเลขล้วนอยู่แล้ว (ตัดอักขระอื่นออกหมด
  //   ด้านบน) จึงเทียบตรงตัวได้ไม่มีปัญหาตัวพิมพ์เล็ก/ใหญ่เหมือน Part_Number ของสินค้า
  if (taxId) {
    var dupTaxId;
    try{dupTaxId=hasNormalizedDuplicate_('Master_Customers','Tax_ID',taxId,docId);}
    catch(e){return {success:false,message:'ตรวจสอบข้อมูลซ้ำไม่สำเร็จ กรุณาลองใหม่'};}
    if (dupTaxId) {
      return { success: false, title: "ข้อมูลซ้ำ!", message: 'เลขประจำตัวผู้เสียภาษีอากร "' + taxId + '" มีอยู่ในระบบแล้ว' };
    }
  }

  // ★ หน้าใบกำกับภาษี (เพิ่มลูกค้าด่วน) ไม่มีช่องให้เลือกประเภทลูกค้าตั้งใจ — ลูกค้าที่มาจากทางนั้น
  //   จึงไม่ส่ง customerType มาเลย ในกรณีนี้ให้ตั้งค่าเริ่มต้นเป็น "ลูกค้าทั่วไป" แทนการปฏิเสธ
  //   ส่วนหน้าจัดการลูกค้า (Master_Customers) ยังคงบังคับเลือกที่ฝั่ง client เหมือนเดิม จึงไม่กระทบ
  var customerType = String(d.customerType || "").trim();
  if (!customerType) {
    customerType = CUSTOMER_TYPES[0];
  } else if (CUSTOMER_TYPES.indexOf(customerType) === -1) {
    return { success: false, title: "ข้อมูลไม่ถูกต้อง", message: "ประเภทลูกค้าไม่ถูกต้อง" };
  }

  var dataObject = {
    _expectedUpdateTime:d.expectedUpdateTime||"",
    Customer_Name : customerName,
    Customer_Type : customerType,
    Address_No    : String(d.addressNo   || ""),
    Address_Moo   : String(d.addressMoo  || ""),
    Address_Road  : String(d.addressRoad || ""),
    Subdistrict   : String(d.subdistrict || ""),
    District      : String(d.district    || ""),
    Province      : String(d.province    || ""),
    Postal_Code   : String(d.postalCode  || ""),
    Address       : String(d.address || ""),
    Tax_ID        : taxId,
    Branch        : String(d.branch  || "").trim() || "ไม่ระบุ",
    Phone         : String(d.phone   || ""),
    Status        : String(d.status  || "Active")
  };
  return saveMasterData_("Master_Customers", "C", docId, dataObject, d.customerName);
}

function getCustomersFull_() {
  var list = [];
  try {
    var docs = fetchCollectionDocsCached_("Master_Customers");
    docs.forEach(function(doc) {
      var f = doc.fields || {};
      list.push({
        id            : doc.id,
        updateTime:doc.updateTime||"",
        Customer_Name : parseFirestoreValue_(f.Customer_Name) || "",
        Customer_Type : parseFirestoreValue_(f.Customer_Type) || "",
        Address_No    : parseFirestoreValue_(f.Address_No)    || "",
        Address_Moo   : parseFirestoreValue_(f.Address_Moo)   || "",
        Address_Road  : parseFirestoreValue_(f.Address_Road)  || "",
        Subdistrict   : parseFirestoreValue_(f.Subdistrict)   || "",
        District      : parseFirestoreValue_(f.District)      || "",
        Province      : parseFirestoreValue_(f.Province)       || "",
        Postal_Code   : parseFirestoreValue_(f.Postal_Code)     || "",
        Address       : buildFullAddress_({
          addressNo: parseFirestoreValue_(f.Address_No), addressMoo: parseFirestoreValue_(f.Address_Moo),
          addressRoad: parseFirestoreValue_(f.Address_Road), subdistrict: parseFirestoreValue_(f.Subdistrict),
          district: parseFirestoreValue_(f.District), province: parseFirestoreValue_(f.Province),
          postalCode: parseFirestoreValue_(f.Postal_Code), address: parseFirestoreValue_(f.Address)
        }),
        Tax_ID        : String(parseFirestoreValue_(f.Tax_ID) || ""),
        Branch        : parseFirestoreValue_(f.Branch)        || "",
        Phone         : parseFirestoreValue_(f.Phone)         || "",
        Status        : parseFirestoreValue_(f.Status)        || ""
      });
    });
  } catch (e) { console.error("getCustomersFull_ read failed", e); throw e; }
  return list;
}


function getCustomerById_(docId) {
  try {
    var url = "https://firestore.googleapis.com/v1/projects/" + PROJECT_ID
            + "/databases/(default)/documents/Master_Customers/" + encodeURIComponent(docId);
    var res = UrlFetchApp.fetch(url, { method: "get", headers: getAuthHeader_(), muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return null;
    var f = JSON.parse(res.getContentText()).fields || {};
    var obj = {
      id            : docId,
      Customer_Name : parseFirestoreValue_(f.Customer_Name) || "",
      Customer_Type : parseFirestoreValue_(f.Customer_Type) || "",
      Address_No     : parseFirestoreValue_(f.Address_No) || "",
      Address_Moo    : parseFirestoreValue_(f.Address_Moo) || "",
      Address_Road   : parseFirestoreValue_(f.Address_Road) || "",
      Subdistrict    : parseFirestoreValue_(f.Subdistrict) || "",
      District       : parseFirestoreValue_(f.District) || "",
      Province       : parseFirestoreValue_(f.Province) || "",
      Postal_Code    : parseFirestoreValue_(f.Postal_Code) || "",
      Tax_ID         : String(parseFirestoreValue_(f.Tax_ID) || ""),
      Branch         : parseFirestoreValue_(f.Branch) || "",
      Phone          : parseFirestoreValue_(f.Phone) || "",
      Status         : parseFirestoreValue_(f.Status) || ""
    };
    obj.Address = buildFullAddress_({
      addressNo: obj.Address_No, addressMoo: obj.Address_Moo, addressRoad: obj.Address_Road,
      subdistrict: obj.Subdistrict, district: obj.District, province: obj.Province,
      postalCode: obj.Postal_Code, address: parseFirestoreValue_(f.Address)
    });
    return obj;
  } catch (e) {
    console.error("getCustomerById_ error:", e);
    return null;
  }
}

function deleteCustomer_(docId) { return deleteFirestoreDocument_("Master_Customers", docId); }

// ==========================================
// 17. Master — Zones
// ==========================================
function saveZone_(d) {
  d = d || {};
  var area = String(d.area || "").trim();
  var rack = String(d.rackNo || "").trim();
  var level = String(d.rackLevel || "").trim();
  if (!area) return {success:false, message:"กรุณากรอกพื้นที่"};
  if (level && !/^[1-5]$/.test(level)) return {success:false, message:"ระดับแร็คต้องเป็น 1–5 เท่านั้น"};
  if (level && !rack) return {success:false, message:"กรุณาระบุเลขแร็คก่อนเลือกระดับแร็ค"};
  var existing = null;
  if (d.docId) {
    try { existing = readExistingDocument_("Master_Zones", d.docId); }
    catch (e) { return {success:false, message:e.message}; }
  }
  var oldFields = existing ? existing.fields || {} : {};
  if (d.rackLevel === undefined && rack && rack === String(parseFirestoreValue_(oldFields.Rack_no) || "").trim()) {
    level = String(parseFirestoreValue_(oldFields.Rack_Level) || "");
  }
  // An unchanged legacy rack may remain unspecified; new or changed racks require a level.
  var legacyRack = existing && !parseFirestoreValue_(oldFields.Rack_Level) &&
    String(parseFirestoreValue_(oldFields.Rack_no) || "").trim() === rack;
  if (rack && !level && !legacyRack) return {success:false, message:"กรุณาเลือกระดับแร็ค 1–5"};
  var dataObject = {
    Area    : area,
    Build   : String(d.build   || ""),
    Floor   : String(d.floor   || ""),
    Rack_no : rack,
    Rack_Level : level,
    Note    : String(d.note    || ""),
    Car_ID  : String(d.carId === undefined ? parseFirestoreValue_(oldFields.Car_ID) || "" : d.carId),
    Status  : String(d.status || parseFirestoreValue_(oldFields.Status) || "Active")
  };
  // Preserve the existing Area uniqueness policy; rack levels do not relax duplicate checks.
  return saveMasterData_("Master_Zones", "Z", d.docId || null, dataObject, area,
    existing ? {updateTime:existing.updateTime} : null);
}

function getZoneById_(docId) {
  try {
    var url = "https://firestore.googleapis.com/v1/projects/" + PROJECT_ID
            + "/databases/(default)/documents/Master_Zones/" + docId;
    var res = UrlFetchApp.fetch(url, {
      method: "get",
      headers: getAuthHeader_(),
      muteHttpExceptions: true
    });
    if (res.getResponseCode() === 200) {
      var doc = JSON.parse(res.getContentText());
      var f   = doc.fields || {};
      return {
        id      : docId,
        Area    : parseFirestoreValue_(f.Area)    || "",
        Build   : parseFirestoreValue_(f.Build)   || "",
        Floor   : parseFirestoreValue_(f.Floor)   || "",
        Rack_no : parseFirestoreValue_(f.Rack_no) || "",
        Rack_Level : parseFirestoreValue_(f.Rack_Level) || "",
        Note    : parseFirestoreValue_(f.Note)    || "",
        Car_ID  : parseFirestoreValue_(f.Car_ID)  || "",
        Status  : parseFirestoreValue_(f.Status)  || ""
      };
    }
  } catch (e) {
    console.error("getZoneById error:", e);
  }
  return null;
}

function getZonesFull_() {
  var list = [];
  try {
    var docs = fetchCollectionDocsCached_("Master_Zones");
    docs.forEach(function(doc) {
      var f = doc.fields || {};
      list.push({
        id      : doc.id,
        Area    : parseFirestoreValue_(f.Area)    || "",
        Build   : parseFirestoreValue_(f.Build)   || "",
        Floor   : parseFirestoreValue_(f.Floor)   || "",
        Rack_no : parseFirestoreValue_(f.Rack_no) || "",
        Rack_Level : parseFirestoreValue_(f.Rack_Level) || "",
        Note    : parseFirestoreValue_(f.Note)    || "",
        Car_ID  : parseFirestoreValue_(f.Car_ID)  || "",
        Status  : parseFirestoreValue_(f.Status)  || ""
      });
    });
  } catch (e) { console.error("getZonesFull_ read failed", e); throw e; }
  return list;
}

function deleteZone_(docId) { return deleteFirestoreDocument_("Master_Zones", docId); }

// ==========================================
// 18. Master — Cars
// ==========================================
function saveCar_(d) {
  var dataObject = {
    _expectedUpdateTime:d.expectedUpdateTime||"",
    Brand    : String(d.brand   || ""),
    Type_Car : String(d.typeCar || ""),
    Model    : String(d.model   || ""),
    Year     : String(d.year    || ""),
    Model_Code:String(d.modelCode||""),Note:String(d.note||"")
  };
  if(d.docId){
    try{var existing=readExistingDocument_('Master_Cars',d.docId);if(d.modelCode===undefined)delete dataObject.Model_Code;if(d.note===undefined)delete dataObject.Note;}
    catch(e){return {success:false,message:e.message};}
  }
  if(dataObject.Model_Code){try{if(hasNormalizedDuplicate_('Master_Cars','Model_Code',dataObject.Model_Code,d.docId))return {success:false,message:'รหัสรุ่นนี้มีอยู่แล้ว'};}catch(e){return {success:false,message:'ตรวจสอบข้อมูลซ้ำไม่สำเร็จ'};}}
  return saveMasterData_("Master_Cars", "CAR", d.docId || null, dataObject, null);
}

function getCarsFull_() {
  var list = [];
  try {
    var docs = fetchCollectionDocsCached_("Master_Cars");
    docs.forEach(function(doc) {
      var f = doc.fields || {};
      list.push({
        id       : doc.id,
        updateTime:doc.updateTime||"",
        Model_Code:parseFirestoreValue_(f.Model_Code)||"",
        Note:parseFirestoreValue_(f.Note)||"",
        Brand    : parseFirestoreValue_(f.Brand)    || "",
        Type_Car : parseFirestoreValue_(f.Type_Car) || "",
        Model    : parseFirestoreValue_(f.Model)    || "",
        Year     : parseFirestoreValue_(f.Year)     || ""
      });
    });
  } catch (e) { console.error("getCarsFull_ read failed", e); throw e; }
  return list;
}

function deleteCar_(docId) { return deleteFirestoreDocument_("Master_Cars", docId); }

// ==========================================
// 19. Include HTML
// ==========================================
function include_(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

// ==========================================
// 19b. ★ ระบบสำรองข้อมูล (Backup / Restore)
// ==========================================
var BACKUP_FOLDER_NAME  = "SYY Shop - Backups";
var BACKUP_FOLDER_ID    = "1QqJRj1vet9nkcAn8-bfKDStnhXKGQqWk";
var BACKUP_KEEP_COUNT   = 4;
var BACKUP_COLLECTIONS  = [
  "Master_Brands", "Master_Categories", "Master_Vendors", "Master_Customers",
  "Master_Zones", "Master_Cars", "Master_Products", "Master_Tax_Invoice", "Purchase_Orders",
  "Quotations", "Stock_Movements", "Product_Images", "Master_Users",
  "Doc_Running_Numbers", "Doc_No_Reservations", "Meta_Counters", "Activity_Log"
];

// ==========================================
// 20. ทดสอบการเชื่อมต่อ
// ==========================================
// ==========================================
// 21. Migrate ข้อมูลเก่า Car_ID เดี่ยว → Car_IDs array
// ==========================================
function migrateCarIdToCarIds_() {
  try {
    var url = "https://firestore.googleapis.com/v1/projects/" + PROJECT_ID
            + "/databases/(default)/documents/Master_Products?pageSize=300";
    var res = UrlFetchApp.fetch(url, {
      method: "get",
      headers: getAuthHeader_(),
      muteHttpExceptions: true
    });
    if (res.getResponseCode() !== 200) {
      Logger.log("Fetch failed: " + res.getResponseCode());
      return;
    }
    var json = JSON.parse(res.getContentText());
    var count = 0;
    (json.documents || []).forEach(function(doc) {
      var id = doc.name.split('/').pop();
      var f  = doc.fields || {};

      if (f.Car_IDs) return;

      var legacyCarId = parseFirestoreValue_(f.Car_ID);
      if (!legacyCarId) return;

      var patchUrl = "https://firestore.googleapis.com/v1/projects/" + PROJECT_ID
                    + "/databases/(default)/documents/Master_Products/" + id
                    + "?updateMask.fieldPaths=Car_IDs";
      var payload = {
        fields: {
          Car_IDs: { arrayValue: { values: [{ stringValue: legacyCarId }] } }
        }
      };
      UrlFetchApp.fetch(patchUrl, {
        method: "patch",
        headers: getAuthHeader_(),
        payload: JSON.stringify(payload),
        muteHttpExceptions: true
      });
      count++;
    });
    Logger.log("Migrated " + count + " products from Car_ID to Car_IDs");
  } catch (e) {
    console.error("migrateCarIdToCarIds error:", e);
  }
}

// ─────────────────────────────────────────────────────────────
// 23.9 API Gateway
// ─────────────────────────────────────────────────────────────
var API_REGISTRY = {
  // ── อ่านข้อมูล: viewer ขึ้นไป ──
  getProductById           : "viewer",
  getProductCatalogPage    : "viewer",
  getProductCatalogFacets  : "viewer",
  getProductImageBatch     : "viewer",
  getProductImageCatalog   : "viewer",
  getAllProducts           : "viewer",
  getAllMasterDropdowns    : "viewer",
  getBrands                : "viewer",
  getCategories            : "viewer",
  getVendorsFull           : "viewer",
  getCustomersFull         : "viewer",
  getZonesFull             : "viewer",
  getCarsFull              : "viewer",
  getPurchaseOrderPageData : "viewer",
  getTaxInvoicePageData    : "viewer",
  getTaxInvoiceListData    : "viewer",
  getQuotationPageData     : "viewer",
  getQuotationListData     : "viewer",

  // ── เพิ่ม/แก้ไข: staff ขึ้นไป ──
  saveBrand                : "staff",
  saveCategory             : "staff",
  saveVendor               : "staff",
  saveCustomer             : "staff",
  saveZone                 : "staff",
  saveCar                  : "staff",
  saveProduct              : "staff",
  uploadProductImage       : "staff",
  deleteProductImage       : "staff",
  setPrimaryProductImage   : "staff",
  moveProductImage         : "staff",
  commitProductImageDraft  : "staff",
  generateProductBarcode   : "staff",
  // Existing master templates use this name. Dispatch through the typed adapter.
  saveMasterData           : "staff",
  savePurchaseOrder        : "staff",
  receiveGoods             : "staff",
  updatePurchaseOrderStatus: "staff",
  issueStock               : "staff",
  getStockMovements        : "viewer",
  getStockMovementPage        : "viewer",
  getStockMovementDetail   : "staff",
  getStockIssueCorrectionHistory: "staff",
  getStockIssueCorrectionPreview: "admin",
  correctStockIssue: "admin",
  getDashboardBootstrap    : "viewer",
  getDashboardDelta        : "viewer",

  // ── ใบกำกับภาษี / ใบเสนอราคา — สร้าง/แก้ไขให้ viewer ทำได้ (ข้อยกเว้นเฉพาะ เซลส์ต้องออกเอกสารได้เอง)
  //   แต่การ "ลบ" เอกสารต้อง admin เหมือน delete ตัวอื่นทุกตัวในระบบ — เดิมให้ viewer ลบได้ด้วย
  //   ซึ่งหลุดมาพร้อมกับข้อยกเว้นเรื่องสร้าง/แก้ไขโดยไม่ได้ตั้งใจ (ข้อมูลบัญชี/ภาษีสำคัญกว่าลบได้ง่ายๆ)
  saveTaxInvoice           : "viewer",
  deleteTaxInvoice         : "admin",
  saveQuotation            : "viewer",
  updateQuotationStatus    : "viewer",
  deleteQuotation          : "admin",
  markQuotationStockIssued : "staff",

  // ── ลบข้อมูล + งานระบบ: admin เท่านั้น ──
  deleteBrand              : "admin",
  deleteCategory           : "admin",
  deleteVendor             : "admin",
  deleteCustomer           : "admin",
  deleteZone               : "admin",
  deleteCar                : "admin",
  deleteProduct            : "admin",
  deletePurchaseOrder      : "admin",
  backupNow                : "admin",
  listBackupFiles          : "admin",
  getBackupOverview        : "admin",
  setupBackupSchedule      : "admin",
  getActivityLog           : "admin",

  // ── จัดการบัญชีผู้ใช้ (Master_Users) — admin เท่านั้น ──
  getAllUsers              : "admin",
  createUserAccount        : "admin",
  updateUserAccount        : "admin",
  resetUserPassword        : "admin",
  toggleUserStatus         : "admin",

  // ── จัดการบัญชีตัวเอง: viewer ขึ้นไป ──
  getPageTickets           : "viewer",
  getThaiAddressData       : "viewer",
  getHomeScreen            : "viewer",
  authGetMyProfile         : "viewer",
  authChangePassword       : "viewer",
  authLogout               : "viewer",

  // ── เปิด/ปิด TOTP — admin เท่านั้น ──
  authStartTotpSetup       : "admin",
  authConfirmTotpSetup     : "admin",
  authDisableTotp          : "admin"
};

var ROLE_RANK = { viewer: 1, staff: 2, admin: 3 };

// ★ FIX: apiGateway เดิม lookup ฟังก์ชันด้วย this[fnName] แล้ว fallback เป็น eval(fnName) —
//   ตอนนี้ปลอดภัยเพราะกรองด้วย API_REGISTRY ก่อนแล้ว แต่เป็น pattern เสี่ยง ถ้าวันหลังมีคนย้ายลำดับ
//   การเช็คจะกลายเป็นเรียกฟังก์ชันตามชื่อที่ผู้เรียกกำหนดได้ทันที — ใช้ map ตรงๆ แทน ไม่มี eval เลย
//   ต้องมีทุก key ตรงกับ API_REGISTRY เป๊ะ (ตรวจแล้วครบ 56 รายการตอนแก้ไขจุดนี้)
// Resolve handlers only after Apps Script has initialized every source file.
var API_FUNCTIONS;
function gatewayFunctions_(){
  if(API_FUNCTIONS)return API_FUNCTIONS;
  API_FUNCTIONS = {
  getProductById            : getProductById_,
  getProductCatalogPage     : getProductCatalogPage_,
  getProductCatalogFacets   : getProductCatalogFacets_,
  getProductImageBatch      : getProductImageBatch_,
  getProductImageCatalog    : getProductImageCatalog_,
  getAllProducts            : getAllProducts_,
  getAllMasterDropdowns     : getAllMasterDropdowns_,
  getBrands                 : getBrands_,
  getCategories             : getCategories_,
  getVendorsFull            : getVendorsFull_,
  getCustomersFull          : getCustomersFull_,
  getZonesFull              : getZonesFull_,
  getCarsFull               : getCarsFull_,
  getPurchaseOrderPageData  : getPurchaseOrderPageData_,
  getTaxInvoicePageData     : getTaxInvoicePageData_,
  getTaxInvoiceListData     : getTaxInvoiceListData_,
  getQuotationPageData      : getQuotationPageData_,
  getQuotationListData      : getQuotationListData_,
  saveBrand                 : saveBrand_,
  saveCategory              : saveCategory_,
  saveVendor                : saveVendor_,
  saveCustomer              : saveCustomer_,
  saveZone                  : saveZone_,
  saveCar                   : saveCar_,
  saveProduct               : saveProduct_,
  uploadProductImage        : uploadProductImage_,
  deleteProductImage        : deleteProductImage_,
  setPrimaryProductImage    : setPrimaryProductImage_,
  moveProductImage          : moveProductImage_,
  commitProductImageDraft   : commitProductImageDraft_,
  generateProductBarcode    : generateProductBarcode_,
  saveMasterData            : saveLegacyCatalogLabel_,
  savePurchaseOrder         : savePurchaseOrder_,
  receiveGoods              : receiveGoods_,
  updatePurchaseOrderStatus : updatePurchaseOrderStatus_,
  issueStock                : issueStockFromClient_,
  getStockMovements         : getStockMovements_,
  getStockMovementPage      : getStockMovementPage_,
  getStockMovementDetail    : getStockMovementDetail_,
  getStockIssueCorrectionHistory: getStockIssueCorrectionHistory_,
  getStockIssueCorrectionPreview: getStockIssueCorrectionPreview_,
  correctStockIssue: correctStockIssue_,
  getDashboardBootstrap     : getDashboardBootstrap_,
  getDashboardDelta         : getDashboardDelta_,
  saveTaxInvoice            : saveTaxInvoice_,
  deleteTaxInvoice          : deleteTaxInvoice_,
  saveQuotation             : saveQuotation_,
  updateQuotationStatus     : updateQuotationStatus_,
  deleteQuotation           : deleteQuotation_,
  markQuotationStockIssued  : markQuotationStockIssued_,
  deleteBrand               : deleteBrand_,
  deleteCategory            : deleteCategory_,
  deleteVendor              : deleteVendor_,
  deleteCustomer            : deleteCustomer_,
  deleteZone                : deleteZone_,
  deleteCar                 : deleteCar_,
  deleteProduct             : deleteProduct_,
  deletePurchaseOrder       : deletePurchaseOrder_,
  backupNow                 : backupNow_,
  listBackupFiles           : listBackupFiles_,
  getBackupOverview         : getBackupOverview_,
  setupBackupSchedule       : setupBackupSchedule_,
  getActivityLog            : getActivityLog_,
  getAllUsers               : getAllUsers_,
  createUserAccount         : createUserAccount_,
  updateUserAccount         : updateUserAccount_,
  resetUserPassword         : resetUserPassword_,
  toggleUserStatus          : toggleUserStatus_,
  getPageTickets            : getPageTickets_,
  getThaiAddressData        : getThaiAddressData_,
  getHomeScreen             : getHomeScreen_,
  authGetMyProfile          : authGetMyProfile_,
  authChangePassword        : authChangePassword_,
  authLogout                : authLogout_,
  authStartTotpSetup        : authStartTotpSetup_,
  authConfirmTotpSetup      : authConfirmTotpSetup_,
  authDisableTotp           : authDisableTotp_
  };
  return API_FUNCTIONS;
}

var SAVE_MASTER_ALLOWED = ["Master_Brands", "Master_Categories"];

var ACTIVITY_LOG_COLLECTION = "Activity_Log";
var ACTIVITY_LOG_KEEP_MONTHS = 6;

var ACTIVITY_ACTIONS = {
  saveBrand                 : { action: "save",   label: "บันทึกแบรนด์" },
  saveCategory               : { action: "save",   label: "บันทึกหมวดหมู่" },
  saveVendor                 : { action: "save",   label: "บันทึกผู้จัดจำหน่าย" },
  saveCustomer                : { action: "save",   label: "บันทึกลูกค้า" },
  saveZone                    : { action: "save",   label: "บันทึกโซนจัดเก็บ" },
  saveCar                     : { action: "save",   label: "บันทึกข้อมูลรถ" },
  saveProduct                 : { action: "save",   label: "บันทึกสินค้า" },
  uploadProductImage          : { action: "update", label: "อัปโหลดรูปสินค้า" },
  deleteProductImage          : { action: "delete", label: "ลบรูปสินค้า" },
  setPrimaryProductImage      : { action: "update", label: "ตั้งรูปสินค้าหลัก" },
  commitProductImageDraft     : { action: "update", label: "บันทึกรูปสินค้า" },
  generateProductBarcode      : { action: "update", label: "สร้างบาร์โค้ดสินค้า" },
  savePurchaseOrder           : { action: "save",   label: "บันทึกใบสั่งซื้อ" },
  saveTaxInvoice               : { action: "save",   label: "บันทึกใบกำกับภาษี" },
  saveQuotation                : { action: "save",   label: "บันทึกใบเสนอราคา" },
  saveMasterData               : { action: "save",   label: "บันทึกข้อมูล" },
  receiveGoods                 : { action: "update", label: "รับสินค้าเข้าสต็อก" },
  updatePurchaseOrderStatus    : { action: "update", label: "เปลี่ยนสถานะใบสั่งซื้อ" },
  updateQuotationStatus        : { action: "update", label: "เปลี่ยนสถานะใบเสนอราคา" },
  markQuotationStockIssued     : { action: "update", label: "ตัดสต๊อกจากใบเสนอราคา" },
  issueStock                   : { action: "update", label: "ตัดสต๊อกสินค้า" },
  deleteBrand                  : { action: "delete", label: "ลบแบรนด์" },
  deleteCategory                : { action: "delete", label: "ลบหมวดหมู่" },
  deleteVendor                  : { action: "delete", label: "ลบผู้จัดจำหน่าย" },
  deleteCustomer                 : { action: "delete", label: "ลบลูกค้า" },
  deleteZone                     : { action: "delete", label: "ลบโซนจัดเก็บ" },
  deleteCar                      : { action: "delete", label: "ลบข้อมูลรถ" },
  deleteProduct                   : { action: "delete", label: "ลบสินค้า" },
  deletePurchaseOrder              : { action: "delete", label: "ลบใบสั่งซื้อ" },
  deleteTaxInvoice                  : { action: "delete", label: "ลบใบกำกับภาษี" },
  deleteQuotation                    : { action: "delete", label: "ลบใบเสนอราคา" }
};

function guessDocId_(fnName, args, result) {
  try {
    if (fnName==='issueStock' && result && result.billNo) return String(result.billNo);
    if (result && result.id) return String(result.id);
    if (fnName.indexOf("delete") === 0 && args && args[0]) return String(args[0]);
    if (args && args[0] && typeof args[0] === "object" && args[0].docId) return String(args[0].docId);
  } catch (e) {}
  return "";
}

function logActivity_(username, fnName, args, result) {
  try {
    var meta = ACTIVITY_ACTIONS[fnName];
    if (!meta) return;

    var docId = guessDocId_(fnName, args, result);
    var success = !result || result.success !== false;

    var dataObject = {
      Username  : username,
      Action    : meta.action,
      Function  : fnName,
      Label     : fnName==='issueStock' && success && result && result.businessDate ? 'ตัดสต๊อกย้อนหลัง · '+result.businessDate : meta.label,
      DocId     : docId,
      Success   : success ? "true" : "false",
      Timestamp : new Date().toISOString()
    };

    var payload = { fields: mapToFirestoreFields_(dataObject) };
    UrlFetchApp.fetch(
      "https://firestore.googleapis.com/v1/projects/" + PROJECT_ID + "/databases/(default)/documents/" + ACTIVITY_LOG_COLLECTION,
      { method: "post", headers: getAuthHeader_(), payload: JSON.stringify(payload), muteHttpExceptions: true }
    );
  } catch (e) {
    console.error("logActivity_ error:", e);
  }
}

// Optional transport metadata preserves the legacy API result shape. Versions
// use existing Script Properties only; no Firestore revision documents/writes.
function clientReadScopes_(name,args){
  var masters=['Master_Brands','Master_Categories','Master_Vendors','Master_Zones','Master_Cars'];
  var catalog=['Master_Products'].concat(masters),images=catalog.concat(['Product_Images']);
  var scopes={getBrands:['Master_Brands'],getCategories:['Master_Categories'],getVendorsFull:['Master_Vendors'],getZonesFull:['Master_Zones'],getCarsFull:['Master_Cars'],getCustomersFull:['Master_Customers'],
    getAllMasterDropdowns:masters,getAllProducts:images,getProductCatalogPage:images,getProductCatalogFacets:catalog,getProductImageBatch:['Product_Images'],getProductImageCatalog:['Product_Images'],
    getDashboardBootstrap:catalog.concat(['Stock_Movements','Purchase_Orders']),
    getStockMovementPage:catalog.concat(['Stock_Movements','Purchase_Orders']),getStockMovements:catalog.concat(['Stock_Movements','Purchase_Orders']),getStockMovementDetail:catalog.concat(['Stock_Movements','Purchase_Orders']),
    getPurchaseOrderPageData:images.concat(['Purchase_Orders']),getQuotationPageData:images.concat(['Master_Customers','Quotations']),getQuotationListData:['Quotations'],
    getTaxInvoicePageData:images.concat(['Master_Customers','Master_Tax_Invoice']),getTaxInvoiceListData:['Master_Tax_Invoice']};
  var result=scopes[name]||null,o=args&&args[0];if(result&&['getAllProducts','getProductCatalogPage'].indexOf(name)>=0&&o&&(o.compact||o.includeImages===false))result=result.filter(function(x){return x!=='Product_Images';});
  if(['getQuotationPageData','getTaxInvoicePageData'].indexOf(name)>=0){o=args&&args[1]||{};validateDocumentSections_(o);if(o.deferSections)result=[name==='getQuotationPageData'?'Quotations':'Master_Tax_Invoice'];else if(o.editorOnly)result=(o.compactCatalog?catalog:images).concat(['Master_Customers']);else if(o.compactCatalog)result=result.filter(function(x){return x!=='Product_Images';});}
  if(name==='getPurchaseOrderPageData'&&o&&o.section)result=o.section==='prices'?['Purchase_Orders','Stock_Movements']:o.section==='history'?['Purchase_Orders','Master_Vendors']:catalog.concat(['Purchase_Orders']);return result;
}
function clientReadVersion_(scopes){
  var keys=scopes.map(function(name){return collectionCacheBaseKey_(name)+'__disabled';}),disabled=CacheService.getScriptCache().getAll(keys);
  if(keys.some(function(key){return disabled[key];}))throw new Error('Cache bypass');
  var props=PropertiesService.getScriptProperties().getProperties();
  return (scopes.indexOf('Stock_Movements')>=0?'stock-business-day-v1|':'')+
    (scopes.indexOf('Quotations')>=0?'stock-correction-v1|':'')+
    (scopes.indexOf('Quotations')>=0||scopes.indexOf('Master_Tax_Invoice')>=0?'document-versions-v1|':'')+
    scopes.map(function(name){return props['cache_gen_'+name]||'0';}).join('|');
}
function clientReadExpiry_(scopes,maxAge){
  var expiry=Date.now()+maxAge;
  try{var keys=scopes.filter(function(s){return CACHEABLE_COLLECTIONS.indexOf(s)>=0;}).map(function(s){return collectionCacheBaseKey_(s)+'__manifest';}),values=CacheService.getScriptCache().getAll(keys);
    keys.forEach(function(k){if(values[k]){var m=JSON.parse(values[k]);if(Number.isFinite(m.expiresAt))expiry=Math.min(expiry,m.expiresAt);}});return expiry;
  }catch(ignored){return Date.now();}
}
function clientConditionalCursorAllowed_(name,args){
  var o=args[0];if(!o||!o.cursor)return !args.some(function(x){return x&&typeof x==='object'&&x.cursor;});
  if(args.length!==1||['getAllProducts','getProductCatalogPage'].indexOf(name)<0||name==='getAllProducts'&&!o.paged||o.cursorMode!==true)return false;
  var spec=productCatalogSpec_(o);if(spec.search||Object.keys(spec.filters).length||spec.sortCol&&spec.sortCol!=='productCode')return false;
  productBrowseContext_(o,spec,o.pageSize==null?50:Number(o.pageSize),o.page==null?1:Number(o.page));return true;
}
function apiGateway(token, fnName, args, userAgent, clientCache) {
  var suppliedTrace=clientCache&&clientCache.traceId;
  var traceId=typeof suppliedTrace==='string'&&/^[a-z0-9-]{8,64}$/i.test(suppliedTrace)?suppliedTrace:'';
  function readTimings(operationMs){
    return Object.assign({authMs:authMs,operationMs:operationMs,serverMs:Date.now()-timingStarted},
      executionReadContext_.dashboardHttp||{},traceId?{traceId:traceId}:{});
  }
  try {
    var timingStarted=Date.now(),session = getSession_(token, userAgent, true),authMs=Date.now()-timingStarted;
    if (!session) {
      return { __authError: true, success: false, message: "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่" };
    }

    if (typeof fnName !== "string" || !Object.prototype.hasOwnProperty.call(API_REGISTRY, fnName) ||
        !Object.prototype.hasOwnProperty.call(gatewayFunctions_(), fnName)) {
      console.error("apiGateway: พยายามเรียกฟังก์ชันที่ไม่อนุญาต:", fnName, "โดย", session.username);
      return { success: false, message: "ไม่อนุญาตให้เรียกใช้งานฟังก์ชันนี้" };
    }

    var required = API_REGISTRY[fnName];
    var userRank = Object.prototype.hasOwnProperty.call(ROLE_RANK, session.role) ? ROLE_RANK[session.role] : 0;
    var needRank = Object.prototype.hasOwnProperty.call(ROLE_RANK, required) ? ROLE_RANK[required] : 99;
    if (userRank < needRank) {
      return { success: false, message: "สิทธิ์ของคุณไม่เพียงพอสำหรับการทำรายการนี้" };
    }

    if (!allowReadRequest_(fnName,session.username)) return readRequestFailure_();

    if (args != null && !Array.isArray(args)) {
      return { success: false, message: "รูปแบบข้อมูลคำขอไม่ถูกต้อง" };
    }
    var a = args || [];
    if (fnName === "saveQuotation" || fnName === "saveTaxInvoice") {
      var documentInput = a[0] || {};
      if (documentInput.docId) {
        if (!validDocumentId_(documentInput.docId) || typeof documentInput.expectedUpdateTime !== "string" ||
            !documentInput.expectedUpdateTime || documentInput.expectedUpdateTime.length > 100) return documentEditConflict_();
      } else if (typeof documentInput.requestId !== "string" || !/^[A-Za-z0-9-]{8,80}$/.test(documentInput.requestId)) {
        return {success:false, message:"กรุณารีเฟรชหน้าเพื่อส่งรายการพร้อมรหัสคำขอ"};
      }
    }
    if (fnName === "updateQuotationStatus" && (!validDocumentId_(a[0]) || typeof a[2] !== "string" || !a[2] || a[2].length > 100))
      return documentEditConflict_();
    // Completing bills may include lines outside the recent-history window.
    // Keep the same staff boundary as the existing full-detail endpoint.
    if(fnName==='getStockMovementPage'&&a[0]&&a[0].billMode===true&&userRank<ROLE_RANK.staff)
      return {success:false,message:'สิทธิ์ของคุณไม่เพียงพอสำหรับดูรายละเอียดทั้งบิล'};

    if (fnName === "saveMasterData" && SAVE_MASTER_ALLOWED.indexOf(a[0]) === -1) {
      return { success: false, message: "ไม่อนุญาตให้บันทึกข้อมูลลงชุดข้อมูลนี้" };
    }

    var identityPositions = {resetUserPassword:1, toggleUserStatus:2, updateUserAccount:4,
      issueStock:1, receiveGoods:1, saveQuotation:1, saveTaxInvoice:1, savePurchaseOrder:1, markQuotationStockIssued:2,
      getStockIssueCorrectionPreview:1,correctStockIssue:1};
    a = a.slice();
    if (Object.prototype.hasOwnProperty.call(identityPositions, fnName)) {
      var identityIndex = identityPositions[fnName];
      if (a.length > identityIndex) return {success:false, message:"คำขอมีข้อมูลผู้ทำรายการที่ไม่อนุญาต"};
      a[identityIndex] = session.username;
    }
    if (["authGetMyProfile","authChangePassword","authLogout","authStartTotpSetup","authConfirmTotpSetup","authDisableTotp"].indexOf(fnName) >= 0) a[0] = token;
    validatedGatewaySession_ = {token:token, session:session};

    var fn = gatewayFunctions_()[fnName];
    if (typeof fn !== "function") {
      console.error("apiGateway: ไม่พบฟังก์ชันจริงสำหรับ", fnName, "(อยู่ใน API_REGISTRY แต่ไม่มีใน API_FUNCTIONS — ตรวจ Code.gs)");
      return { success: false, message: "เกิดข้อผิดพลาดภายในระบบ กรุณาแจ้งผู้ดูแลระบบ" };
    }
    var cacheScopes=clientCache&&clientCache.protocol===1?clientReadScopes_(fnName,a):null,cacheVersion=null;
    var authoritative=!!(cacheScopes&&clientCache.refresh===true),manual=!!(cacheScopes&&clientCache.manual===true&&!authoritative);
    if(authoritative){
      if(a.some(function(x){return x&&typeof x==='object'&&x.cursor;}))return {success:false,message:'กรุณาเริ่มรีเฟรชจากหน้าแรก เพื่อไม่เปลี่ยน snapshot ระหว่างแบ่งหน้า'};
      if(!allowReadRequest_('authoritativeRefresh',session.username))return readRequestFailure_();
      if(cacheScopes.map(function(scope){return clearCollectionCache_(scope);}).some(function(ok){return !ok;}))return {success:false,message:'ยังรีเฟรช Cache จากฐานข้อมูลไม่ได้ กรุณาลองใหม่ ข้อมูลเดิมยังอยู่'};
    }
    executionReadContext_={collections:Object.create(null),catalog:null,refreshScopes:authoritative?cacheScopes:[]};
    if(cacheScopes)try{cacheVersion=clientReadVersion_(cacheScopes);}catch(ignored){}
    // Authorization and signed browse-cursor validation precede conditional
    // reuse. Export/document cursors and forced reads keep their ordinary path.
    var force=authoritative||a.some(function(x){return x&&typeof x==='object'&&x.force;})||a.some(function(x){return x&&typeof x==='object'&&x.cursor;})&&!clientConditionalCursorAllowed_(fnName,a);
    var maxClientAge=cacheScopes&&cacheScopes.every(function(x){return ['Master_Brands','Master_Categories','Master_Vendors','Master_Zones','Master_Cars','Master_Customers'].indexOf(x)>=0;})?300000:120000;
    var dataExpiry=cacheScopes?clientReadExpiry_(cacheScopes,maxClientAge):0;
    if(cacheVersion!==null&&!force&&dataExpiry>Date.now()&&(!manual||Number.isFinite(clientCache.expiresAt)&&clientCache.expiresAt>Date.now())&&clientCache.version===cacheVersion&&Number.isFinite(clientCache.loadedAt)&&clientCache.loadedAt<=Date.now()&&Date.now()-clientCache.loadedAt<maxClientAge){
      return {__syyCache:1,notModified:true,version:cacheVersion,scopes:cacheScopes,expiresAt:dataExpiry,timings:readTimings(0)};
    }
    var referenceOperations=['saveProduct','saveBrand','saveCategory','saveVendor','saveCustomer','saveZone','saveCar','saveMasterData','savePurchaseOrder','saveQuotation',
      'deleteProduct','deleteBrand','deleteCategory','deleteVendor','deleteCustomer','deleteZone','deleteCar','deletePurchaseOrder'];
    var operationStarted=Date.now(),result = referenceOperations.indexOf(fnName)>=0 ? withReferenceMutationLock_(function(){return fn.apply(null,a);}) : fn.apply(null,a),operationMs=Date.now()-operationStarted;

    logActivity_(session.username, fnName, a, result);

    if(cacheVersion!==null&&!(result&&result.success===false))try{
      if(clientReadVersion_(cacheScopes)===cacheVersion){var responseExpiry=clientReadExpiry_(cacheScopes,maxClientAge);if(result&&result.cursorMode===true&&Number.isFinite(result.cacheExpiresAt))responseExpiry=Math.min(responseExpiry,result.cacheExpiresAt);return {__syyCache:1,data:result,version:cacheVersion,scopes:cacheScopes,expiresAt:responseExpiry,timings:readTimings(operationMs)};}
    }catch(ignored){}
    return result;

  } catch (e) {
    // Logs contain only an allowlisted operation and technical timing/code.
    console.error('apiGateway failed',JSON.stringify({operation:Object.prototype.hasOwnProperty.call(API_REGISTRY,fnName)?fnName:'invalid',code:e.code||'REQUEST_FAILED',authMs:Number.isFinite(authMs)?authMs:Date.now()-timingStarted,serverMs:Date.now()-timingStarted,traceId:traceId||undefined}));
    return readFailureResponse_(e);
  } finally { validatedGatewaySession_ = null; executionReadContext_ = null; }
}

// Server-side cost protection for authenticated read routes. It adds no DB writes
// and never rate-limits stock commits, permissions checks, or document saves.
var lastReadRequestFailure_ = null;
function readFailureResponse_(error){
 var code=error&&['AUTH_UNAVAILABLE','CACHE_BUILDING'].indexOf(error.code)>=0?error.code:'REQUEST_FAILED',retryable=code!=='REQUEST_FAILED';
 return {success:false,code:code,retryable:retryable,retryAfterMs:retryable?2000:0,message:retryable?error.message:friendlyErrorMessage_(error),restartPage:!!(error&&error.restartPage===true)};
}
function readRequestFailure_(){return Object.assign({},lastReadRequestFailure_||{success:false,code:'READ_BUSY',retryable:true,retryAfterMs:1000,message:'ระบบกำลังให้บริการคำขออื่น กรุณาลองอีกครั้ง'});}
function allowReadRequest_(name,username){
 lastReadRequestFailure_=null;
  var limits={authoritativeRefresh:3,getProductById:120,getProductCatalogPage:120,getProductCatalogFacets:120,getProductImageBatch:120,getProductImageCatalog:12,getDashboardBootstrap:30,getDashboardDelta:120,getStockMovementPage:120,getStockMovements:60,getStockMovementDetail:120,getStockIssueCorrectionHistory:60,getStockIssueCorrectionPreview:30,getPurchaseOrderPageData:120,getAllProducts:60};
 if(!limits[name])return true;
 var key='read_rate_'+readCacheKey_(name+':'+username),lock=LockService.getScriptLock();
 lastReadRequestFailure_={success:false,code:'READ_BUSY',retryable:true,retryAfterMs:1000,message:'ระบบกำลังให้บริการคำขออื่น กรุณาลองอีกครั้ง'};
 if(!lock.tryLock(250))return false;
 try{var props=PropertiesService.getScriptProperties(),raw=props.getProperty(key),state=raw?JSON.parse(raw):null,now=Date.now();
  if(!state||now-state.start>=60000||now<state.start)state={start:now,count:0};
  if(state.count>=limits[name]){lastReadRequestFailure_={success:false,code:'READ_LIMITED',readLimited:true,retryable:true,retryAfterMs:Math.max(1000,60000-(now-state.start)),message:name==='authoritativeRefresh'?'รีเฟรชจากฐานข้อมูลได้ไม่เกิน 3 ครั้งต่อนาที กรุณารอแล้วลองใหม่ ข้อมูลเดิมยังอยู่':'เรียกข้อมูลถี่เกินไป กรุณารอสักครู่แล้วลองใหม่'};return false;}
  state.count++;props.setProperty(key,JSON.stringify(state));lastReadRequestFailure_=null;return true;
 }catch(e){return false;}finally{lock.releaseLock();}
}

// ★ แปลง exception ดิบ (มักเป็นภาษาอังกฤษเทคนิค) ให้เป็นข้อความไทยที่พนักงานอ่านแล้วรู้ว่าควรทำอะไรต่อ
//   ใช้เฉพาะตอนเกิด exception จริง (เช่น เน็ตหลุด/โควตาเต็ม) — error ที่ฟังก์ชันตรวจสอบเองแล้วคืน
//   {success:false, message:...} อยู่แล้ว (เช่น ข้อมูลซ้ำ/กรอกไม่ครบ) ไม่ผ่านจุดนี้ ยังคงข้อความเดิม
function friendlyErrorMessage_(e) {
  var raw = String((e && e.message) || e || "");
  if (/timeout|timed out/i.test(raw)) {
    return "การเชื่อมต่อช้าเกินไป กรุณาลองใหม่อีกครั้ง";
  }
  if (/too many times|rate limit|quota|RESOURCE_EXHAUSTED/i.test(raw)) {
    return "ระบบถูกเรียกใช้งานถี่เกินไปในขณะนี้ กรุณารอสักครู่แล้วลองใหม่";
  }
  if (/dns error|address unavailable|network|ENOTFOUND|unreachable/i.test(raw)) {
    return "การเชื่อมต่ออินเทอร์เน็ตขัดข้อง กรุณาตรวจสอบสัญญาณแล้วลองใหม่";
  }
  if (/unexpected token|is not valid json|SyntaxError/i.test(raw)) {
    return "ข้อมูลที่ได้รับจากเซิร์ฟเวอร์ผิดปกติ กรุณาลองใหม่ หากยังไม่หายให้แจ้งผู้ดูแลระบบ";
  }
  return "เกิดข้อผิดพลาดที่ไม่คาดคิด กรุณาลองใหม่อีกครั้ง หากยังไม่หายให้แจ้งผู้ดูแลระบบ (" + raw + ")";
}

// ★ FIX (โควตา Firestore Reads): เดิมสแกน Activity_Log ทั้ง collection (โตทุกวันไม่มีสิ้นสุด เพราะ
//   logActivity_ เขียนทุกครั้งที่มีคนทำรายการ) แล้วค่อย sort+slice เอาแค่ล่าสุด N รายการฝั่ง JS —
//   เปลี่ยนเป็น runQuery + orderBy + limit ให้ Firestore เป็นคนกรองให้เลย (pattern เดียวกับ
//   getStockMovements ที่ทำถูกอยู่แล้วในไฟล์นี้) อ่านแค่ N document แทนทั้งประวัติ
function getActivityLog_(limitCount) {
  var list = [];
  try {
    var n = Math.min(parseInt(limitCount, 10) || 200, 1000);
    var query = {
      structuredQuery: {
        from    : [{ collectionId: ACTIVITY_LOG_COLLECTION }],
        orderBy : [{ field: { fieldPath: "Timestamp" }, direction: "DESCENDING" }],
        limit   : n
      }
    };
    var url = "https://firestore.googleapis.com/v1/projects/" + PROJECT_ID + "/databases/(default)/documents:runQuery";
    var res = UrlFetchApp.fetch(url, {
      method: "post", headers: getAuthHeader_(), payload: JSON.stringify(query), muteHttpExceptions: true
    });
    if (res.getResponseCode() !== 200) throw new Error("โหลดข้อมูลไม่สำเร็จ (" + res.getResponseCode() + ")");
    if (res.getResponseCode() === 200) {
      (JSON.parse(res.getContentText()) || []).forEach(function (row) {
        if (!row.document) return;
        var f = row.document.fields || {};
        list.push({
          id        : row.document.name.split('/').pop(),
          username  : parseFirestoreValue_(f.Username)  || "",
          action    : parseFirestoreValue_(f.Action)    || "",
          label     : parseFirestoreValue_(f.Label)      || "",
          docId     : parseFirestoreValue_(f.DocId)      || "",
          success   : String(parseFirestoreValue_(f.Success) || "") === "true",
          timestamp : parseFirestoreValue_(f.Timestamp)  || ""
        });
      });
    } else {
      console.error("getActivityLog HTTP " + res.getResponseCode() + ": " + res.getContentText());
    }
  } catch (e) { console.error("getActivityLog_ read failed", e); throw e; }
  return list;
}

function cleanupOldActivityLogs_() {
  var deleted=0,cutoff=new Date();cutoff.setMonth(cutoff.getMonth()-ACTIVITY_LOG_KEEP_MONTHS);
  try {
    var deadline=Date.now()+240000;
    for(var batch=0;batch<20 && Date.now()<deadline;batch++){
      var query={structuredQuery:{from:[{collectionId:ACTIVITY_LOG_COLLECTION}],where:{fieldFilter:{field:{fieldPath:'Timestamp'},op:'LESS_THAN',value:{stringValue:cutoff.toISOString()}}},orderBy:[{field:{fieldPath:'Timestamp'},direction:'ASCENDING'}],limit:450}};
      var res=UrlFetchApp.fetch('https://firestore.googleapis.com/v1/projects/'+PROJECT_ID+'/databases/(default)/documents:runQuery',{method:'post',headers:getAuthHeader_(),payload:JSON.stringify(query),muteHttpExceptions:true});
      if(res.getResponseCode()!==200)throw new Error('อ่าน Log ที่หมดอายุไม่สำเร็จ');
      var docs=JSON.parse(res.getContentText()).filter(function(row){return row.document;}).map(function(row){return row.document;});
      if(!docs.length)return {success:true,deleted:deleted,hasMore:false};
      var result=fsCommit_(docs.map(function(doc){return {delete:doc.name,currentDocument:{updateTime:doc.updateTime}};}));
      if(!result.ok)throw new Error('ลบ Log ไม่สำเร็จ');deleted+=docs.length;
      if(docs.length<450)return {success:true,deleted:deleted,hasMore:false};
    }
    return {success:true,deleted:deleted,hasMore:true,message:'ยังมี Log เก่า งานรอบถัดไปจะดำเนินต่อ'};
  }catch(e){return {success:false,deleted:deleted,message:e.message};}
}

function setupActivityLogCleanupTrigger_() {
  var triggers = ScriptApp.getProjectTriggers();
  triggers.forEach(function (t) {
    var handler = t.getHandlerFunction();
    if (handler === "cleanupOldActivityLogs" || handler === "cleanupOldActivityLogs_") ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("cleanupOldActivityLogs_").timeBased().everyDays(1).atHour(3).create();
  return "ตั้งเวลาลบ Activity Log เก่ากว่า " + ACTIVITY_LOG_KEEP_MONTHS + " เดือนทุกวันเวลา 03:00 น. เรียบร้อยแล้ว";
}

// ★ FIX: เพิ่ม Password_Changed_At/Must_Change_Password ให้ admin คนแรกด้วย
//   เดิมไม่มี 2 field นี้เลย ทำให้บัญชี admin ตัวแรกไม่เคยถูกบังคับเปลี่ยนรหัสผ่าน
function setupFirstAdmin_() {
  if(!referenceMutationLocked_)return withReferenceMutationLock_(setupFirstAdmin_);
  var ADMIN_EMAIL='shopsyy01@gmail.com';
  try {
    var existingUsers=fetchAllPagesRaw_(AUTH_USERS_COLLECTION);if(!existingUsers.ok)return {success:false,message:'ตรวจสอบบัญชีเดิมไม่สำเร็จ'};
    if(existingUsers.docs.some(function(d){return normalizedDuplicateKey_(parseFirestoreValue_((d.fields||{}).Username))==='admin';}))return {success:false,message:'มีผู้ใช้ admin อยู่แล้ว ใช้ลืมรหัสผ่านเพื่อขอลิงก์ใหม่'};
    var salt=makeSalt_();
    var result=saveMasterData_(AUTH_USERS_COLLECTION,'U',null,{Username:'admin',Full_Name:'ผู้ดูแลระบบ',Email:ADMIN_EMAIL,
      Password_Hash:encodePasswordHash_(generateTempPassword_(),salt),Salt:salt,Role:'admin',Status:'Active',Totp_Enabled:'false',
      Totp_Secret_Enc:'',Recovery_Codes:'[]',Failed_Attempts:0,Locked_Until:'',Last_Login:'',Session_Version:Utilities.getUuid(),
      Password_Changed_At:'',Must_Change_Password:'true'},null);
    if(!result || !result.success)return {success:false,message:'สร้าง admin ไม่สำเร็จ'};
    var user=readAuthUser_(result.id),token=storePasswordResetToken_(user);
    var url=getWebAppUrl_()+'?page=login&mode=reset&rtoken='+encodeURIComponent(token);
    try {MailApp.sendEmail(ADMIN_EMAIL,'ตั้งรหัสผ่านผู้ดูแลระบบ — SYY Shop Control','Username: admin\nตั้งรหัสผ่านด้วยลิงก์นี้ภายใน '+RESET_TOKEN_MINUTES+' นาที\n'+url);}
    catch(mailError){return {success:true,emailSent:false,message:'สร้างบัญชีแล้ว แต่ส่งลิงก์ไม่สำเร็จ กรุณาใช้ลืมรหัสผ่าน'};}
    return {success:true,emailSent:true,message:'สร้าง admin และส่งลิงก์ตั้งรหัสผ่านแล้ว'};
  }catch(e){return {success:false,message:'สร้าง admin ไม่สำเร็จ กรุณาตรวจสอบสถานะก่อนลองใหม่'};}
}

// ★ FIX: เพิ่มเช็คห้ามซ้ำรหัสเดิม + อัปเดต Password_Changed_At/Must_Change_Password
//   เดิมไม่เคยอัปเดต 2 field นี้ ทำให้นาฬิกา 90 วันไม่เคยรีเซ็ตแม้ user เปลี่ยนรหัสเองสม่ำเสมอ
function authChangePassword_(token, oldPassword, newPassword) {
  var session = getSession_(token);
  if (!session) return { success: false, message: "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่" };

  if (!newPassword || String(newPassword).length < 8) {
    return { success: false, message: "รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร" };
  }

  var user = readAuthUser_(session.docId);
  if (!user) return { success: false, message: "ไม่พบบัญชีผู้ใช้" };

  if (!verifyStoredPassword_(oldPassword, user)) {
    return { success: false, message: "รหัสผ่านเดิมไม่ถูกต้อง" };
  }

  if (isSamePassword_(user, newPassword)) {
    return { success: false, message: "รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสผ่านเดิม กรุณาตั้งรหัสผ่านใหม่ที่แตกต่างออกไป" };
  }

  var newSalt = makeSalt_();
  var ok = updateUserFields_(user.docId, {
    Password_Hash        : encodePasswordHash_(newPassword, newSalt),
    Salt                 : newSalt,
    Password_Changed_At  : new Date().toISOString(),
    Must_Change_Password : "false"
  }, user.updateTime);

  return ok ? { success: true, requiresLogin:true, message: "เปลี่ยนรหัสผ่านสำเร็จ กรุณาเข้าสู่ระบบใหม่" }
            : { success: false, message: "บันทึกไม่สำเร็จ กรุณาลองใหม่" };
}

function authStartTotpSetup_(token) {
  var session = getSession_(token);
  if (!session) return { success: false, message: "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่" };

  var secret = generateTotpSecret_();
  CacheService.getScriptCache().put("totpsetup_" + token, secret, 600);

  var label  = encodeURIComponent("SYY Shop:" + session.username);
  var issuer = encodeURIComponent("SYY Shop Control");
  var uri = "otpauth://totp/" + label + "?secret=" + secret + "&issuer=" + issuer + "&algorithm=SHA1&digits=6&period=30";

  return { success: true, secret: secret, otpauthUri: uri };
}

function authConfirmTotpSetup_(token, otpCode) {
  var session = getSession_(token);
  if (!session) return { success: false, message: "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่" };

  var secret = CacheService.getScriptCache().get("totpsetup_" + token);
  if (!secret) return { success: false, message: "หมดเวลาตั้งค่า กรุณาเริ่มใหม่อีกครั้ง" };

  var otpStep = matchingTotpStep_(secret, otpCode);
  if (otpStep === null) {
    return { success: false, message: "รหัส OTP ไม่ถูกต้อง กรุณาตรวจสอบเวลาในเครื่องและลองใหม่" };
  }

  var user = findUserByUsername_(session.username);
  if (!user) return { success: false, message: "ไม่พบบัญชีผู้ใช้" };

  var recovery = generateRecoveryCodes_();
  var ok = updateUserFields_(user.docId, {
    Totp_Enabled    : "true",
    Totp_Secret_Enc : encryptSecret_(secret),
    Recovery_Codes  : recovery.hashedJson,
    Last_Totp_Step  : otpStep
  }, user.updateTime);

  CacheService.getScriptCache().remove("totpsetup_" + token);

  if (!ok) return { success: false, message: "บันทึกไม่สำเร็จ กรุณาลองใหม่" };

  return {
    success       : true,
    recoveryCodes : recovery.plain,
    message       : "เปิดใช้งานยืนยันตัวตน 2 ชั้นสำเร็จ"
  };
}

function authDisableTotp_(token, password) {
  var session = getSession_(token);
  if (!session) return { success: false, message: "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่" };

  var user = findUserByUsername_(session.username);
  if (!user) return { success: false, message: "ไม่พบบัญชีผู้ใช้" };

  if (!verifyStoredPassword_(password, user)) {
    return { success: false, message: "รหัสผ่านไม่ถูกต้อง" };
  }

  var ok = updateUserFields_(user.docId, {
    Totp_Enabled    : "false",
    Totp_Secret_Enc : "",
    Recovery_Codes  : "[]",
    Last_Totp_Step  : 0
  }, user.updateTime);

  return ok ? { success: true, message: "ปิดการยืนยันตัวตน 2 ชั้นแล้ว" }
            : { success: false, message: "บันทึกไม่สำเร็จ" };
}

function authGetMyProfile_(token) {
  var session = getSession_(token);
  if (!session) return { success: false, message: "เซสชันหมดอายุ" };

  var user = findUserByUsername_(session.username);
  if (!user) return { success: false, message: "ไม่พบบัญชีผู้ใช้" };

  var remaining = 0;
  try { remaining = JSON.parse(user.Recovery_Codes || "[]").length; } catch (e) {}

  return {
    success            : true,
    username           : user.Username,
    fullName           : user.Full_Name,
    role               : user.Role,
    totpEnabled        : user.Totp_Enabled,
    recoveryCodesLeft  : remaining
  };
}

var RESET_TOKEN_MINUTES = 30;

function authForgotPassword(email) {
  var genericMsg = "หากอีเมลนี้มีอยู่ในระบบ เราได้ส่งลิงก์สำหรับตั้งรหัสผ่านใหม่ไปให้แล้ว กรุณาตรวจสอบกล่องจดหมาย";

  try {
    var clean = String(email || "").trim().toLowerCase();
    if (!clean || clean.indexOf("@") === -1) {
      return { success: false, message: "กรุณากรอกอีเมลให้ถูกต้อง" };
    }

    if(!allowAuthRequest_("forgot",clean))return {success:true,message:genericMsg};
    var user = findUserByEmail_(clean);
    if(user)user=readAuthUser_(user.docId);
    if (!user || user.Status !== "Active") {
      return { success: true, message: genericMsg };
    }

    var resetToken = storePasswordResetToken_(user);

    var resetUrl = getWebAppUrl_() + "?page=login&mode=reset&rtoken=" + encodeURIComponent(resetToken);

    var body =
      "สวัสดีคุณ " + user.Full_Name + ",\n\n" +
      "มีการขอตั้งรหัสผ่านใหม่สำหรับบัญชี SYY Shop Control ของคุณ\n" +
      "กรุณากดลิงก์ด้านล่างเพื่อตั้งรหัสผ่านใหม่ (ลิงก์นี้ใช้ได้ภายใน " + RESET_TOKEN_MINUTES + " นาที และใช้ได้ครั้งเดียว)\n\n" +
      resetUrl + "\n\n" +
      "หากคุณไม่ได้เป็นผู้ขอตั้งรหัสผ่านใหม่ กรุณาเพิกเฉยต่ออีเมลฉบับนี้ รหัสผ่านเดิมของคุณจะยังใช้งานได้ตามปกติ\n\n" +
      "— ระบบ SYY Shop Control";

    MailApp.sendEmail(user.Email, "ตั้งรหัสผ่านใหม่ — SYY Shop Control", body);

    return { success: true, message: genericMsg };

  } catch (e) {
    console.error("authForgotPassword error:", e);
    return { success: true, message: genericMsg };
  }
}

function authVerifyResetToken(resetToken) {
  try {
    if(!allowAuthRequest_('verify',resetToken))return {success:false,message:'ส่งคำขอบ่อยเกินไป กรุณารอสักครู่'};
    var raw=CacheService.getScriptCache().get('pwreset_'+resetToken);
    if(!raw)return {success:false,message:'ลิงก์หมดอายุหรือถูกใช้แล้ว กรุณาขอลิงก์ใหม่'};
    var data=JSON.parse(raw);resetTokenUser_(data);return {success:true,username:data.username};
  }catch(e){return {success:false,message:'ลิงก์หมดอายุหรือบัญชีเปลี่ยนแปลงแล้ว กรุณาขอลิงก์ใหม่'};}
}

// ★ FIX: เพิ่มเช็คห้ามซ้ำรหัสเดิม + อัปเดต Password_Changed_At/Must_Change_Password
//   เดิมไม่เคยเคลียร์ 2 ค่านี้ ทำให้ user ที่ถูก admin reset หรือลืมรหัสผ่าน
//   ต้องเปลี่ยนรหัสผ่านวนซ้ำไม่จบทุกครั้งที่ login แม้ตั้งรหัสใหม่ถูกต้องแล้ว (บั๊กร้ายแรงที่สุดที่พบ)
function authResetPassword(resetToken,newPassword) {
  try {
    if(!allowAuthRequest_('reset',resetToken))return {success:false,message:'ส่งคำขอบ่อยเกินไป กรุณารอสักครู่'};
    if(typeof newPassword!=='string' || newPassword.length<8 || newPassword.length>256)return {success:false,message:'รหัสผ่านต้องมี 8–256 ตัวอักษร'};
    var cache=CacheService.getScriptCache(),key='pwreset_'+resetToken,raw=cache.get(key);
    if(!raw)return {success:false,message:'ลิงก์หมดอายุหรือถูกใช้แล้ว กรุณาขอลิงก์ใหม่'};
    var data=JSON.parse(raw),user=resetTokenUser_(data);
    if(isSamePassword_(user,newPassword))return {success:false,message:'รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสผ่านเดิม'};
    var salt=makeSalt_(),sessionVersion=Utilities.getUuid(),hash=encodePasswordHash_(newPassword,salt);
    var ok=updateUserFields_(user.docId,{Password_Hash:hash,Salt:salt,Session_Version:sessionVersion,
      Password_Changed_At:new Date().toISOString(),Must_Change_Password:'false',Failed_Attempts:0,Locked_Until:''},user.updateTime);
    if(!ok){
      // A lost response may follow a committed PATCH; confirm before inviting a retry.
      try {var fresh=readAuthUser_(user.docId);ok=fresh.Session_Version===sessionVersion && fresh.Password_Hash===hash;}catch(ignore){}
    }
    if(!ok)return {success:false,message:'บันทึกไม่สำเร็จ ลิงก์เดิมยังตรวจสอบได้ กรุณาลองใหม่'};
    cache.remove(key);return {success:true,message:'ตั้งรหัสผ่านใหม่สำเร็จ กรุณาเข้าสู่ระบบด้วยรหัสผ่านใหม่'};
  }catch(e){return {success:false,message:'ลิงก์หมดอายุ ถูกใช้ หรือบัญชีเปลี่ยนแปลงแล้ว กรุณาขอลิงก์ใหม่'};}
}

// ═════════════════════════════════════════════════════════════
// ★ ระบบจัดการบัญชีผู้ใช้ (User Management) — admin เท่านั้น
// ═════════════════════════════════════════════════════════════

function generateTempPassword_() {
  return Utilities.getUuid().replace(/-/g, "").slice(0, 12);
}

function generateUsernameFromEmail_(email) {
  var base = String(email || "").split("@")[0].toLowerCase().replace(/[^a-z0-9._-]/g, "");
  if (!base) base = "user";
  var candidate = base;
  var suffix = 1;
  while (findUserByUsername_(candidate)) {
    suffix++;
    candidate = base + suffix;
  }
  return candidate;
}

function sendAccountEmail_(email, fullName, username, tempPassword, isReset) {
  try {
    var subject = isReset ? "รีเซ็ตรหัสผ่าน — SYY Shop Control" : "สร้างบัญชีผู้ใช้ใหม่ — SYY Shop Control";
    var intro = isReset
      ? "รหัสผ่านของบัญชีคุณถูกรีเซ็ตโดยผู้ดูแลระบบ"
      : "บัญชีผู้ใช้งานระบบ SYY Shop Control ของคุณถูกสร้างเรียบร้อยแล้ว";

    var body =
      "สวัสดีคุณ " + fullName + ",\n\n" +
      intro + "\n\n" +
      "ชื่อผู้ใช้ (Username): " + username + "\n" +
      "รหัสผ่านชั่วคราว: " + tempPassword + "\n\n" +
      "กรุณาเข้าสู่ระบบด้วยข้อมูลข้างต้น ระบบจะบังคับให้ตั้งรหัสผ่านใหม่ทันทีในการเข้าใช้งานครั้งแรก\n\n" +
      "ลิงก์เข้าสู่ระบบ: " + getWebAppUrl_() + "?page=login\n\n" +
      "หากคุณไม่ได้เป็นผู้ร้องขอ กรุณาติดต่อผู้ดูแลระบบทันที\n\n" +
      "— ระบบ SYY Shop Control";

    MailApp.sendEmail(email, subject, body);
    return true;
  } catch (e) {
    console.error("sendAccountEmail_ error:", e);
    return false;
  }
}

function createUserAccount_(email, fullName, role) {
  var cleanEmail = String(email || "").trim().toLowerCase();
  var cleanName  = String(fullName || "").trim();
  var cleanRole  = String(role || "").trim();

  if (!cleanEmail || cleanEmail.indexOf("@") === -1) {
    return { success: false, message: "กรุณากรอกอีเมลให้ถูกต้อง" };
  }
  if (!cleanName) {
    return { success: false, message: "กรุณากรอกชื่อเต็ม" };
  }
  if (["viewer", "staff", "admin"].indexOf(cleanRole) === -1) {
    return { success: false, message: "กรุณาเลือกสิทธิ์ผู้ใช้ให้ถูกต้อง (viewer / staff / admin)" };
  }

  if (findUserByEmail_(cleanEmail)) {
    return { success: false, message: "อีเมลนี้มีบัญชีผู้ใช้อยู่แล้วในระบบ" };
  }

  var username     = generateUsernameFromEmail_(cleanEmail);
  var tempPassword = generateTempPassword_();
  var salt         = makeSalt_();

  var dataObject = {
    Username             : username,
    Full_Name            : cleanName,
    Email                : cleanEmail,
    Password_Hash        : encodePasswordHash_(tempPassword, salt),
    Salt                 : salt,
    Role                 : cleanRole,
    Status               : "Active",
    Totp_Enabled         : "false",
    Totp_Secret_Enc      : "",
    Recovery_Codes       : "[]",
    Failed_Attempts      : 0,
    Locked_Until         : "",
    Last_Login           : "",
    Password_Changed_At  : "",
    Must_Change_Password : "true"
  };

  var res = saveMasterData_(AUTH_USERS_COLLECTION, "U", null, dataObject, null);
  if (!res.success) {
    return { success: false, message: "สร้างบัญชีไม่สำเร็จ: " + res.message };
  }
  var emailSent = sendAccountEmail_(cleanEmail, cleanName, username, tempPassword, false);

  return {
    success  : true,
    message  : emailSent
                 ? "สร้างบัญชีผู้ใช้สำเร็จ และส่งอีเมลแจ้งรหัสผ่านเรียบร้อยแล้ว"
                 : "สร้างบัญชีผู้ใช้สำเร็จ แต่ส่งอีเมลไม่สำเร็จ กรุณาแจ้งรหัสผ่านให้ผู้ใช้ด้วยตนเอง",
    username : username,
    tempPassword : emailSent ? undefined : tempPassword
  };
}

function getAllUsers_() {
  var list = [];
  try {
    var docs = fetchCollectionDocsCached_(AUTH_USERS_COLLECTION);
    docs.forEach(function (doc) {
      var f = doc.fields || {};
      list.push({
        docId               : doc.id,
        username            : parseFirestoreValue_(f.Username)  || "",
        fullName            : parseFirestoreValue_(f.Full_Name) || "",
        email               : parseFirestoreValue_(f.Email)     || "",
        role                : parseFirestoreValue_(f.Role)       || "viewer",
        status              : parseFirestoreValue_(f.Status)     || "Active",
        totpEnabled         : String(parseFirestoreValue_(f.Totp_Enabled) || "") === "true",
        lastLogin           : parseFirestoreValue_(f.Last_Login) || "",
        passwordChangedAt   : parseFirestoreValue_(f.Password_Changed_At) || "",
        mustChangePassword  : String(parseFirestoreValue_(f.Must_Change_Password) || "") === "true"
      });
    });
    list.sort(function (a, b) { return (a.username || "").localeCompare(b.username || ""); });
  } catch (e) { console.error("getAllUsers_ read failed", e); throw e; }
  return list;
}

// ★ Admin: แก้ไขข้อมูลบัญชีผู้ใช้ (ชื่อเต็ม, อีเมล, Role) — ไม่แก้ username/รหัสผ่าน
//   ห้ามใช้แก้ไข role ของตัวเอง เพื่อกันเผลอลดสิทธิ์ตัวเองจนออกจากระบบไม่ได้
function updateUserAccount_(docId, fullName, email, role, callerUsername) {
  if (!docId) return { success: false, message: "ไม่พบรหัสผู้ใช้" };

  var cleanName  = String(fullName || "").trim();
  var cleanEmail = String(email || "").trim().toLowerCase();
  var cleanRole  = String(role || "").trim();

  if (!cleanName) return { success: false, message: "กรุณากรอกชื่อเต็ม" };
  if (!cleanEmail || cleanEmail.indexOf("@") === -1) {
    return { success: false, message: "กรุณากรอกอีเมลให้ถูกต้อง" };
  }
  if (["viewer", "staff", "admin"].indexOf(cleanRole) === -1) {
    return { success: false, message: "กรุณาเลือกสิทธิ์ผู้ใช้ให้ถูกต้อง" };
  }

  try {
    var url = "https://firestore.googleapis.com/v1/projects/" + PROJECT_ID
            + "/databases/(default)/documents/" + AUTH_USERS_COLLECTION + "/" + docId;
    var res = UrlFetchApp.fetch(url, { method: "get", headers: getAuthHeader_(), muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return { success: false, message: "ไม่พบบัญชีผู้ใช้นี้" };

    var targetDoc = JSON.parse(res.getContentText());
    var f = targetDoc.fields || {};
    var targetUsername = parseFirestoreValue_(f.Username) || "";
    var currentEmail   = parseFirestoreValue_(f.Email)    || "";
    var currentRole    = parseFirestoreValue_(f.Role)     || "";

    if (callerUsername && targetUsername.toLowerCase() === String(callerUsername).toLowerCase() && cleanRole !== currentRole) {
      return { success: false, message: "ไม่สามารถเปลี่ยนสิทธิ์ (Role) ของบัญชีตัวเองได้" };
    }

    if (cleanEmail !== currentEmail) {
      var existing = findUserByEmail_(cleanEmail);
      if (existing && existing.docId !== docId) {
        return { success: false, message: "อีเมลนี้ถูกใช้งานโดยบัญชีอื่นแล้ว" };
      }
    }

    var changes = {Full_Name:cleanName, Email:cleanEmail, Role:cleanRole};
    if (cleanRole !== currentRole) changes.Session_Version = Utilities.getUuid();
    var ok = updateUserFields_(docId, changes, targetDoc.updateTime);

    if(ok && cleanEmail!==currentEmail)CacheService.getScriptCache().remove("auth_legacy_index_"+PROJECT_ID);
    return ok ? { success: true, message: "บันทึกข้อมูลบัญชีผู้ใช้สำเร็จ" }
              : { success: false, message: "บันทึกไม่สำเร็จ กรุณาลองใหม่" };
  } catch (e) {
    console.error("updateUserAccount error:", e);
    return { success: false, message: "เกิดข้อผิดพลาด: " + e.message };
  }
}

function resetUserPassword_(docId, callerUsername) {
  if (!docId) return { success: false, message: "ไม่พบรหัสผู้ใช้" };

  try {
    var url = "https://firestore.googleapis.com/v1/projects/" + PROJECT_ID
            + "/databases/(default)/documents/" + AUTH_USERS_COLLECTION + "/" + docId;
    var res = UrlFetchApp.fetch(url, { method: "get", headers: getAuthHeader_(), muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return { success: false, message: "ไม่พบบัญชีผู้ใช้นี้" };

    var targetDoc=JSON.parse(res.getContentText());
    var f = targetDoc.fields || {};
    var targetUsername = parseFirestoreValue_(f.Username) || "";
    var targetEmail     = parseFirestoreValue_(f.Email)    || "";
    var targetFullName  = parseFirestoreValue_(f.Full_Name) || targetUsername;
    var targetStatus    = parseFirestoreValue_(f.Status)    || "Active";

    if (callerUsername && targetUsername.toLowerCase() === String(callerUsername).toLowerCase()) {
      return { success: false, message: "ไม่สามารถรีเซ็ตรหัสผ่านของบัญชีตัวเองได้ กรุณาใช้เมนู 'เปลี่ยนรหัสผ่าน' ในหน้าโปรไฟล์แทน" };
    }
    if (!targetEmail) {
      return { success: false, message: "บัญชีนี้ไม่มีอีเมลผูกไว้ ไม่สามารถส่งลิงก์รีเซ็ตรหัสผ่านได้" };
    }
    if (targetStatus !== "Active") {
      return { success: false, message: "บัญชีนี้ถูกปิดใช้งานอยู่ กรุณาเปิดใช้งานก่อนรีเซ็ตรหัสผ่าน" };
    }

    // ★ รีเซ็ตรหัสผ่านแล้วต้องเพิกถอน session เดิมทั้งหมดทันที — เผื่อเหตุผลที่แอดมินรีเซ็ตให้คือ
    //   สงสัยว่าบัญชีนี้ถูกขโมยไปใช้ ถ้าไม่เพิกถอน คนที่ถือ session เดิมอยู่ (ผู้ไม่ประสงค์ดี) ยังใช้งาน
    //   ต่อได้จนกว่าจะหมดอายุเอง แม้เจ้าของบัญชีตัวจริงจะตั้งรหัสผ่านใหม่ไปแล้วก็ตาม
    if(!updateUserFields_(docId,{Session_Version:Utilities.getUuid(),Must_Change_Password:"true"},targetDoc.updateTime)) return {success:false,message:"บัญชีเปลี่ยนแปลงแล้ว กรุณารีเฟรชแล้วลองใหม่"};

    var resetToken=storePasswordResetToken_(readAuthUser_(docId));

    var resetUrl = getWebAppUrl_() + "?page=login&mode=reset&rtoken=" + encodeURIComponent(resetToken);

    var body =
      "สวัสดีคุณ " + targetFullName + ",\n\n" +
      "ผู้ดูแลระบบได้ทำการรีเซ็ตรหัสผ่านสำหรับบัญชี SYY Shop Control ของคุณ\n" +
      "กรุณากดลิงก์ด้านล่างเพื่อตั้งรหัสผ่านใหม่ (ลิงก์นี้ใช้ได้ภายใน " + RESET_TOKEN_MINUTES + " นาที และใช้ได้ครั้งเดียว)\n\n" +
      resetUrl + "\n\n" +
      "หากคุณไม่ได้เป็นผู้ร้องขอ กรุณาติดต่อผู้ดูแลระบบทันที\n\n" +
      "— ระบบ SYY Shop Control";

    var emailSent = true;
    try {
      MailApp.sendEmail(targetEmail, "รีเซ็ตรหัสผ่านโดยผู้ดูแลระบบ — SYY Shop Control", body);
    } catch (mailErr) {
      console.error("resetUserPassword: ส่งอีเมลไม่สำเร็จ", mailErr);
      emailSent = false;
    }



    return {
      success : true,
      message : emailSent
                  ? "ส่งลิงก์รีเซ็ตรหัสผ่านไปยังอีเมลของผู้ใช้เรียบร้อยแล้ว"
                  : "สร้างลิงก์รีเซ็ตรหัสผ่านสำเร็จ แต่ส่งอีเมลไม่สำเร็จ กรุณาแจ้งผู้ใช้ให้กดลืมรหัสผ่านเองแทน"
    };
  } catch (e) {
    console.error("resetUserPassword error:", e);
    return { success: false, message: "เกิดข้อผิดพลาด: " + e.message };
  }
}

function toggleUserStatus_(docId, newStatus, callerUsername) {
  if (!docId) return { success: false, message: "ไม่พบรหัสผู้ใช้" };
  if (newStatus !== "Active" && newStatus !== "Inactive") {
    return { success: false, message: "สถานะไม่ถูกต้อง" };
  }

  try {
    var url = "https://firestore.googleapis.com/v1/projects/" + PROJECT_ID
            + "/databases/(default)/documents/" + AUTH_USERS_COLLECTION + "/" + docId;
    var res = UrlFetchApp.fetch(url, { method: "get", headers: getAuthHeader_(), muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return { success: false, message: "ไม่พบบัญชีผู้ใช้นี้" };

    var targetDoc = JSON.parse(res.getContentText());
    var f = targetDoc.fields || {};
    var targetUsername = parseFirestoreValue_(f.Username) || "";

    if (callerUsername && targetUsername.toLowerCase() === String(callerUsername).toLowerCase()) {
      return { success: false, message: "ไม่สามารถเปลี่ยนสถานะบัญชีตัวเองได้" };
    }

    var changes = {Status:newStatus};
    if (parseFirestoreValue_(f.Status) !== newStatus) changes.Session_Version = Utilities.getUuid();
    var ok = updateUserFields_(docId, changes, targetDoc.updateTime);
    if (!ok) return {success:false, message:"ข้อมูลบัญชีเปลี่ยนแปลงแล้ว กรุณารีเฟรชแล้วลองใหม่"};

    return {
      success: true,
      message: newStatus === "Active" ? "เปิดใช้งานบัญชีเรียบร้อยแล้ว" : "ปิดใช้งานบัญชีเรียบร้อยแล้ว"
    };
  } catch (e) {
    console.error("toggleUserStatus error:", e);
    return { success: false, message: "เกิดข้อผิดพลาด: " + e.message };
  }
}

function authChangePasswordForced(tempToken, newPassword, userAgent, includeHome) {
  try {
    if(!allowAuthRequest_("force",tempToken))return {success:false,message:"ส่งคำขอบ่อยเกินไป กรุณารอสักครู่"};
    var cacheKey = "pwforce_" + tempToken;
    var raw = CacheService.getScriptCache().get(cacheKey);
    if (!raw) return { success: false, message: "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่อีกครั้ง" };

    if (typeof newPassword!=='string' || newPassword.length<8 || newPassword.length>256) {
      return { success: false, message: "รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร" };
    }

    var data = JSON.parse(raw);
    var user=readAuthUser_(data.docId);
    if(user.Status!=="Active" || user.Username!==data.username || user.Password_Hash!==data.passwordHash || user.Session_Version!==String(data.sessionVersion||"")) return {success:false,message:"บัญชีเปลี่ยนแปลงแล้ว กรุณาเข้าสู่ระบบใหม่"};

    if (isSamePassword_(user, newPassword)) {
      return { success: false, message: "รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสผ่านเดิม กรุณาตั้งรหัสผ่านใหม่ที่แตกต่างออกไป" };
    }

    var sessionVersion=Utilities.getUuid();
    var newSalt = makeSalt_(),newHash=encodePasswordHash_(newPassword,newSalt);
    var ok = updateUserFields_(user.docId, {
      Session_Version      : sessionVersion,
      Password_Hash        : newHash,
      Salt                 : newSalt,
      Must_Change_Password : "false",
      Password_Changed_At  : new Date().toISOString(),
      Failed_Attempts      : 0,
      Locked_Until         : ""
    },user.updateTime);

    if(!ok){try{var confirmed=readAuthUser_(user.docId);ok=confirmed.Session_Version===sessionVersion&&confirmed.Password_Hash===newHash;}catch(e){}}
    if (!ok) return { success: false, message: "บันทึกรหัสผ่านใหม่ไม่สำเร็จ กรุณาลองใหม่" };

    CacheService.getScriptCache().remove(cacheKey);
    user = readAuthUser_(user.docId);
    if(user.Session_Version!==sessionVersion || user.Status!=="Active") return {success:false,message:"บัญชีเปลี่ยนแปลงแล้ว กรุณาเข้าสู่ระบบใหม่"};
    return loginResponse_(createSession_(user,userAgent),includeHome,"ตั้งรหัสผ่านใหม่สำเร็จ กำลังเข้าสู่ระบบ...");
  } catch (e) {
    console.error("authChangePasswordForced error:", e);
    return { success: false, message: "เกิดข้อผิดพลาดในระบบ: " + e.message };
  }
}

// Keep the gateway registry independent of file initialization order.
function getDashboardBootstrap_(options) { return dashboardBootstrap_(options); }
function getDashboardDelta_(sinceIso, options) { return dashboardDelta_(sinceIso, options); }

/**
 * ชื่อผู้ใช้สำรอง — ใช้เฉพาะตอนไม่มี session token ส่งมา (เช่น เรียกจาก Apps Script Editor ตรงๆ)
 * ทางปกติ apiGateway จะ inject username จริงจาก session ให้ issueStock/logStockIn_ อยู่แล้ว (ดูข้อ 23 ด้านบน)
 */
function getCurrentUsername_() {
  try {
    return Session.getActiveUser().getEmail() || "system";
  } catch (e) {
    return "system";
  }
}


// Fresh targeted reads keep authentication independent of evictable collection caches.
function readAuthUser_(docId) {return authUserFromDoc_(Object.assign({id:docId},readExistingDocument_(AUTH_USERS_COLLECTION,docId)));}
var validatedGatewaySession_ = null;


function validDateOnly_(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !isNaN(new Date(value + "T00:00:00Z").getTime()) && new Date(value + "T00:00:00Z").toISOString().slice(0,10) === value;
}
function appendYearMeta_(id, yearBE, initialYears) {
  yearBE = Number(yearBE);
  if (!Number.isInteger(yearBE) || yearBE < 2400 || yearBE > 3000) throw new Error("ปีเอกสารไม่ถูกต้อง");
  var url = "https://firestore.googleapis.com/v1/" + fsDocPath_(META_COLLECTION, id);
  var res = UrlFetchApp.fetch(url, {method:"get",headers:getAuthHeader_(),muteHttpExceptions:true});
  if (res.getResponseCode() !== 200 && res.getResponseCode() !== 404) throw new Error("อ่านข้อมูลปีเอกสารไม่สำเร็จ");
  var emptyMetadata=res.getResponseCode()===404;
  if(res.getResponseCode()===200){var existing=parseFirestoreValue_((JSON.parse(res.getContentText()).fields||{}).Years)||[];if(!Array.isArray(existing))throw new Error("ข้อมูลปีเอกสารไม่ถูกต้อง");if(existing.map(Number).indexOf(yearBE)>=0)return false;emptyMetadata=existing.length===0;}
  var result,values=[yearBE];
  if(initialYears&&emptyMetadata){var initial=initialYears();if(!Array.isArray(initial))throw new Error('ข้อมูลปีเอกสารไม่ถูกต้อง');values=Array.from(new Set(initial.concat([yearBE]).map(Number)));if(values.some(function(year){return !Number.isInteger(year)||year<2400||year>3000;}))throw new Error('ปีเอกสารไม่ถูกต้อง');}
  if (res.getResponseCode() === 404) {
    result = fsCommit_([{update:{name:fsDocPath_(META_COLLECTION,id),fields:{Years:{arrayValue:{values:values.map(function(year){return {integerValue:String(year)};})}}}},currentDocument:{exists:false}}]);
    if (result.ok) return true;
    if (!isPreconditionFailure_(result.message) && !/ALREADY_EXISTS/i.test(result.message)) throw new Error(result.message);
  }
  result = fsCommit_([{transform:{document:fsDocPath_(META_COLLECTION,id),fieldTransforms:[{fieldPath:"Years",appendMissingElements:{values:values.map(function(year){return {integerValue:String(year)};})}}]},currentDocument:{exists:true}}]);
  if (!result.ok) throw new Error("บันทึกปีเอกสารไม่สำเร็จ: " + result.message);
  return true;
}


function canonicalRequest_(value) {
  if (Array.isArray(value)) return value.map(canonicalRequest_);
  if (value && typeof value === "object") {
    var out = Object.create(null); Object.keys(value).sort().forEach(function(k) {if (k !== "requestId") out[k]=canonicalRequest_(value[k]);}); return out;
  }
  return value;
}
// Human-facing SI numbers never replace Doc_No, movement IDs or retry keys.
function salesBillDay_(instant) {
  if(typeof instant!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(instant)||!validDateOnly_(instant.slice(0,10)))throw new Error('วันที่ทำรายการเดิมไม่ครบ ต้องตรวจข้อมูลก่อน');
  var time=Date.parse(instant);
  if(!Number.isFinite(time))throw new Error('ไม่พบวันที่ทำรายการที่ถูกต้อง');
  return new Date(time+7*3600000).toISOString().slice(0,10).replace(/-/g,'');
}
function salesBillNumber_(day,number) {
  if(!/^\d{8}$/.test(day)||!Number.isSafeInteger(number)||number<1)throw new Error('เลขบิลไม่ถูกต้อง');
  return 'SI-'+day+'-'+String(number).padStart(4,'0');
}
function readSalesBillCounter_(day) {
  var id='SI_'+day,url='https://firestore.googleapis.com/v1/'+fsDocPath_(RUNNING_NUMBER_COLLECTION,id);
  var res=UrlFetchApp.fetch(url,{method:'get',headers:getAuthHeader_(),muteHttpExceptions:true});
  if(res.getResponseCode()===404)return {id:id,value:0,precondition:{exists:false}};
  if(res.getResponseCode()!==200)throw new Error('อ่านตัวนับเลขบิลไม่สำเร็จ');
  var doc=JSON.parse(res.getContentText()),value=parseFirestoreValue_((doc.fields||{}).Value);
  if(!doc.updateTime||typeof value!=='number'||!Number.isSafeInteger(value)||value<0)throw new Error('ตัวนับเลขบิลไม่ถูกต้อง');
  return {id:id,value:Number(value),precondition:{updateTime:doc.updateTime}};
}
function salesBillWrites_(counter,billNo,docNo) {
  var number=Number(billNo.split('-')[2]);
  return [
    {update:{name:fsDocPath_(RUNNING_NUMBER_COLLECTION,counter.id),fields:{Value:{integerValue:String(number)}}},updateMask:{fieldPaths:['Value']},currentDocument:counter.precondition},
    {update:{name:fsDocPath_(DOC_NO_RESERVATION_COLLECTION,'SI_BILL__'+billNo.replace(/-/g,'_')),fields:mapToFirestoreFields_({Doc_No:docNo,Bill_No:billNo})},currentDocument:{exists:false}}
  ];
}
function prepareSalesBillNumber_(instant,docNo) {
  var day=salesBillDay_(instant),counter=readSalesBillCounter_(day),billNo=salesBillNumber_(day,counter.value+1);
  return {billNo:billNo,writes:salesBillWrites_(counter,billNo,docNo)};
}

// Operator-only maintenance: private handlers, never registered in apiGateway,
// never run by a list read, trigger, deployment or application startup.
function inspectSalesBillBackfill_() {
  var fetched=fetchAllPagesRaw_(STOCK_MOVEMENT_COLLECTION);
  if(!fetched.ok)throw new Error('อ่านประวัติไม่ครบ ห้ามกำหนดเลขย้อนหลัง');
  var days={},invalid=[];
  fetched.docs.forEach(function(doc){var f=doc.fields||{},type=parseFirestoreValue_(f.Type);if(type!=='OUT'){if(type!=='IN')invalid.push(doc.id);return;}
    try{var no=parseFirestoreValue_(f.Doc_No);if(typeof no!=='string'||!no.trim())throw Error('missing Doc_No');if(f.Business_Date || parseFirestoreValue_(f.Is_Reversal)==='true')return;var day=salesBillDay_(parseFirestoreValue_(f.Timestamp));days[day]=(days[day]||0)+1;}catch(e){invalid.push(doc.id);}
  });return {project:PROJECT_ID,days:Object.keys(days).sort().map(function(day){return {day:day,rows:days[day]};}),invalidMovementIds:invalid,readDocuments:fetched.docs.length,writes:0};
}
function planSalesBillBackfill_(day) {
  if(!/^\d{8}$/.test(String(day)))throw new Error('ระบุวันที่ YYYYMMDD');
  var date=day.slice(0,4)+'-'+day.slice(4,6)+'-'+day.slice(6,8);
  if(!validDateOnly_(date))throw new Error('วันที่ไม่ถูกต้อง');
  var start=new Date(date+'T00:00:00+07:00'),end=new Date(start.getTime()+86400000),q={from:[{collectionId:STOCK_MOVEMENT_COLLECTION}],where:{compositeFilter:{op:'AND',filters:[
    {fieldFilter:{field:{fieldPath:'Timestamp'},op:'GREATER_THAN_OR_EQUAL',value:{stringValue:start.toISOString()}}},
    {fieldFilter:{field:{fieldPath:'Timestamp'},op:'LESS_THAN',value:{stringValue:end.toISOString()}}}
  ]}},orderBy:[{field:{fieldPath:'Timestamp'},direction:'ASCENDING'}],limit:10001};
  var res=UrlFetchApp.fetch('https://firestore.googleapis.com/v1/projects/'+PROJECT_ID+'/databases/(default)/documents:runQuery',{method:'post',headers:getAuthHeader_(),payload:JSON.stringify({structuredQuery:q}),muteHttpExceptions:true});
  if(res.getResponseCode()!==200)throw new Error('อ่านประวัติสำหรับแผนย้อนหลังไม่สำเร็จ');
  var documents=JSON.parse(res.getContentText()).filter(function(r){return !!r.document;}).map(function(r){return r.document;});
  if(documents.length>10000)throw new Error('เกิน 10,000 บรรทัดต่อวัน ต้องจัดแผนเป็นช่วงย่อยก่อน');
  var groups=Object.create(null),used=Object.create(null),max=0;
  documents.forEach(function(doc){var f=doc.fields||{},type=parseFirestoreValue_(f.Type);if(type==='IN'||f.Business_Date||parseFirestoreValue_(f.Is_Reversal)==='true')return;if(type!=='OUT')throw Error('ประเภทประวัติไม่ถูกต้อง ต้องตรวจข้อมูลก่อน');var no=parseFirestoreValue_(f.Doc_No);
    if(typeof no!=='string'||!no||!doc.updateTime)throw Error('ข้อมูลเดิมไม่ครบ ห้ามกำหนดเลขอัตโนมัติ');
    var group=groups[no]||(groups[no]={docNo:no,timestamp:parseFirestoreValue_(f.Timestamp),rows:[],numbers:[]});
    group.rows.push({id:doc.name.split('/').pop(),updateTime:doc.updateTime});group.numbers.push(parseFirestoreValue_(f.Bill_No)||'');
  });
  var pending=[],assigned=0;
  Object.keys(groups).forEach(function(no){var g=groups[no],numbers=g.numbers.filter(Boolean);
    if(numbers.length){var bill=numbers[0],match=/^SI-(\d{8})-(\d{4,})$/.exec(bill);
      if(numbers.length!==g.rows.length||numbers.some(function(n){return n!==bill;})||!match||match[1]!==day||salesBillNumber_(day,Number(match[2]))!==bill||used[bill])throw Error('เลขบิลเดิมซ้ำหรือไม่ครบ ต้องตรวจด้วยมือ');
      used[bill]=no;max=Math.max(max,Number(match[2]));assigned++;return;
    }pending.push(g);
  });
  var counter=readSalesBillCounter_(day);
  if(counter.value<max)throw Error('ตัวนับต่ำกว่าเลขที่ใช้แล้ว ต้องตรวจตัวนับก่อน');
  pending.sort(function(a,b){return a.timestamp.localeCompare(b.timestamp)||a.docNo.localeCompare(b.docNo);});
  // At most 20 complete bills per approved batch; re-plan remaining bills.
  var entries=pending.slice(0,20).map(function(g,i){
    var all=queryByEqualityField_(STOCK_MOVEMENT_COLLECTION,'Doc_No',g.docNo,1001);
    if(all.length!==g.rows.length||all.some(function(row){return parseFirestoreValue_(row.fields.Type)!=='OUT'||salesBillDay_(parseFirestoreValue_(row.fields.Timestamp))!==day||parseFirestoreValue_(row.fields.Bill_No);}))throw Error('บิลมีข้อมูลข้ามวันหรือเปลี่ยนระหว่างวางแผน');
    var quotes=queryByEqualityField_(QUOTATION_COLLECTION,'Stock_Issue_Doc',g.docNo,451);
    if(g.rows.length+quotes.length+2>450||quotes.some(function(row){return !row.updateTime||!!parseFirestoreValue_(row.fields.Stock_Issue_Bill_No);}))throw Error('บิลใหญ่เกินขอบเขตหรือเลขอ้างอิงไม่ตรง ต้องตรวจด้วยมือ');
    return {docNo:g.docNo,billNo:salesBillNumber_(day,counter.value+i+1),rows:g.rows,quotes:quotes.map(function(row){return {id:row.id,updateTime:row.updateTime};})};
  });
  var plan={project:PROJECT_ID,day:day,counter:counter,entries:entries,remaining:Math.max(0,pending.length-entries.length),alreadyAssigned:assigned};
  plan.planHash=hashPassword_(JSON.stringify(plan),PROJECT_ID+':sales-bill-backfill-v1');return plan;
}
function applySalesBillBackfill_(day,approvedPlanHash) {
  var plan=planSalesBillBackfill_(day);
  if(!approvedPlanHash||plan.planHash!==approvedPlanHash)throw Error('แผนไม่ตรงกับที่อนุมัติ ต้องตรวจแผนใหม่ก่อน');
  var completed=[],started=Date.now(),problem='',attempted=false;
  for(var i=0;i<plan.entries.length;i++){
    var entry=plan.entries[i];
    try{
      if(Date.now()-started>180000)throw Error('พักงานก่อนหมดเวลา ต้องวางแผนส่วนที่เหลือใหม่');
      var prepared=prepareSalesBillNumber_(day.slice(0,4)+'-'+day.slice(4,6)+'-'+day.slice(6,8)+'T12:00:00+07:00',entry.docNo);
      if(prepared.billNo!==entry.billNo)throw Error('ตัวนับเปลี่ยน ต้องวางแผนใหม่');
      var writes=prepared.writes.slice();
      // Empty transforms preserve the original Committed_At, including legacy absence.
      entry.rows.forEach(function(row){writes.push({update:{name:fsDocPath_(STOCK_MOVEMENT_COLLECTION,row.id),fields:{Bill_No:{stringValue:entry.billNo}}},updateMask:{fieldPaths:['Bill_No']},updateTransforms:[],currentDocument:{updateTime:row.updateTime}});});
      entry.quotes.forEach(function(row){writes.push({update:{name:fsDocPath_(QUOTATION_COLLECTION,row.id),fields:{Stock_Issue_Bill_No:{stringValue:entry.billNo}}},updateMask:{fieldPaths:['Stock_Issue_Bill_No']},currentDocument:{updateTime:row.updateTime}});});
      attempted=true;var commit=fsCommit_(writes);if(!commit.ok)throw Error('ข้อมูลเปลี่ยนหรือบันทึกไม่สำเร็จ ต้องตรวจแผนใหม่');
      completed.push({docNo:entry.docNo,billNo:entry.billNo});
    }catch(e){problem=e.message;break;}
  }
  if(attempted){clearCollectionCache_(STOCK_MOVEMENT_COLLECTION);clearCollectionCache_(QUOTATION_COLLECTION);}
  return {complete:!problem&&plan.remaining===0,completed:completed,remaining:plan.remaining+plan.entries.length-completed.length,message:problem||'',requiresNewPlan:!!problem||plan.remaining>0};
}
// Correction audit/receipts reuse the existing reservation collection. No read
// path or deployment runs this worker. Original quantities, prices and IDs stay.
function stockCorrectionDraft_(input,user) {
  var session=validatedGatewaySession_&&validatedGatewaySession_.session;
  if(!session||session.role!=='admin'||session.username!==user)throw Error('อนุญาตเฉพาะ Admin');
  input=input||{};
  if(typeof input.docNo!=='string'||!input.docNo||input.docNo.length>160||/[\x00-\x1f\x7f]/.test(input.docNo))throw Error('เลขรายการไม่ถูกต้อง');
  if(!/^[A-Za-z0-9-]{8,80}$/.test(String(input.requestId||'')))throw Error('รหัสคำขอไม่ถูกต้อง');
  if(['amend','replace','cancel'].indexOf(input.action)<0)throw Error('เลือกการแก้ไขที่ถูกต้อง');
  if(!Number.isInteger(input.revision)||input.revision<0)throw Error('รุ่นรายการไม่ถูกต้อง');
  var reason=String(input.correctionReason||'').trim();
  if(reason.length<5||reason.length>1000)throw Error('ระบุเหตุผลการแก้ไขอย่างน้อย 5 ตัวอักษร');
  var draft={docNo:input.docNo,requestId:String(input.requestId),revision:input.revision,action:input.action,correctionReason:reason,
    refNo:String(input.refNo||''),note:String(input.note||''),reason:String(input.reason||''),items:[]};
  if(draft.refNo.length>500||draft.note.length>4000)throw Error('ข้อความยาวเกินขอบเขต');
  // Older clients may still send a reference when editing metadata.
  if(draft.action==='amend'&&input.refNo===undefined)delete draft.refNo;
  if(draft.action==='replace'){
    if(ISSUE_REASONS.indexOf(draft.reason)<0||!Array.isArray(input.items)||!input.items.length||input.items.length>200)throw Error('ตรวจเหตุผลและรายการสินค้าทดแทน');
    var seen=Object.create(null);
    draft.items=input.items.map(function(item){
      if(!item||!validDocumentId_(item.productCode)||seen[item.productCode]||!validBusinessNumber_(item.qty,0,true)||!validBusinessNumber_(item.unitPrice,0,false))throw Error('รหัสสินค้าซ้ำ จำนวนหรือราคาไม่ถูกต้อง');
      seen[item.productCode]=true;return {productCode:item.productCode,qty:Number(item.qty),unitPrice:Number(item.unitPrice)};
    }).sort(function(a,b){return a.productCode.localeCompare(b.productCode);});
  }
  return draft;
}
function stockCorrectionReceipt_(draft,user) {
  var id='SC_'+draft.requestId,fingerprint=movementCursorSignature_('stock-correction:'+user+':'+JSON.stringify(draft));
  var url='https://firestore.googleapis.com/v1/'+fsDocPath_(DOC_NO_RESERVATION_COLLECTION,id);
  var res=UrlFetchApp.fetch(url,{method:'get',headers:getAuthHeader_(),muteHttpExceptions:true});
  if(res.getResponseCode()===404)return {id:id,fingerprint:fingerprint};
  if(res.getResponseCode()!==200)throw Error('ตรวจผลคำขอแก้ไขเดิมไม่สำเร็จ');
  var f=JSON.parse(res.getContentText()).fields||{};
  if(parseFirestoreValue_(f.Request_Fingerprint)!==fingerprint)throw Error('รหัสคำขอนี้ใช้กับการแก้ไขอื่นแล้ว');
  var result=JSON.parse(parseFirestoreValue_(f.Request_Result_JSON));result.replayed=true;
  try{var stocks=getProductStockMap_((result.productStocks||[]).map(function(p){return p.productCode;}));result.productStocks=Object.keys(stocks).map(function(code){return {productCode:code,currentStock:stocks[code].stock};});}catch(e){result.refreshWarning='บันทึกแล้ว แต่ตรวจยอดล่าสุดไม่สำเร็จ';result.productStocks=[];}
  return {id:id,fingerprint:fingerprint,result:result};
}
function buildStockCorrection_(draft,user) {
  var docs=queryByEqualityField_(STOCK_MOVEMENT_COLLECTION,'Doc_No',draft.docNo,201);
  if(!docs.length||docs.length>200)throw Error('ไม่พบบิลหรือเกิน 200 บรรทัด กรุณาตรวจข้อมูลกับผู้ดูแล');
  docs.sort(function(a,b){return a.id.localeCompare(b.id,'en',{numeric:true});});
  var original=docs.map(function(doc){return stockMovementDto_({name:fsDocPath_(STOCK_MOVEMENT_COLLECTION,doc.id),fields:doc.fields});});
  var revision=original[0].issueRevision;
  if(original.some(function(m){return m.businessDate!==original[0].businessDate || m.backdateReason!==original[0].backdateReason;}))throw Error('วันที่หรือสาเหตุย้อนหลังในบิลไม่ตรงกัน');
  if(original[0].businessDate){
    if(!validDateOnly_(original[0].businessDate))throw Error('วันที่บิลย้อนหลังไม่ถูกต้อง');
    checkStockPeriod_(original[0].businessDate);
  }
  if(revision!==draft.revision)throw Error('บิลเปลี่ยนแปลงแล้ว กรุณาเปิดรายละเอียดใหม่');
  if(original.some(function(m){return m.type!=='OUT'||m.reversal||m.issueStatus!=='active'||m.issueRevision!==revision||!validBusinessNumber_(m.qty,0,true)||!validDocumentId_(m.productCode)||m.reason!==original[0].reason||ISSUE_REASONS.indexOf(m.reason)<0;})||docs.some(function(d){return !d.updateTime;}))throw Error('รายการนี้ถูกยกเลิก/แทนที่ หรือข้อมูลเดิมไม่ครบ');
  if(original.some(function(m,i){var raw=parseFirestoreValue_(docs[i].fields.Qty);return !validBusinessNumber_(raw,0,true)||Number(raw)!==m.qty;}))throw Error('จำนวนสินค้าเดิมไม่ถูกต้อง ต้องตรวจข้อมูลก่อนแก้ไข');
  if(draft.action!=='amend'&&original.some(function(m,i){var f=docs[i].fields,price=parseFirestoreValue_(f.Unit_Price),cost=parseFirestoreValue_(f.Cost_Price);return !m.hasUnitPrice||!validBusinessNumber_(price,0,false)||Number(price)!==m.unitPrice||!validBusinessNumber_(cost,0,false)||Number(cost)!==m.costPrice;}))throw Error('ข้อมูลราคาหรือทุนเดิมไม่ครบ ต้องตรวจข้อมูลก่อนย้อนรายการ');
  var byCode=new Map();
  original.forEach(function(row){
    if(!byCode.has(row.productCode))byCode.set(row.productCode,[]);
    byCode.get(row.productCode).push(row);
  });
  var codes=Array.from(byCode.keys()),requested=new Map(draft.items.map(function(item){return [item.productCode,item];}));
  var deltas=new Map();
  if(draft.action==='replace'){
    var first=original[0];
    if(draft.reason!==first.reason||draft.refNo!==String(first.refNo||'')||draft.note!==String(first.note||''))throw Error('แก้ไขรายการสินค้าได้เฉพาะจำนวนหรือนำสินค้าออก กรุณาเปิดบิลใหม่');
    draft.items.forEach(function(item){
      var rows=byCode.get(item.productCode);
      if(!rows)throw Error('เพิ่มหรือเปลี่ยนรหัสสินค้าในบิลเดิมไม่ได้');
      if(rows.some(function(row){return row.unitPrice!==item.unitPrice;}))throw Error('ต้องใช้ราคาต่อหน่วยที่บันทึกไว้ในบิลเดิม');
    });
  }
  if(draft.action!=='amend')codes.forEach(function(code){
    var rows=byCode.get(code),next=requested.get(code);
    var returned=rows.reduce(function(total,row){return addStockQuantity_(total,row.qty);},0);
    deltas.set(code,addStockQuantity_(returned,-(next?next.qty:0)));
    if(rows.some(function(row){return row.costPrice!==rows[0].costPrice;}))throw Error('สินค้าเดียวกันมีทุนเดิมหลายราคา ต้องตรวจข้อมูลก่อนแก้ไข');
  });
  if(draft.action==='replace'&&!Array.from(deltas.values()).some(function(delta){return delta!==0;}))throw Error('ยังไม่มีการเปลี่ยนจำนวนหรือนำสินค้าออกจากบิล');
  var stocks=draft.action==='amend'?{}:getProductStockMap_(codes),changes=[];
  if(draft.action!=='amend')codes.forEach(function(code){
    var p=stocks[code];if(!p||!p.updateTime)throw Error('ไม่พบสินค้า '+code);
    var delta=deltas.get(code),after=addStockQuantity_(p.stock,delta);
    if(!validBusinessNumber_(p.stock,-Number.MAX_SAFE_INTEGER,false)||!Number.isFinite(delta)||Math.abs(after)>Number.MAX_SAFE_INTEGER)throw Error('ยอดสต๊อกไม่ถูกต้องสำหรับสินค้า '+code);
    if(delta<0&&after<0)throw Error('สต๊อกไม่พอสำหรับสินค้า '+code);
    changes.push({productCode:code,productName:p.name,before:p.stock,delta:delta,after:after,updateTime:p.updateTime});
  });
  var oldAmount=stockCorrectionAmount_(original),newAmount=draft.action==='amend'?oldAmount:stockCorrectionAmount_(draft.items);
  if(draft.action!=='amend'&&(oldAmount===null||newAmount===null))throw Error('มูลค่าบิลเกินขอบเขตที่รองรับ');
  // Full reversal/replacement is intentionally bounded to one atomic commit.
  var writeCount=docs.length+1+(draft.action==='amend'?0:original.length+changes.filter(function(x){return x.delta!==0;}).length+draft.items.length+(draft.action==='replace'?2:0));
  if(writeCount+1>450)throw Error('บิลนี้ใหญ่เกินขอบเขตแก้ไขแบบ atomic กรุณาติดต่อผู้ดูแล');
  var quoteIds=Array.from(new Set(original.map(function(m){return m.quoteId;}).filter(Boolean)));
  if(quoteIds.length>1)throw Error('บิลเชื่อมหลายใบเสนอราคา ต้องตรวจด้วยมือ');
  var quote=null;
  if(quoteIds.length){var id=quoteIds[0],raw=readExistingDocument_(QUOTATION_COLLECTION,id);if(!raw.updateTime)throw Error('ไม่พบใบเสนอราคาอ้างอิง');quote={id:id,doc:raw};}
  var token=movementCursorSignature_('correction-preview:'+user+':'+JSON.stringify([draft,docs.map(function(d){return [d.id,d.updateTime];}),changes,quote&&quote.doc.updateTime]));
  return {docs:docs,original:original,byCode:byCode,revision:revision,changes:changes,quote:quote,oldAmount:oldAmount,newAmount:newAmount,previewToken:token};
}
function stockCorrectionAmount_(rows) {
  var total=0;
  for(var i=0;i<rows.length;i++){
    var row=rows[i];
    if(row.hasUnitPrice===false||!validBusinessNumber_(row.unitPrice,0,false))return null;
    total=addStockQuantity_(total,stockCorrectionLineAmount_(row.qty,row.unitPrice));
    if(!Number.isFinite(total)||total>Number.MAX_SAFE_INTEGER)return null;
  }
  return total;
}
// Multiply decimal quantities and recorded prices before formatting the total.
function stockCorrectionLineAmount_(quantity,price) {
  if(!Number.isFinite(quantity)||!Number.isFinite(price))return NaN;
  function parts(value){
    var scientific=String(value).split('e'),decimal=scientific[0].split('.');
    return {units:BigInt(decimal.join('')),exponent:Number(scientific[1]||0)-(decimal[1]||'').length};
  }
  var left=parts(quantity),right=parts(price);
  return Number(String(left.units*right.units)+'e'+String(left.exponent+right.exponent));
}
function getStockIssueCorrectionPreview_(input,user) {
  var draft=stockCorrectionDraft_(input,user),plan=buildStockCorrection_(draft,user);
  return {success:true,previewToken:plan.previewToken,billNo:plan.original[0].billNo||draft.docNo,revision:plan.revision,changes:plan.changes,
    oldAmount:plan.oldAmount,newAmount:plan.newAmount,
    warning:'ใบกำกับภาษีเป็นเอกสารอิสระ ต้องตรวจเอกสารที่เกี่ยวข้องแยกต่างหาก; ยอดปรับปรุงบันทึกในวันที่แก้จริง'};
}
// Explicit audit drilldown: at most five linked receipt reads per page. The
// cursor is bound to the current bill revision; no history/collection scan.
function getStockIssueCorrectionHistory_(docNo,options){
  if(typeof docNo!=='string'||!docNo||docNo.length>160)throw Error('เลขรายการไม่ถูกต้อง');options=options||{};
  var docs=queryByEqualityField_(STOCK_MOVEMENT_COLLECTION,'Doc_No',docNo,1),head=docs.length&&parseFirestoreValue_(docs[0].fields.Correction_Id)||'',next=head,seen=[],rows=[],expires=Date.now()+180000;
  if(options.cursor)try{if(typeof options.cursor!=='string'||options.cursor.length>16384)throw Error('invalid');var packed=options.cursor.split('.');if(packed.length!==2||movementCursorSignature_('audit:'+packed[0])!==packed[1])throw Error('invalid');var c=JSON.parse(Utilities.newBlob(Utilities.base64Decode(packed[0])).getDataAsString());if(c.docNo!==docNo||c.head!==head||c.expires<=Date.now()||!Array.isArray(c.seen)||c.seen.length>100)throw Error('invalid');next=c.next;seen=c.seen;expires=c.expires;}catch(e){throw Error('ประวัติเปลี่ยนหรือหน้าหมดอายุ กรุณาเปิดรายละเอียดใหม่');}
  for(var i=0;next&&i<5;i++){
    if(!/^SC_[A-Za-z0-9-]{8,80}$/.test(next)||seen.indexOf(next)>=0||seen.length>=100)throw Error('สายประวัติไม่สมบูรณ์ กรุณาติดต่อผู้ดูแล');seen.push(next);
    var f=readExistingDocument_(DOC_NO_RESERVATION_COLLECTION,next).fields||{},before=JSON.parse(parseFirestoreValue_(f.Before_JSON)||'[]'),after=JSON.parse(parseFirestoreValue_(f.After_JSON)||'{}'),result=JSON.parse(parseFirestoreValue_(f.Request_Result_JSON)||'{}');
    rows.push({action:parseFirestoreValue_(f.Correction_Action),reason:parseFirestoreValue_(f.Correction_Reason),user:parseFirestoreValue_(f.User),timestamp:parseFirestoreValue_(f.Timestamp),sourceDocNo:parseFirestoreValue_(f.Doc_No),replacementDocNo:result.replacementDocNo||'',replacementBillNo:result.replacementBillNo||'',previousNote:before[0]&&before[0].note||'',previousRefNo:before[0]&&before[0].refNo||'',note:after.note||'',refNo:after.refNo||''});
    next=before[0]&&before[0].docNo===docNo&&before[0].correctionId||'';
  }
  var cursor='';if(next){var payload=Utilities.base64Encode(Utilities.newBlob(JSON.stringify({docNo:docNo,head:head,next:next,seen:seen,expires:expires})).getBytes());cursor=payload+'.'+movementCursorSignature_('audit:'+payload);}
  return {entries:rows,nextCursor:cursor};
}
function correctStockIssue_(input,user) {
  var attempted=false;
  try{
    var draft=stockCorrectionDraft_(input,user),receipt=stockCorrectionReceipt_(draft,user);
    if(receipt.result)return receipt.result;
    var plan=buildStockCorrection_(draft,user);
    if(!input.previewToken||input.previewToken!==plan.previewToken)throw Error('ข้อมูลหรือสต๊อกเปลี่ยน กรุณาตรวจตัวอย่างใหม่ก่อนยืนยัน');
    var now=new Date().toISOString(),newNo=draft.action==='replace'?'SI-C'+draft.requestId:'';
    var source=plan.original[0], billInstant=source.businessDate ? source.businessDate+'T00:00:00+07:00' : now;
    var bill=draft.action==='replace'?prepareSalesBillNumber_(billInstant,newNo):null;
    var writes=bill?bill.writes.slice():[],status=draft.action==='amend'?'active':draft.action==='cancel'?'cancelled':'replaced',revision=plan.revision+1;
    plan.docs.forEach(function(doc){
      var fields={Issue_Revision:revision,Issue_Status:status,Correction_Id:receipt.id};
      if(newNo)fields.Replaced_By=newNo;
      if(draft.action==='amend'){
        fields.Note=draft.note;
        if(draft.refNo!==undefined)fields.Ref_No=draft.refNo;
      }
      writes.push({update:{name:fsDocPath_(STOCK_MOVEMENT_COLLECTION,doc.id),fields:mapToFirestoreFields_(fields)},updateMask:{fieldPaths:Object.keys(fields)},updateTransforms:[],currentDocument:{updateTime:doc.updateTime}});
    });
    var stockChanges=plan.changes.filter(function(x){return x.delta!==0;});
    if(draft.action!=='amend'){
      var changesByCode=new Map(plan.changes.map(function(change){return [change.productCode,change];}));
      stockChanges.forEach(function(x){writes.push(stockQuantityWrite_(x.productCode,x.before,x.delta,x.after,x.updateTime));});
      // Negative OUT is an accounting reversal, never a PO receipt. A distinct
      // Doc_No preserves drilldown identity; Bill_Count_Delta nets the count.
      plan.original.forEach(function(m,i){var x=changesByCode.get(m.productCode);
        writes.push({update:{name:fsDocPath_(STOCK_MOVEMENT_COLLECTION,receipt.id+'-'+(i+1)),fields:Object.assign(issueDateFields_(m),mapToFirestoreFields_({Doc_No:'SC-'+draft.requestId,Bill_No:m.billNo,Type:'OUT',Is_Reversal:'true',Reverses_Doc:draft.docNo,
          Product_Code:m.productCode,Product_Name:m.productName,Qty:-m.qty,Unit_Price:m.unitPrice,Cost_Price:m.costPrice,Stock_Before:x.before,Stock_After:x.after,
          Reason:m.reason,Ref_No:m.refNo,Note:draft.correctionReason,User:user,Timestamp:now,Correction_Id:receipt.id,Bill_Count_Delta:i===0?-1:0}))},currentDocument:{exists:false}});
      });
      draft.items.forEach(function(item,i){var old=plan.byCode.get(item.productCode)[0],x=changesByCode.get(item.productCode);
        writes.push({update:{name:fsDocPath_(STOCK_MOVEMENT_COLLECTION,newNo+'-'+(i+1)),fields:Object.assign(issueDateFields_(old),mapToFirestoreFields_({Doc_No:newNo,Bill_No:bill.billNo,Type:'OUT',Product_Code:old.productCode,Product_Name:old.productName||old.productCode,Qty:item.qty,
          Unit_Price:old.unitPrice,Cost_Price:old.costPrice,Stock_Before:x.before,Stock_After:x.after,Reason:old.reason,Ref_No:old.refNo||'',Note:old.note||'',Quote_Id:plan.quote?plan.quote.id:'',User:user,Timestamp:now,Replaces_Doc:draft.docNo,Correction_Id:receipt.id}))},currentDocument:{exists:false}});
      });
    }
    if(plan.quote&&draft.action!=='amend'){
      var other=queryByEqualityField_(STOCK_MOVEMENT_COLLECTION,'Quote_Id',plan.quote.id,1001);
      if(other.length>1000)throw Error('ประวัติใบเสนอราคายาวเกินขอบเขต กรุณาตรวจด้วยมือ');
      var active=other.filter(function(d){var m=stockMovementDto_({name:fsDocPath_(STOCK_MOVEMENT_COLLECTION,d.id),fields:d.fields});return m.docNo!==draft.docNo&&m.type==='OUT'&&!m.reversal&&m.issueStatus==='active';});
      active.sort(function(a,b){return String(parseFirestoreValue_(a.fields.Timestamp)||'').localeCompare(String(parseFirestoreValue_(b.fields.Timestamp)||''))||a.id.localeCompare(b.id);});
      var marker=parseFirestoreValue_(plan.quote.doc.fields.Stock_Issue_Doc),chosen=active.find(function(d){return parseFirestoreValue_(d.fields.Doc_No)===marker;})||active[active.length-1];
      var target=newNo||chosen&&parseFirestoreValue_(chosen.fields.Doc_No)||'',label=bill?bill.billNo:chosen&&parseFirestoreValue_(chosen.fields.Bill_No)||'';
      writes.push({update:{name:fsDocPath_(QUOTATION_COLLECTION,plan.quote.id),fields:mapToFirestoreFields_({Stock_Issued:target?'true':'false',Stock_Issue_Doc:target,Stock_Issue_Bill_No:label,Stock_Issued_By:user,Stock_Issued_At:now})},updateMask:{fieldPaths:['Stock_Issued','Stock_Issue_Doc','Stock_Issue_Bill_No','Stock_Issued_By','Stock_Issued_At']},currentDocument:{updateTime:plan.quote.doc.updateTime}});
    }
    var result={success:true,docNo:draft.docNo,action:draft.action,revision:revision,replacementDocNo:newNo,replacementBillNo:bill?bill.billNo:'',productStocks:plan.changes.map(function(x){return {productCode:x.productCode,currentStock:x.after};})};
    writes.push({update:{name:fsDocPath_(DOC_NO_RESERVATION_COLLECTION,receipt.id),fields:mapToFirestoreFields_({Doc_No:draft.docNo,Correction_Action:draft.action,Correction_Reason:draft.correctionReason,User:user,Timestamp:now,
      Before_JSON:JSON.stringify(plan.original),After_JSON:JSON.stringify(draft),Request_Fingerprint:receipt.fingerprint,Request_Result_JSON:JSON.stringify(result)})},currentDocument:{exists:false}});
    if(writes.length>450||Utilities.newBlob(JSON.stringify(writes)).getBytes().length>8*1024*1024||writes.some(function(w){return w.update&&Utilities.newBlob(JSON.stringify(w.update)).getBytes().length>900000;}))throw Error('รายการใหญ่เกินขอบเขต atomic');
    attempted=true;var commit=fsCommit_(writes);
    if(!commit.ok){if(commit.status>=400&&commit.status<500)attempted=false;var replay=stockCorrectionReceipt_(draft,user);if(replay.result)return replay.result;throw Error('ข้อมูลเปลี่ยนระหว่างบันทึก กรุณาตรวจผลและตัวอย่างใหม่');}
    if(stockChanges.length)refreshChangedProductsCache_(stockChanges.map(function(x){return x.productCode;}));
    return result;
  }catch(e){return {success:false,uncertain:attempted,message:e.message};}
}
function stockRequest_(kind, data, username) {
  var id = String(data.requestId || "");
  if (!/^[A-Za-z0-9-]{8,80}$/.test(id)) throw new Error("กรุณารีเฟรชหน้าเพื่อส่งรายการพร้อมรหัสคำขอ");
  return {docNo:kind + "-" + id, fingerprint:hashPassword_(JSON.stringify(canonicalRequest_(data)), String(username) + ":" + kind)};
}
function replayStockRequest_(request) {
  var url = "https://firestore.googleapis.com/v1/" + fsDocPath_(STOCK_MOVEMENT_COLLECTION,request.docNo + "-1");
  var res = UrlFetchApp.fetch(url,{method:"get",headers:getAuthHeader_(),muteHttpExceptions:true});
  if (res.getResponseCode() === 404) return null;
  if (res.getResponseCode() !== 200) throw new Error("ตรวจสอบรายการเดิมไม่สำเร็จ กรุณาลองใหม่ด้วยรายการเดิม");
  var f = JSON.parse(res.getContentText()).fields || {};
  if (parseFirestoreValue_(f.Request_Fingerprint) !== request.fingerprint) throw new Error("รหัสคำขอนี้ถูกใช้กับรายการอื่นแล้ว");
  var result = JSON.parse(parseFirestoreValue_(f.Request_Result_JSON));
  result.billNo = result.billNo || parseFirestoreValue_(f.Bill_No) || "";
  result.issueStatus=parseFirestoreValue_(f.Issue_Status)||'active';if(result.issueStatus!=='active')result.refreshWarning='รายการเดิมถูกยกเลิกหรือแทนที่แล้ว ไม่มีการตัดสต๊อกซ้ำ';
  result.replayed = true;
  // A pending sale submitted before reviewed prices were introduced can still
  // reopen a draft from the recorded movement amounts.
  if (result.issueStatus==='active' && Array.isArray(result.results) && result.results.some(function(line){return !Number.isFinite(line.unitPrice);})) {
    try {
      var recorded=result.results.length===1?[f]:queryByEqualityField_(STOCK_MOVEMENT_COLLECTION,'Doc_No',request.docNo,201).map(function(doc){return doc.fields;});
      var byCode=Object.create(null);
      recorded.forEach(function(fields){
        var code=parseFirestoreValue_(fields.Product_Code), price=parseFirestoreValue_(fields.Unit_Price);
        if (validBusinessNumber_(price,0,false)) byCode[code]=Number(price);
      });
      result.results.forEach(function(line){if(!Number.isFinite(line.unitPrice)&&Number.isFinite(byCode[line.productCode]))line.unitPrice=byCode[line.productCode];});
    } catch (ignored) {}
  }
  clearCollectionCache_("Master_Products");clearCollectionCache_("Purchase_Orders");clearCollectionCache_(STOCK_MOVEMENT_COLLECTION);
  try{
    if(result.poId){var po=readExistingDocument_("Purchase_Orders",result.poId),pf=po.fields||{};
      result.po={poId:result.poId,status:parseFirestoreValue_(pf.Status),items:JSON.parse(parseFirestoreValue_(pf.Items_JSON)||"[]"),receipts:JSON.parse(parseFirestoreValue_(pf.Receipts_JSON)||"[]")};result.status=result.po.status;}
    var codes=(result.results||result.productStocks||[]).map(function(x){return x.productCode;}),stock=getProductStockMap_(codes);
    result.productStocks=Object.keys(stock).map(function(code){var s=stock[code];return {productCode:code,currentStock:s.stock,minStock:s.minStock,costPrice:s.costPrice,sellingPrice:s.sellingPrice};});
  }catch(e){result.productStocks=[];result.refreshWarning="รายการเดิมบันทึกแล้ว แต่โหลดข้อมูลล่าสุดไม่สำเร็จ กรุณารีเฟรช";}
  return result;
}
function sealStockRequest_(writes, request, result) {
  var first = true;
  writes.forEach(function(w) {
    if (!w.update || w.update.name.indexOf("/" + STOCK_MOVEMENT_COLLECTION + "/") < 0) return;
    w.currentDocument = {exists:false};
    w.updateTransforms = [{fieldPath:"Committed_At",setToServerValue:"REQUEST_TIME"}];
    if (first) {
      w.update.fields.Request_Fingerprint = {stringValue:request.fingerprint};
      var replayResult=Object.assign({},result);
      if(result.po){replayResult.poId=result.po.poId;delete replayResult.po;}
      w.update.fields.Request_Result_JSON = {stringValue:JSON.stringify(replayResult)};
      first = false;
    }
  });
  if (first) throw new Error("ไม่พบประวัติการเคลื่อนไหวสินค้า");
}


function imageDataFromFields_(f) {
  f=f||{};
  var gallery = f.Images_JSON ? JSON.parse(parseFirestoreValue_(f.Images_JSON)||"[]") : null;
  return normalizeProductImageData_(parseFirestoreValue_(f.Image_Url),parseFirestoreValue_(f.Drive_File_Id),
    gallery ? gallery.map(function(x){return x.url;}) : parseFirestoreValue_(f.Image_Urls),
    gallery ? gallery.map(function(x){return x.fileId;}) : parseFirestoreValue_(f.Drive_File_Ids),parseFirestoreValue_(f.Primary_Index));
}
// On an uncertain write outcome, retain files until a fresh metadata read confirms they are unused.
function trashUnreferencedImageFiles_(productCode, ids) {
  try {
    var current=getProductImageDocData_(productCode);
    ids.forEach(function(id){if(id && current.ids.indexOf(id)<0) {try{DriveApp.getFileById(id).setTrashed(true);}catch(e){console.error("Image cleanup deferred",id);}}});
  } catch(e) {console.error("Image cleanup deferred: metadata unavailable");}
}


function backupDigest_(bytes) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,bytes).map(function(b){return ("0"+(b&255).toString(16)).slice(-2);}).join("");
}
function backupJsonDigest_(value) {return backupDigest_(Utilities.newBlob(JSON.stringify(canonicalBackupValue_(value))).getBytes());}
function assertPrivateBackupItem_(item) {
  var owner=item.getOwner(),email=Session.getEffectiveUser().getEmail();
  if(!email || !owner || owner.getEmail()!==email || item.getSharingAccess()!==DriveApp.Access.PRIVATE ||
     item.getEditors().concat(item.getViewers()).some(function(u){return u.getEmail()!==email;})) throw new Error("Backup ต้องอยู่ใน Drive ส่วนตัวของเจ้าของสคริปต์และไม่แชร์กับผู้อื่น");
}
function assertPrivateBackupFolder_(folder,seen) {
  var queue=[folder];seen=seen||Object.create(null);
  while(queue.length){var f=queue.shift();if(seen[f.getId()])continue;seen[f.getId()]=true;assertPrivateBackupItem_(f);
    var parents=f.getParents();while(parents.hasNext())queue.push(parents.next());}
}
function fetchBackupSnapshotCollection_(collectionName, transaction) {
  var docs=[],pageToken="",seen={};
  do {
    var url="https://firestore.googleapis.com/v1/projects/"+PROJECT_ID+"/databases/(default)/documents/"+collectionName+"?pageSize=300&transaction="+encodeURIComponent(transaction)+(pageToken?"&pageToken="+encodeURIComponent(pageToken):"");
    var res=UrlFetchApp.fetch(url,{method:"get",headers:getAuthHeader_(),muteHttpExceptions:true});
    if(res.getResponseCode()!==200) throw new Error("Backup อ่าน "+collectionName+" ไม่สำเร็จ");
    var body=JSON.parse(res.getContentText());
    (body.documents||[]).forEach(function(doc){docs.push({id:doc.name.split('/').pop(),fields:doc.fields||{},updateTime:doc.updateTime||""});});
    pageToken=body.nextPageToken||"";
    if(pageToken && seen[pageToken]) throw new Error("Backup pagination ไม่สมบูรณ์");
    seen[pageToken]=true;
  }while(pageToken);
  return docs;
}
function validateBackupBundle_(bundle, sourceProjectId) {
  if(!bundle || bundle.schemaVersion!==2 || bundle.complete!==true || bundle.projectId!==(sourceProjectId||PROJECT_ID) || !bundle.collections || !bundle.scriptProperties || !Array.isArray(bundle.assets)) throw new Error("ไฟล์นี้ไม่ใช่ Backup v2 ที่ครบถ้วนของโปรเจกต์นี้");
  if(backupJsonDigest_({collections:bundle.collections,scriptProperties:bundle.scriptProperties,assets:bundle.assets,assetFolderId:bundle.assetFolderId})!==bundle.digest) throw new Error("Backup checksum ไม่ตรง");
  var names=Object.keys(bundle.collections);
  if(names.length!==BACKUP_COLLECTIONS.length || names.some(function(n){return BACKUP_COLLECTIONS.indexOf(n)<0;})) throw new Error("Backup มีชุดข้อมูลไม่ครบหรือมีชุดข้อมูลที่ไม่อนุญาต");
  BACKUP_COLLECTIONS.forEach(function(n){
    var docs=bundle.collections[n],seen=Object.create(null);
    if(!Array.isArray(docs)) throw new Error("Backup collection ไม่ถูกต้อง");
    docs.forEach(function(doc){if(!doc||typeof doc.id!=="string"||!doc.id||doc.id.indexOf('/')>=0||seen[doc.id]||!doc.fields||typeof doc.fields!=="object"||Array.isArray(doc.fields)) throw new Error("Backup document ไม่ถูกต้อง");seen[doc.id]=true;});
  });
  var assets={};bundle.assets.forEach(function(asset){
    if(!asset || typeof asset.originalId!=="string" || typeof asset.backupId!=="string" || !/^[a-f0-9]{64}$/.test(asset.digest)||assets[asset.originalId])throw new Error("Backup asset ไม่ถูกต้อง");
    var file=DriveApp.getFileById(asset.backupId);assertPrivateBackupItem_(file);
    if(backupDigest_(file.getBlob().getBytes())!==asset.digest)throw new Error("รูปใน Backup checksum ไม่ตรง");
    assets[asset.originalId]=asset;
  });
  bundle.collections.Product_Images.forEach(function(doc){imageDataFromFields_(doc.fields).ids.forEach(function(id){if(!id||!assets[id])throw new Error("Backup รูปสินค้าไม่ครบ");});});
  if(bundle.collections.Master_Users.some(function(doc){return String(parseFirestoreValue_(doc.fields.Totp_Enabled))==="true";})&&!bundle.scriptProperties.AUTH_MASTER_KEY)throw new Error("Backup ไม่มีคีย์สำหรับกู้คืน TOTP");
  return assets;
}


function validDocumentId_(id) {return typeof id === "string" && id.length>0 && id.length<=500 && id.indexOf("/")<0 && id!=="." && id!==".." && !/^__.*__$/.test(id);}

function validBusinessNumber_(value, minimum, strictlyPositive) {
  if(typeof value!=="number" && typeof value!=="string")return false;
  if(typeof value==="string" && !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value.trim()))return false;
  var number=Number(value);return isFinite(number) && number<=Number.MAX_SAFE_INTEGER && (strictlyPositive ? number>minimum : number>=minimum);
}

// Use the decimal form of the numbers so quantities such as 0.3 - 0.1 remain 0.2.
// The stock form and the Firestore commit use this same calculation.
function addStockQuantity_(left, right) {
  if (!Number.isFinite(left) || !Number.isFinite(right)) return NaN;
  if (Number.isSafeInteger(left) && Number.isSafeInteger(right)) return left + right;
  function parts(value) {
    var scientific = String(value).split("e"), decimal = scientific[0].split(".");
    return {units:BigInt(decimal.join("")), scale:(decimal[1] || "").length - Number(scientific[1] || 0)};
  }
  var a = parts(left), b = parts(right), scale = Math.max(a.scale,b.scale);
  var ten = BigInt(10);
  var units = a.units * ten ** BigInt(scale-a.scale) + b.units * ten ** BigInt(scale-b.scale);
  return Number(String(units) + "e" + String(-scale));
}

function stockQuantityWrite_(code, before, delta, after, updateTime) {
  if (!updateTime) throw Error("ตรวจสอบเวอร์ชันสต๊อกไม่สำเร็จ");
  var name = fsDocPath_("Master_Products", code), currentDocument = {updateTime:updateTime};
  if (Number.isSafeInteger(before) && Number.isSafeInteger(delta)) {
    return {transform:{document:name,fieldTransforms:[{fieldPath:"Current_Stock",increment:{doubleValue:delta}}]},currentDocument:currentDocument};
  }
  return {update:{name:name,fields:{Current_Stock:{doubleValue:after}}},updateMask:{fieldPaths:["Current_Stock"]},currentDocument:currentDocument};
}

function canonicalBackupValue_(value) {
  if(Array.isArray(value))return value.map(canonicalBackupValue_);
  if(value && typeof value === "object"){var out=Object.create(null);Object.keys(value).sort().forEach(function(k){out[k]=canonicalBackupValue_(value[k]);});return out;}
  return value;
}


// Fixed-size durable rate buckets: no raw usernames, emails, tokens or client-provided IPs.
var AUTH_RATE_POLICIES = {login:[20,600,300],forgot:[3,900,60],reset:[12,900,180],verify:[30,900,300],force:[12,900,180]};
function allowAuthRequest_(kind, subject) {
  var policy=AUTH_RATE_POLICIES[kind],lock=LockService.getScriptLock();
  if(!policy || !lock.tryLock(1500))return false;
  try {
    var props=PropertiesService.getScriptProperties(),now=Date.now();
    var bytes=Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,String(subject||'').trim().toLowerCase());
    var slot=(bytes[0]+256)%128;
    var keys=['auth_rate_'+kind+'_global','auth_rate_'+kind+'_'+slot];
    var limits=[policy[2],policy[0]],values={};
    for(var i=0;i<keys.length;i++){
      var raw=props.getProperty(keys[i]),state=raw?JSON.parse(raw):null;
      if(!state || now-state.start>=policy[1]*1000 || now<state.start)state={start:now,count:0};
      if(state.count>=limits[i])return false;
      state.count++;values[keys[i]]=JSON.stringify(state);
    }
    props.setProperties(values);return true;
  } catch(e) {return false;} finally {lock.releaseLock();}
}
function recordFailedLogin_(docId) {
  for(var attempt=0;attempt<4;attempt++){
    var user=readAuthUser_(docId);
    if(user.Status!=='Active')return {ok:false};
    if(new Date(user.Locked_Until).getTime()>Date.now())return {ok:true,locked:true};
    var count=Number(user.Failed_Attempts)||0,locked=count+1>=AUTH_MAX_ATTEMPTS;
    var fields={Failed_Attempts:locked?0:count+1};
    if(locked)fields.Locked_Until=new Date(Date.now()+AUTH_LOCK_MINUTES*60000).toISOString();
    if(updateUserFields_(docId,fields,user.updateTime))return {ok:true,locked:locked};
  }
  return {ok:false};
}
function storePasswordResetToken_(user) {
  var token=Utilities.getUuid()+'-'+Utilities.getUuid();
  CacheService.getScriptCache().put('pwreset_'+token,JSON.stringify({username:user.Username,docId:user.docId,
    sessionVersion:String(user.Session_Version||''),passwordHash:user.Password_Hash,expiresAt:Date.now()+RESET_TOKEN_MINUTES*60000}),RESET_TOKEN_MINUTES*60);
  return token;
}
function resetTokenUser_(data) {
  if(!data.docId || !data.passwordHash || !data.expiresAt || Date.now()>=data.expiresAt)throw new Error('ลิงก์หมดอายุ กรุณาขอลิงก์ใหม่');
  var user=readAuthUser_(data.docId);
  if(user.Status!=='Active' || user.Username!==data.username || user.Password_Hash!==data.passwordHash ||
    String(user.Session_Version||'')!==String(data.sessionVersion||''))throw new Error('ลิงก์ถูกใช้หรือบัญชีเปลี่ยนแปลงแล้ว กรุณาขอลิงก์ใหม่');
  return user;
}



function collectionGeneration_(name) {return PropertiesService.getScriptProperties().getProperty('cache_gen_'+name)||'0';}
function normalizedDuplicateKey_(value) {return String(value==null?'':value).normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();}
function hasNormalizedDuplicate_(collection,field,value,docId,memo) {
  var key=normalizedDuplicateKey_(value);if(!key)return false;
  // Equality query must succeed even when a cache exists. The legacy scan covers case/space variants.
  if(queryByEqualityField_(collection,field,String(value).trim()).some(function(d){return d.id!==docId;}))return true;
  var generation=collectionGeneration_(collection),docs=memo&&memo.generation===generation?memo.docs:null;
  if(!docs){docs=fetchCollectionDocsCached_(collection);if(memo){memo.generation=generation;memo.docs=docs;}}
  return docs.some(function(d){return d.id!==docId && normalizedDuplicateKey_(parseFirestoreValue_((d.fields||{})[field]))===key;});
}



function businessDate_(instant) {return new Date((instant?new Date(instant):new Date()).getTime()+7*3600000).toISOString().slice(0,10);}
function addCalendarDays_(value,days) {
  if(!validDateOnly_(value) || !Number.isInteger(Number(days)))throw new Error('วันที่หรือจำนวนวันไม่ถูกต้อง');
  var date=new Date(value+'T00:00:00Z');date.setUTCDate(date.getUTCDate()+Number(days));return date.toISOString().slice(0,10);
}
function backupScriptProperties_() {
  var props=PropertiesService.getScriptProperties().getProperties();
  Object.keys(props).forEach(function(key){if(/^(cache_gen_|cache_structure_|auth_rate_|read_rate_|SYY_BACKUP_)/.test(key))delete props[key];});return props;
}
function documentReferenceExists_(collection,field,id,operator) {return queryByEqualityField_(collection,field,id,1,operator).length>0;}
function assertDeleteAllowed_(collection,id,document) {
  var f=document.fields||{},productFields={Master_Brands:'Brand_ID',Master_Categories:'Category_ID',Master_Vendors:'Default_Vendor_ID',Master_Zones:'Zone_ID'};
  function blocked(){throw new Error('ข้อมูลนี้ถูกอ้างอิงหรือมีประวัติธุรกรรม ไม่สามารถลบได้ กรุณาปิดใช้งานหรือเก็บไว้เป็นประวัติ');}
  if(productFields[collection] && documentReferenceExists_('Master_Products',productFields[collection],id))blocked();
  if(collection==='Master_Vendors' && documentReferenceExists_('Purchase_Orders','Vendor_ID',id))blocked();
  if(collection==='Master_Customers' && documentReferenceExists_(QUOTATION_COLLECTION,'Customer_ID',id))blocked();
  if(collection==='Master_Cars'){
    if(documentReferenceExists_('Master_Products','Car_ID',id)||documentReferenceExists_('Master_Products','Car_IDs',id,'ARRAY_CONTAINS'))blocked();
  }
  if(collection==='Master_Products'){
    var stock=parseFirestoreValue_(f.Current_Stock);
    if(stock!=='' && (!isFinite(Number(stock)) || Number(stock)!==0))blocked();
    if(documentReferenceExists_('Stock_Movements','Product_Code',id))blocked();
    ['Purchase_Orders',QUOTATION_COLLECTION].forEach(function(name){
      var rows=fetchAllPagesRaw_(name);if(!rows.ok)throw new Error('ตรวจสอบประวัติสินค้าไม่สำเร็จ');
      if(rows.docs.some(function(d){var items=JSON.parse(parseFirestoreValue_((d.fields||{}).Items_JSON)||'[]');if(!Array.isArray(items))throw new Error('ประวัติไม่สมบูรณ์');return items.some(function(it){return it.productCode===id;});}))blocked();
    });
  }
  if(collection==='Purchase_Orders'){
    var items=JSON.parse(parseFirestoreValue_(f.Items_JSON)||'[]'),receipts=JSON.parse(parseFirestoreValue_(f.Receipts_JSON)||'[]');
    if(!Array.isArray(items)||!Array.isArray(receipts))throw new Error('ประวัติใบสั่งซื้อไม่สมบูรณ์');
    if(['PartiallyReceived','Received'].indexOf(parseFirestoreValue_(f.Status))>=0 || receipts.length || items.some(function(it){return Number(it.receivedQty||0)!==0;}))blocked();
    if(documentReferenceExists_('Stock_Movements','Ref_No',id))blocked();
  }
}



var referenceMutationLocked_=false;
function withReferenceMutationLock_(worker) {
  if(referenceMutationLocked_)return worker();
  var lock=LockService.getScriptLock();if(!lock.tryLock(5000))return {success:false,message:'มีรายการอื่นกำลังบันทึก กรุณาลองใหม่'};
  referenceMutationLocked_=true;
  try{return worker();}finally{referenceMutationLocked_=false;lock.releaseLock();}
}



function authUserFromDoc_(doc) {
  var fields=doc.fields||{},user={docId:doc.id||doc.name.split('/').pop(),updateTime:doc.updateTime};
  Object.keys(fields).forEach(function(key){user[key]=parseFirestoreValue_(fields[key]);});
  user.Totp_Enabled=String(user.Totp_Enabled)==='true';user.Must_Change_Password=String(user.Must_Change_Password)==='true';user.Session_Version=String(user.Session_Version||'');return user;
}
function findAuthUser_(field,value) {
  var original=String(value||'').trim(),normalized=original.toLowerCase();if(!normalized || normalized.length>256)return null;
  var cache=CacheService.getScriptCache(),key='auth_lookup_'+PROJECT_ID+'_'+field+'_'+Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,normalized));
  var cached=cache.get(key);
  if(cached){
    try{var user=readAuthUser_(cached);if(String(user[field]||'').trim().toLowerCase()===normalized)return user;}catch(e){if(!/ไม่พบ/.test(e.message))throw e;}
    cache.remove(key);
  }
  var docs=queryByEqualityField_(AUTH_USERS_COLLECTION,field,normalized);
  if(!docs.length && original!==normalized)docs=queryByEqualityField_(AUTH_USERS_COLLECTION,field,original);
  var match=docs.find(function(doc){return String(parseFirestoreValue_((doc.fields||{})[field])||'').trim().toLowerCase()===normalized;});
  if(match){cache.put(key,match.id,21600);return authUserFromDoc_(match);}
  // Only legacy mixed-case identities need a scan. Cache an ID-only index independent of security counters.
  var indexKey='auth_legacy_index_'+PROJECT_ID,raw=cache.get(indexKey),index;
  if(raw)index=JSON.parse(raw);
  else {
    var fetched=fetchAllPagesRaw_(AUTH_USERS_COLLECTION);if(!fetched.ok)throw new Error('ค้นหาบัญชีไม่สำเร็จ');
    index=fetched.docs.map(function(doc){return {id:doc.id,Username:String(parseFirestoreValue_((doc.fields||{}).Username)||'').trim().toLowerCase(),Email:String(parseFirestoreValue_((doc.fields||{}).Email)||'').trim().toLowerCase()};});
    var serialized=JSON.stringify(index);if(Utilities.newBlob(serialized).getBytes().length<80000)cache.put(indexKey,serialized,21600);
  }
  var legacy=index.find(function(item){return item[field]===normalized;});if(!legacy)return null;
  var fresh=readAuthUser_(legacy.id);if(String(fresh[field]||'').trim().toLowerCase()!==normalized)return null;
  cache.put(key,legacy.id,21600);return fresh;
}
function purchaseOrderDto_(document,vendorMap) {
  var f=document.fields||{},vendorId=parseFirestoreValue_(f.Vendor_ID)||'',v=vendorMap&&vendorMap[vendorId]||{};
  return {poId:document.id||document.name.split('/').pop(),vendorId:vendorId,vendorName:v.name||v.Vendor_name||vendorId,
    vendorEmail:v.email||v.Email||'',vendorPhone:v.phone||v.Phone||'',vendorContact:v.contact||v.Contact_name||'',vendorAddress:v.address||v.Address||'',vendorTaxId:v.taxId||v.Tax_ID||'',vendorBranch:v.branch||v.Branch||'',
    orderDate:parseFirestoreValue_(f.Order_Date)||'',status:parseFirestoreValue_(f.Status)||'Pending',note:parseFirestoreValue_(f.Note)||'',
    items:JSON.parse(parseFirestoreValue_(f.Items_JSON)||'[]'),receipts:JSON.parse(parseFirestoreValue_(f.Receipts_JSON)||'[]'),totalQty:Number(parseFirestoreValue_(f.Total_Qty)||0),totalAmount:Number(parseFirestoreValue_(f.Total_Amount)||0)};
}
function getPurchaseOrderById_(id){
 var doc=readExistingDocument_('Purchase_Orders',id),vendorId=parseFirestoreValue_((doc.fields||{}).Vendor_ID),vendors={};
 if(vendorId){var list=readProductReferenceDocs_({Master_Vendors:[vendorId]}).Master_Vendors;if(list.length){var vendor={};Object.keys(list[0].fields||{}).forEach(function(key){vendor[key]=parseFirestoreValue_(list[0].fields[key]);});vendors[vendorId]=vendor;}}
 return purchaseOrderDto_(Object.assign({id:id},doc),vendors);
}



// Bounded pages share one Firestore snapshot; a cursor never means a complete total.
function queryDocumentPage_(collection,dateField,yearFilter,options) {
  options=options||{};
  var year=yearFilter==='all'?'all':String(parseInt(yearFilter,10)||Number(businessDate_().slice(0,4))+543);
  if(year!=='all'&&(!/^\d{4}$/.test(year)||Number(year)<2400||Number(year)>3000))throw new Error('ปีไม่ถูกต้อง');
  var size=Number(options.pageSize||50);if(!Number.isInteger(size)||size<1||size>200)throw new Error('ขนาดหน้าไม่ถูกต้อง');
  var search=options.search||{},number=String(search.number||'').trim(),from=String(search.from||''),to=String(search.to||'');
  if(number.length>120||/[\x00-\x1f]/.test(number))throw new Error('เลขเอกสารไม่ถูกต้อง');
  [from,to].forEach(function(value){if(value&&(!/^\d{4}-\d{2}-\d{2}$/.test(value)||isNaN(Date.parse(value+'T00:00:00Z'))||new Date(value+'T00:00:00Z').toISOString().slice(0,10)!==value))throw new Error('วันที่ไม่ถูกต้อง');});
  if(from&&to&&from>to)throw new Error('วันที่เริ่มต้องไม่เกินวันที่สิ้นสุด');
  var low=from,high=to;
  if(year!=='all'){var y=Number(year)-543;low=low&&low>y+'-01-01'?low:y+'-01-01';high=high&&high<y+'-12-31'?high:y+'-12-31';}
  var criteria=JSON.stringify({number:number,from:from,to:to}),prefix='projects/'+PROJECT_ID+'/databases/(default)/documents/'+collection+'/';
  // Exact numbers use their existing single-field index; date-only searches use the existing date index.
  // Applying dates to bounded exact-number pages avoids requiring a new composite index or backfill.
  var numberField={Master_Tax_Invoice:'Invoice_No',Quotations:'Quote_No',Purchase_Orders:'__name__'}[collection];
  var q={from:[{collectionId:collection}],orderBy:number?[{field:{fieldPath:'__name__'},direction:'ASCENDING'}]:[{field:{fieldPath:dateField},direction:'DESCENDING'},{field:{fieldPath:'__name__'},direction:'DESCENDING'}],limit:size+1},body={structuredQuery:q};
  if(number){if(!numberField)throw new Error('ไม่รองรับการค้นหาเลขเอกสาร');if(numberField==='__name__'&&number.indexOf('/')>=0)throw new Error('เลขใบสั่งซื้อไม่ถูกต้อง');q.where={fieldFilter:{field:{fieldPath:numberField},op:'EQUAL',value:numberField==='__name__'?{referenceValue:prefix+number}:{stringValue:number}}};}
  else {var filters=[];if(low)filters.push({fieldFilter:{field:{fieldPath:dateField},op:'GREATER_THAN_OR_EQUAL',value:{stringValue:low}}});if(high)filters.push({fieldFilter:{field:{fieldPath:dateField},op:'LESS_THAN_OR_EQUAL',value:{stringValue:high}}});if(filters.length)q.where=filters.length===1?filters[0]:{compositeFilter:{op:'AND',filters:filters}};}
  if(options.cursor){try{
    var cursor=JSON.parse(Utilities.newBlob(Utilities.base64Decode(String(options.cursor))).getDataAsString());
    if(cursor.collection!==collection||cursor.year!==year||(cursor.criteria||JSON.stringify({number:'',from:'',to:''}))!==criteria||!/^\d{4}-\d{2}-\d{2}$/.test(cursor.date)||typeof cursor.name!=='string'||cursor.name.indexOf(prefix)!==0||cursor.name.slice(prefix.length).indexOf('/')>=0||!cursor.readTime||isNaN(Date.parse(cursor.readTime))||Date.now()-Date.parse(cursor.readTime)>3300000||Date.parse(cursor.readTime)>Date.now()+60000)throw new Error('invalid');
    body.readTime=cursor.readTime;q.startAt={before:false,values:number?[{referenceValue:cursor.name}]:[{stringValue:cursor.date},{referenceValue:cursor.name}]};
  }catch(e){throw new Error('หน้าข้อมูลหมดอายุหรือไม่ถูกต้อง กรุณาค้นหาใหม่หรือรีเฟรชรายการ');}}
  var res=UrlFetchApp.fetch('https://firestore.googleapis.com/v1/projects/'+PROJECT_ID+'/databases/(default)/documents:runQuery',{method:'post',headers:getAuthHeader_(),payload:JSON.stringify(body),muteHttpExceptions:true});
  if(res.getResponseCode()!==200)throw new Error('โหลดหน้าข้อมูลไม่สำเร็จ กรุณาลองใหม่หรือรีเฟรชรายการ');
  var rows=JSON.parse(res.getContentText()),docs=[],readTime=body.readTime||'';
  rows.forEach(function(row){if(row.document)docs.push(row.document);if(!readTime&&row.readTime)readTime=row.readTime;});
  var more=docs.length>size;docs=docs.slice(0,size);var next='';
  if(more){if(!readTime)throw new Error('ไม่พบเวลายืนยันหน้าข้อมูล');var last=docs[docs.length-1];next=Utilities.base64Encode(JSON.stringify({collection:collection,year:year,criteria:criteria,date:parseFirestoreValue_(last.fields[dateField]),name:last.name,readTime:readTime}));}
  if(number)docs=docs.filter(function(doc){var date=parseFirestoreValue_(doc.fields[dateField]);return (!low||date>=low)&&(!high||date<=high);});
  return {docs:docs,pageInfo:{hasMore:more,nextCursor:next,readTime:readTime,year:year,search:{number:number,from:from,to:to},complete:!more}};
}
function getPendingPurchaseOrderSummary_(readTime, vendors){
  var codes=Object.create(null),pendingCount=0,orders=Object.create(null);
  var statuses=['Pending','Ordered','PartiallyReceived'];
  var fields=['Status','Items_JSON','Vendor_ID','Order_Date','Total_Qty','Total_Amount'];
  var body={structuredQuery:{from:[{collectionId:'Purchase_Orders'}],
    where:{fieldFilter:{field:{fieldPath:'Status'},op:'IN',value:{arrayValue:{values:statuses.map(function(s){return {stringValue:s};})}}}},
    select:{fields:fields.map(function(key){return {fieldPath:key};})}}};
  if(readTime)body.readTime=readTime;
  var res=UrlFetchApp.fetch('https://firestore.googleapis.com/v1/projects/'+PROJECT_ID+'/databases/(default)/documents:runQuery',
    {method:'post',headers:getAuthHeader_(),payload:JSON.stringify(body),muteHttpExceptions:true});
  if(res.getResponseCode()!==200)throw new Error('ตรวจใบสั่งซื้อค้างไม่สำเร็จ');
  JSON.parse(res.getContentText()).forEach(function(row){
    if(!row.document)return;
    var po=purchaseOrderDto_(row.document,vendors);
    if(po.status==='Pending')pendingCount++;
    po.codes=[];
    po.items.forEach(function(it){
      if(Number(it.qty)>Number(it.receivedQty||0)){codes[it.productCode]=true;po.codes.push(it.productCode);}
    });
    po.summaryOnly=true;
    orders[po.poId]=po;
  });
  return {codes:codes,pendingCount:pendingCount,orders:orders};
}

// One-time legacy counter seeding must include numbers whose document date was edited.
function readDocumentNumberSeeds_(collection,numberField){
 var query={structuredQuery:{from:[{collectionId:collection}],select:{fields:[{fieldPath:numberField}]}}};
 var res=UrlFetchApp.fetch('https://firestore.googleapis.com/v1/projects/'+PROJECT_ID+'/databases/(default)/documents:runQuery',{method:'post',headers:getAuthHeader_(),payload:JSON.stringify(query),muteHttpExceptions:true});if(res.getResponseCode()!==200)throw new Error('ตรวจเลขเอกสารเดิมไม่สำเร็จ');
 return JSON.parse(res.getContentText()).filter(function(row){return row.document;}).map(function(row){return {id:row.document.name.split('/').pop(),fields:row.document.fields||{}};});
}

// Cache a complete, validated reference set without pretending a subset is a
// full collection. Generation invalidation and projection remain unchanged.
function readProductReferenceDocs_(references,projected){
 var allowed=['Master_Brands','Master_Categories','Master_Vendors','Master_Zones','Master_Cars'],normalized={};
 Object.keys(references).sort().forEach(function(collection){
  var ids=references[collection];
  if(allowed.indexOf(collection)<0||!Array.isArray(ids))throw new Error('ชุดข้อมูลอ้างอิงไม่ถูกต้อง');
  ids=Array.from(new Set(ids.filter(Boolean))).sort();
  if(ids.length>2000||ids.some(function(id){return typeof id!=='string'||!validDocumentId_(id);}))throw new Error('ข้อมูลอ้างอิงสินค้าไม่ถูกต้อง');
  if(ids.length)normalized[collection]=ids;
 });
 var scopes=Object.keys(normalized);if(!scopes.length)return readProductReferenceDocsUncached_(references,projected);
 var key='product-reference-v1:'+readCacheKey_(JSON.stringify([!!projected,normalized]));
 var cached=cachedReadResult_(key,scopes,120000,function(){return readProductReferenceDocsUncached_(normalized,projected);}),result={};
 Object.keys(references).forEach(function(collection){result[collection]=cached[collection]||[];});return result;
}
function readProductReferenceDocsUncached_(references,projected){
 var result={},requests=[],groups=[],fields={Master_Brands:['Brand_Name'],Master_Categories:['Category_Name'],Master_Vendors:['Vendor_name'],Master_Zones:['Area','Build','Floor','Rack_no','Rack_Level'],Master_Cars:['Brand','Model','Year','Type_Car','Model_Code']};
 Object.keys(references).forEach(function(collection){
   if(!Object.prototype.hasOwnProperty.call(fields,collection))throw new Error('ชุดข้อมูลอ้างอิงไม่ถูกต้อง');
   var ids=Array.from(new Set(references[collection].filter(Boolean)));if(ids.length>2000||ids.some(function(id){return typeof id!=='string'||!validDocumentId_(id);}))throw new Error('ข้อมูลอ้างอิงสินค้าไม่ถูกต้อง');
   var cached=ids.length?peekCollectionDocsCache_(collection):[];result[collection]=[];
   if(cached!==null){result[collection]=cached.filter(function(doc){return ids.indexOf(doc.id)>=0;});return;}
   if(ids.length===1&&!projected){groups.push({collection:collection,ids:ids,single:true});requests.push({url:'https://firestore.googleapis.com/v1/'+fsDocPath_(collection,ids[0]),method:'get',headers:getAuthHeader_(),muteHttpExceptions:true});return;}
   for(var i=0;i<ids.length;i+=100){var batch=ids.slice(i,i+100),body={documents:batch.map(function(id){return fsDocPath_(collection,id);})};if(projected)body.mask={fieldPaths:fields[collection]};groups.push({collection:collection,ids:batch});requests.push({url:'https://firestore.googleapis.com/v1/projects/'+PROJECT_ID+'/databases/(default)/documents:batchGet',method:'post',headers:getAuthHeader_(),muteHttpExceptions:true,payload:JSON.stringify(body)});}
 });
 if(requests.length)UrlFetchApp.fetchAll(requests).forEach(function(res,i){
   var group=groups[i],seen=Object.create(null);if(group.single&&res.getResponseCode()===404)return;
   if(res.getResponseCode()!==200)throw new Error('โหลดข้อมูลอ้างอิงสินค้าไม่สำเร็จ');
   var rows=JSON.parse(res.getContentText());if(group.single)rows=[{found:rows}];rows.forEach(function(row){var name=row.found&&row.found.name||row.missing||'',id=name.split('/').pop();if(group.ids.indexOf(id)<0||name!==fsDocPath_(group.collection,id)||seen[id])throw new Error('ข้อมูลอ้างอิงสินค้าไม่ครบ');seen[id]=true;if(row.found)result[group.collection].push({id:id,fields:row.found.fields||{},updateTime:row.found.updateTime||''});});
   if(group.ids.some(function(id){return !seen[id];}))throw new Error('ข้อมูลอ้างอิงสินค้าไม่ครบ');
 });
 // Apply the same field contract to collection-cache hits and remote replies.
 // Never let a warm full reference cache broaden a projected product response.
 if(projected)Object.keys(result).forEach(function(collection){result[collection]=result[collection].map(function(doc){var projectedFields={};fields[collection].forEach(function(key){if(Object.prototype.hasOwnProperty.call(doc.fields||{},key))projectedFields[key]=doc.fields[key];});return {id:doc.id,fields:projectedFields,updateTime:doc.updateTime||''};});});
 return result;
}
