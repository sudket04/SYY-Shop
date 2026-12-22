// ==========================================
// ★ Master — Tax Invoice
// ==========================================
var TAX_INVOICE_SELLER = {
  name    : "บริษัท ส.ยืนยงอะไหล่ยนต์ จำกัด",
  branch  : "สำนักงานใหญ่ 000",
  address : "82-86 หมู่ที่ 3 ตำบลพยุหะ อำเภอพยุหะคีรี จังหวัดนครสวรรค์",
  taxId   : "0605563000707"
};

function calcTaxInvoiceTotals_(items) {
  // The invoice template also uses this function. Round each displayed line to
  // satang, sum those lines, then round VAT once on that subtotal.
  function decimal(value) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
    var parts = String(value).match(/^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/);
    var fraction = parts[2] || '';
    return {digits:BigInt(parts[1]+fraction),exponent:Number(parts[3] || 0)-fraction.length};
  }
  // Apps Script's save parser rejects BigInt literals such as 2 followed by n.
  var two = BigInt(2), ten = BigInt(10);
  function roundRatio(value, divisor) {return (value + divisor / two) / divisor;}
  var subtotal = BigInt(0), lineTotals = [], maxCents = BigInt(4503599627370495);
  for (var i=0;i<items.length;i++) {
    var qty = decimal(items[i].qty), price = decimal(items[i].unitPrice);
    if (!qty || !price) return null;
    var cents = qty.digits * price.digits, exponent = qty.exponent + price.exponent + 2;
    if (exponent >= 0) cents *= ten ** BigInt(exponent);
    else cents = roundRatio(cents, ten ** BigInt(-exponent));
    subtotal += cents;
    if (subtotal > maxCents) return null;
    lineTotals.push(Number(cents) / 100);
  }
  var vat = roundRatio(subtotal * BigInt(7),BigInt(100)), total = subtotal + vat;
  if (total > maxCents) return null;
  return {subtotal:Number(subtotal)/100,vat:Number(vat)/100,total:Number(total)/100,lineTotals:lineTotals};
}

function isValidBusinessDate_(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  var date = new Date(value + "T00:00:00Z");
  return !isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

var TAX_INVOICE_PREFIX = "SYY";

function buildInvoiceNoForMonth_(invoiceDateStr, runningNumber) {
  var d = invoiceDateStr ? new Date(invoiceDateStr + "T00:00:00") : new Date();
  if (isNaN(d.getTime())) d = new Date();
  var mm = String(d.getMonth() + 1).padStart(2, '0');
  var yyBuddhist = String(d.getFullYear() + 543).slice(-2);
  return TAX_INVOICE_PREFIX + " " + String(runningNumber).padStart(4, '0') + "/" + mm + "/" + yyBuddhist;
}

// ★ ใช้เป็น key ของตัวนับเลขที่เอกสารราย "เดือน" (ดู nextRunningNumber_) — mm-yy พ.ศ. เช่น "09-69"
function docPeriodKey_(dateStr) {
  var d = dateStr ? new Date(dateStr + "T00:00:00") : new Date();
  if (isNaN(d.getTime())) d = new Date();
  var mm = String(d.getMonth() + 1).padStart(2, '0');
  var yyBuddhist = String(d.getFullYear() + 543).slice(-2);
  return mm + "-" + yyBuddhist;
}

function getNextInvoiceRunningNumber_(invoiceDateStr, excludeDocId) {
  var targetSuffix = buildInvoiceNoForMonth_(invoiceDateStr, 1).split('/').slice(1).join('/');
  var fetched = {ok:true,docs:readDocumentNumberSeeds_('Master_Tax_Invoice','Invoice_No')};
  var maxNum = 0;
  if (fetched.ok) {
    fetched.docs.forEach(function(doc) {
      if (doc.id === excludeDocId) return;
      var f = doc.fields || {};
      var no = String(parseFirestoreValue_(f.Invoice_No) || "");
      var m = no.match(/^SYY\s+(\d+)\/(\d{2}\/\d{2})$/);
      if (m && m[2] === targetSuffix) {
        var num = parseInt(m[1], 10);
        if (num > maxNum) maxNum = num;
      }
    });
  }
  return maxNum + 1;
}

function documentEditConflict_() {
  return {success:false, title:"ข้อมูลเปลี่ยนแปลง", message:"กรุณารีเฟรชเอกสารล่าสุดก่อนแก้ไขอีกครั้ง ข้อมูลในร่างยังอยู่"};
}

function documentCreateRequest_(type, d, username) {
  if (!d.requestId || d.docId) return null;
  if (typeof d.requestId !== "string" || !/^[A-Za-z0-9-]{8,80}$/.test(d.requestId)) throw Error("รหัสคำขอไม่ถูกต้อง");
  var digest = hashPassword_(d.requestId, type + ":" + username).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return {id:"Request_" + type + "_" + digest, fingerprint:hashPassword_(JSON.stringify(canonicalRequest_(d)), digest)};
}

function replayDocumentCreate_(request, collection, resultKey, mapper) {
  var receipt;
  try { receipt = readExistingDocument_(DOC_NO_RESERVATION_COLLECTION, request.id); }
  catch (e) { if (e.httpStatus === 404) return null; throw e; }
  var fields = receipt.fields || {};
  if (!safeEquals_(parseFirestoreValue_(fields.Request_Fingerprint) || "", request.fingerprint))
    return {success:false, requestConflict:true, message:"รหัสคำขอนี้ถูกใช้กับข้อมูลอื่นแล้ว กรุณาตรวจสอบทะเบียนก่อนทำรายการใหม่"};
  var id = parseFirestoreValue_(fields.Document_ID), number = parseFirestoreValue_(fields.Doc_No);
  var result = {success:true, id:id, replayed:true, message:"บันทึกเอกสาร " + number + " ไว้แล้ว"};
  try {
    var doc = readExistingDocument_(collection, id);
    result[resultKey] = mapper(doc);
    result.updateTime = doc.updateTime;
    // A lost commit response can interrupt the normal year registration.
    var isQuote = resultKey === "quotation";
    var date = isQuote ? result.quotation.quoteDate : resultKey === 'invoice' ? result.invoice.invoiceDate : '';
    if (isValidBusinessDate_(date)) {
      var yearBE = Number(date.slice(0,4)) + 543;
      if (appendYearMeta_(isQuote ? QUOTATION_YEARS_ID : TAX_INVOICE_YEARS_ID, yearBE, isQuote ? discoverQuotationYears_ : null))
        clearCollectionCache_(collection);
    }
  } catch (e) {
    result.refreshWarning = "รายการนี้เคยบันทึกแล้ว กรุณารีเฟรชเพื่อตรวจสอบเลขที่ " + number;
  }
  return result;
}

function commitDocumentCreate_(request, collection, prefix, type, number, fields, resultKey, mapper) {
  var numberId = number && type + "__" + number.replace(/[^A-Za-z0-9]/g, "_");
  for (var attempt = 0; attempt < 2; attempt++) {
    var id = allocateNextAutoId_(collection, prefix, attempt > 0);
    var doc = {name:fsDocPath_(collection,id), fields:mapToFirestoreFields_(fields)};
    var receipt = {Doc_No:number||id, Document_ID:id, Request_Fingerprint:request.fingerprint, Reserved_At:new Date().toISOString()};
    try {
      var writes=[
        {update:doc,currentDocument:{exists:false}},
        {update:{name:fsDocPath_(DOC_NO_RESERVATION_COLLECTION,request.id),fields:mapToFirestoreFields_(receipt)},currentDocument:{exists:false}}
      ];
      if(numberId)writes.push({update:{name:fsDocPath_(DOC_NO_RESERVATION_COLLECTION,numberId),fields:mapToFirestoreFields_({Doc_No:number,Reserved_At:receipt.Reserved_At})},currentDocument:{exists:false}});
      var result = fsCommit_(writes, true);
      if (result.ok) {
        var version = ((result.writeResults || [])[0] || {}).updateTime || "";
        return {success:true, id:id, updateTime:version, message:"บันทึกข้อมูลเรียบร้อย"};
      }
      var replay = replayDocumentCreate_(request, collection, resultKey, mapper);
      if (replay) return replay;
      if (result.status >= 500) return {success:false, uncertain:true, message:"ยังไม่ทราบผลการบันทึก กรุณาตรวจทะเบียนก่อนทำรายการใหม่"};
      if (!isPreconditionFailure_(result.message) && !/ALREADY_EXISTS/.test(result.message))
        return {success:false, message:"บันทึกเอกสารไม่สำเร็จ กรุณาลองใหม่"};
    } catch (e) {
      try {
        var recovered = replayDocumentCreate_(request, collection, resultKey, mapper);
        if (recovered) return recovered;
      } catch (ignored) {}
      return {success:false, uncertain:true, message:"ยังไม่ทราบผลการบันทึก กรุณาตรวจทะเบียนก่อนทำรายการใหม่"};
    }
  }
  return {success:false, numberConflict:true};
}

function saveTaxInvoice_(d, callerUsername) {
  d = d || {};
  var items = Array.isArray(d.items) ? d.items : [];
  if (!items.length) {
    return { success: false, title: "ข้อมูลไม่ครบ", message: "กรุณาเพิ่มรายการสินค้า/บริการอย่างน้อย 1 รายการ" };
  }
  if (items.some(function(it) {
    return !it || !String(it.name || "").trim() ||
      !validBusinessNumber_(it.qty,0,true) || !validBusinessNumber_(it.unitPrice,0,false);
  })) return {success:false, message:"รายการสินค้าต้องมีชื่อ จำนวนมากกว่า 0 และราคาตั้งแต่ 0 ขึ้นไป"};
  var cleanItems = items.map(function(it) {
    return {
      name      : String(it.name).trim(),
      qty       : Number(it.qty),
      unit      : String(it.unit || "").trim(),
      unitPrice : Number(it.unitPrice)
    };
  });

  if (!String(d.buyerName || "").trim()) {
    return { success: false, title: "ข้อมูลไม่ครบ", message: "กรุณากรอกชื่อผู้ซื้อ" };
  }

  var buyerTaxId = String(d.buyerTaxId || "").replace(/\D/g, '');
  if (buyerTaxId && buyerTaxId.length !== 13) {
    return { success: false, title: "ข้อมูลไม่ถูกต้อง", message: "เลขผู้เสียภาษีของผู้ซื้อต้องมี 13 หลัก (กรอกมา " + buyerTaxId.length + " หลัก)" };
  }

  var totals = calcTaxInvoiceTotals_(cleanItems);
  if (!totals) return {success:false,message:'ยอดใบกำกับภาษีเกินขอบเขตที่รองรับ'};
  cleanItems.forEach(function(item,index){item.lineTotal=totals.lineTotals[index];});

  var invoiceDate = String(d.invoiceDate || "").trim() || businessDate_();
  if (!isValidBusinessDate_(invoiceDate)) {
    return { success:false, message:"วันที่ใบกำกับภาษีไม่ถูกต้อง" };
  }

  var request = documentCreateRequest_("TaxInvoice", d, callerUsername || getCurrentUsername_());
  if (request) {
    var replay = replayDocumentCreate_(request, "Master_Tax_Invoice", "invoice", mapTaxInvoiceQueryDoc_);
    if (replay) return replay;
  }
  var invoiceNo = "";
  var existingDoc = null;
  if (d.docId) {
    try {
      existingDoc = readExistingDocument_("Master_Tax_Invoice", d.docId);
      if (d.expectedUpdateTime !== undefined && d.expectedUpdateTime !== existingDoc.updateTime) return documentEditConflict_();
      invoiceNo = parseFirestoreValue_((existingDoc.fields || {}).Invoice_No) || "";
      if (!invoiceNo) return { success:false, message:"ไม่พบเลขที่เอกสารเดิม กรุณาตรวจสอบก่อนแก้ไข" };
    } catch (e) {
      return { success:false, message:e.message };
    }
  }

  var dataObject = {
    Invoice_Date  : invoiceDate,
    Buyer_Name    : String(d.buyerName    || "").trim(),
    Buyer_Address : String(d.buyerAddress || "").trim(),
    Buyer_Tax_ID  : buyerTaxId,
    Buyer_Branch  : String(d.buyerBranch === undefined && existingDoc
      ? parseFirestoreValue_((existingDoc.fields || {}).Buyer_Branch) || ""
      : d.buyerBranch || "").trim() || "ไม่ระบุ",
    Items_JSON    : JSON.stringify(cleanItems),
    Subtotal      : totals.subtotal,
    Vat_Amount    : totals.vat,
    Grand_Total   : totals.total,
    Note          : String(d.note || "")
  };

  var invoiceYearBE = new Date(invoiceDate + "T00:00:00").getFullYear() + 543;

  if (d.docId && invoiceNo) {
    dataObject.Invoice_No = invoiceNo;
    var editRes = saveMasterData_("Master_Tax_Invoice", "TX", d.docId, dataObject, null, {updateTime:existingDoc.updateTime});
    if (editRes.success) {
      try { updateTaxInvoiceYearsMeta_(invoiceYearBE); } catch (metaError) { editRes.refreshWarning="เอกสารบันทึกแล้ว แต่ปีในรายการยังไม่อัปเดต กรุณาแจ้งผู้ดูแลระบบ"; }
      editRes.invoice = mapTaxInvoiceQueryDoc_({name:"Master_Tax_Invoice/" + editRes.id, fields:mapToFirestoreFields_(dataObject),updateTime:editRes.updateTime});
    }
    return editRes;
  }

  var periodKey = docPeriodKey_(invoiceDate);
  var lastErr = "";
  for (var attempt = 0; attempt < 10; attempt++) {
    // ★ FIX (โควตา Firestore Reads): ใช้ตัวนับแทนการสแกน Master_Tax_Invoice ทั้ง collection ทุกครั้ง
    //   (ดูคำอธิบายเต็มที่ nextRunningNumber_) — seedFn (getNextInvoiceRunningNumber เดิม) จะถูกเรียก
    //   แค่ครั้งเดียวตอนตัวนับของเดือนนี้ยังไม่เคยถูกสร้างเท่านั้น
    var runningNum = nextRunningNumber_("TaxInvoice", periodKey, function() {
      return getNextInvoiceRunningNumber_(invoiceDate, d.docId || null);
    });
    if(runningNum===null)return {success:false,message:'ระบบเลขเอกสารไม่พร้อม กรุณาลองใหม่ภายหลัง'};
    var candidateNo = buildInvoiceNoForMonth_(invoiceDate, runningNum);

    // ★ จองเลขที่แบบ atomic ก่อนบันทึกจริง — กันเลขซ้ำเมื่อมีคนออกใบกำกับภาษีพร้อมกัน (ดู reserveDocNo_)
    if (!request && !reserveDocNo_("TaxInvoice", candidateNo)) continue;

    dataObject.Invoice_No = candidateNo;
    var res = request ? commitDocumentCreate_(request,"Master_Tax_Invoice","TX","TaxInvoice",candidateNo,dataObject,"invoice",mapTaxInvoiceQueryDoc_)
      : saveMasterData_("Master_Tax_Invoice", "TX", d.docId || null, dataObject, null);
    if (res.numberConflict) continue;
    if (res.replayed || res.uncertain) return res;
    if (res.success) {
      try { updateTaxInvoiceYearsMeta_(invoiceYearBE); } catch (metaError) { res.refreshWarning="เอกสารบันทึกแล้ว แต่ปีในรายการยังไม่อัปเดต กรุณาแจ้งผู้ดูแลระบบ"; }
      res.invoice = mapTaxInvoiceQueryDoc_({name:"Master_Tax_Invoice/" + res.id, fields:mapToFirestoreFields_(dataObject),updateTime:res.updateTime});
      return res;
    }
    lastErr = res.message;
    if (String(res.message || "").indexOf("ALREADY_EXISTS") === -1 &&
        String(res.message || "").indexOf("409") === -1) {
      break;
    }
  }
  return { success: false, title: "ล้มเหลว", message: lastErr || "ไม่สามารถออกเลขที่ใบกำกับภาษีได้ กรุณาลองอีกครั้ง" };
}

var META_COLLECTION      = "Meta_Counters";
var TAX_INVOICE_YEARS_ID = "tax_invoice_years";

function updateTaxInvoiceYearsMeta_(yearBE) { appendYearMeta_(TAX_INVOICE_YEARS_ID,yearBE);clearCollectionCache_('Master_Tax_Invoice'); }

function getTaxInvoiceAvailableYears_() {return cachedReadResult_('document-years:invoice',['Master_Tax_Invoice'],120000,getTaxInvoiceAvailableYearsUncached_);}
function getTaxInvoiceAvailableYearsUncached_() {
  try {
    var url = "https://firestore.googleapis.com/v1/projects/" + PROJECT_ID
            + "/databases/(default)/documents/" + META_COLLECTION + "/" + TAX_INVOICE_YEARS_ID;
    var res = UrlFetchApp.fetch(url, { method: "get", headers: getAuthHeader_(), muteHttpExceptions: true });
    if (res.getResponseCode() !== 200 && res.getResponseCode() !== 404) throw new Error("โหลดปีเอกสารไม่สำเร็จ");
    if (res.getResponseCode() === 200) {
      var doc = JSON.parse(res.getContentText());
      var years = parseFirestoreValue_((doc.fields || {}).Years) || [];
      years = years.map(function(y) { return parseInt(y, 10); }).sort(function(a, b) { return b - a; });
      if (years.length) return years;
    }
  } catch (e) {
    throw e;
  }
  return [new Date().getFullYear() + 543];
}

function mapTaxInvoiceQueryDoc_(doc) {
  var f = doc.fields || {};
  var items = [];
  try { items = JSON.parse(parseFirestoreValue_(f.Items_JSON) || "[]"); } catch (e) { items = []; }
  return {
    id           : doc.name.split('/').pop(),
    updateTime   : doc.updateTime || "",
    invoiceNo    : parseFirestoreValue_(f.Invoice_No)    || "",
    invoiceDate  : parseFirestoreValue_(f.Invoice_Date)  || "",
    buyerName    : parseFirestoreValue_(f.Buyer_Name)    || "",
    buyerAddress : parseFirestoreValue_(f.Buyer_Address) || "",
    buyerTaxId   : String(parseFirestoreValue_(f.Buyer_Tax_ID) || ""),
    buyerBranch  : parseFirestoreValue_(f.Buyer_Branch)  || "",
    items        : items,
    subtotal     : parseFloat(parseFirestoreValue_(f.Subtotal)    || 0),
    vatAmount    : parseFloat(parseFirestoreValue_(f.Vat_Amount)  || 0),
    grandTotal   : parseFloat(parseFirestoreValue_(f.Grand_Total) || 0),
    note         : parseFirestoreValue_(f.Note) || ""
  };
}

function getTaxInvoiceListByYear_(yearBE){var out=[],cursor='';do{var p=getTaxInvoiceListData_(yearBE,{pageSize:200,cursor:cursor});out=out.concat(p.invoices);cursor=p.pageInfo.nextCursor;}while(cursor);return out;}

// ★ FIX (โควตา Firestore Reads): ใช้ตอนเลือกมุมมอง "ทั้งหมด" (ทุกปีรวมกัน) — เดิมสแกนทั้ง
//   Master_Tax_Invoice โดยไม่จำกัด (โตไม่มีที่สิ้นสุดตามอายุร้าน) เปลี่ยนเป็น runQuery + orderBy +
//   limit (เอาล่าสุดก่อน) เหมือน getActivityLog/getStockMovements — ครอบคลุมการใช้งานจริงเกือบทั้งหมด
//   เพราะร้านที่ออกใบกำกับภาษีเกิน 1,500 ใบสะสม ปกติจะกรองดูทีละปีอยู่แล้วไม่ได้ใช้มุมมอง "ทั้งหมด" นี้
function getTaxInvoiceList_(){var out=[],cursor='';do{var p=getTaxInvoiceListData_('all',{pageSize:200,cursor:cursor});out=out.concat(p.invoices);cursor=p.pageInfo.nextCursor;}while(cursor);return out;}

function getTaxInvoiceListData_(yearFilter,options){var page=queryDocumentPage_('Master_Tax_Invoice','Invoice_Date',yearFilter,options);return {invoices:page.docs.map(function(doc){return mapTaxInvoiceQueryDoc_(doc);}),pageInfo:page.pageInfo,availableYears:options&&(options.cursor||(options.search&&(options.search.number||options.search.from||options.search.to)))?undefined:getTaxInvoiceAvailableYears_()};}

function getTaxInvoicePageData_(yearFilter,options){options=options||{};validateDocumentSections_(options);var result=options.editorOnly?{}:getTaxInvoiceListData_(yearFilter,options);if(!options.deferSections)documentPageSections_(result,options);result.seller=TAX_INVOICE_SELLER;return result;}
function validateDocumentSections_(options){['editorOnly','deferSections'].forEach(function(k){if(options[k]!=null&&typeof options[k]!=='boolean')throw Error('ตัวเลือกโหลดเอกสารไม่ถูกต้อง');});if(options.editorOnly&&options.deferSections)throw Error('ตัวเลือกโหลดเอกสารขัดแย้งกัน');}

// Reuse only sections actually held by this caller, with a hard age that validation cannot extend.
function clientSectionReusable_(prior,version,scopes,age){
  return version!==null&&prior&&prior.version===version&&Number.isFinite(prior.loadedAt)&&prior.loadedAt<=Date.now()&&Date.now()-prior.loadedAt<age&&clientReadExpiry_(scopes,age)>Date.now()&&!(executionReadContext_&&executionReadContext_.refreshScopes.some(function(s){return scopes.indexOf(s)>=0;}));
}
function documentPageSections_(result,options){
  options=options||{};var known=options.sectionVersions||{},versions={};
  if(typeof known!=='object'||Array.isArray(known))throw new Error('เวอร์ชันข้อมูลหน้าเอกสารไม่ถูกต้อง');
  [{key:'products',source:'Master_Products',scopes:PRODUCT_CATALOG_SCOPES,age:300000,load:function(){return options.compactCatalog?packProductCatalog_(getProductCatalogRows_()):getAllProducts_();}},
   {key:'customers',source:'Master_Customers',scopes:['Master_Customers'],age:600000,load:getCustomersFull_}].forEach(function(section){
    var version=null;try{version=readCacheVersion_(section.scopes);}catch(ignored){}
    var prior=known[section.key],canReuse=options.compactCatalog&&clientSectionReusable_(prior,version,section.scopes,section.age);
    if(canReuse){versions[section.key]=prior;return;}
    result[section.key]=section.load();
    if(version!==null){if(readCacheVersion_(section.scopes)!==version)throw new Error('ข้อมูลเปลี่ยนระหว่างโหลด กรุณาลองใหม่');
      try{var source=JSON.parse(CacheService.getScriptCache().get(collectionCacheBaseKey_(section.source)+'__manifest')||'null');if(source&&Number.isFinite(source.expiresAt))versions[section.key]={version:version,loadedAt:Math.min(Date.now(),source.expiresAt-cacheTtlForCollection_(section.source)*1000)};}catch(ignored){}
    }
  });
  result.sectionVersions=versions;
}

function deleteTaxInvoice_(docId) { return deleteFirestoreDocument_("Master_Tax_Invoice", docId); }

// ==========================================
// ★ Master — Quotation (ใบเสนอราคา)
//   ขอบเขตจริง (ตัดจากดีไซน์ต้นฉบับที่มี Reservation/ATP/Sales Order/Credit Limit
//   ออกไปทั้งหมด — ระบบยังไม่มี collection พวกนั้นจริง เอกสารนี้จึง "ไม่กระทบสต๊อก"
//   ทุกกรณี ตรงตามที่ดีไซน์ต้นฉบับตั้งใจไว้จริงๆ อยู่แล้ว)
// ==========================================
var QUOTATION_COLLECTION = "Quotations";
var QUOTATION_PREFIX     = "QT";
var QUOTATION_MARGIN_MIN = 15;   // % กำไรขั้นต้นขั้นต่ำก่อนเตือน (แจ้งเตือนอย่างเดียว ไม่บล็อกการบันทึก)
var QUOTATION_STATUSES   = ["ร่าง", "ส่งลูกค้าแล้ว", "ปิดงาน-ขายสำเร็จ", "ยกเลิก/ไม่ได้งาน"];

function calcQuoteTotals_(items, discPctRaw) {
  var subtotal = 0, costTotal = 0;
  (items || []).forEach(function(it) {
    var qty   = parseFloat(it.qty)       || 0;
    var price = parseFloat(it.unitPrice) || 0;
    var cost  = parseFloat(it.costPrice) || 0;
    subtotal  += qty * price;
    costTotal += qty * cost;
  });
  var discPct    = Math.max(0, Math.min(100, parseFloat(discPctRaw) || 0));
  var discAmount = Math.round(subtotal * discPct) / 100;
  var afterDisc  = Math.round((subtotal - discAmount) * 100) / 100;
  var vat        = Math.round(afterDisc * 0.07 * 100) / 100;
  var grandTotal = Math.round((afterDisc + vat) * 100) / 100;
  var profit     = Math.round((afterDisc - costTotal) * 100) / 100;
  var marginPct  = afterDisc > 0 ? Math.round((profit / afterDisc) * 1000) / 10 : 0;
  return {
    subtotal   : Math.round(subtotal * 100) / 100,
    discPct    : discPct,
    discAmount : discAmount,
    afterDisc  : afterDisc,
    vat        : vat,
    grandTotal : grandTotal,
    costTotal  : Math.round(costTotal * 100) / 100,
    profit     : profit,
    marginPct  : marginPct
  };
}

function buildQuoteNoForMonth_(quoteDateStr, runningNumber) {
  var d = quoteDateStr ? new Date(quoteDateStr + "T00:00:00") : new Date();
  if (isNaN(d.getTime())) d = new Date();
  var mm = String(d.getMonth() + 1).padStart(2, '0');
  var yyBuddhist = String(d.getFullYear() + 543).slice(-2);
  return QUOTATION_PREFIX + " " + String(runningNumber).padStart(4, '0') + "/" + mm + "/" + yyBuddhist;
}

function getNextQuoteRunningNumber_(quoteDateStr, excludeDocId) {
  var targetSuffix = buildQuoteNoForMonth_(quoteDateStr, 1).split('/').slice(1).join('/');
  var fetched = {ok:true,docs:readDocumentNumberSeeds_(QUOTATION_COLLECTION,'Quote_No')};
  var maxNum = 0;
  if (fetched.ok) {
    fetched.docs.forEach(function(doc) {
      if (doc.id === excludeDocId) return;
      var f = doc.fields || {};
      var no = String(parseFirestoreValue_(f.Quote_No) || "");
      var m = no.match(/^QT\s+(\d+)\/(\d{2}\/\d{2})$/);
      if (m && m[2] === targetSuffix) {
        var num = parseInt(m[1], 10);
        if (num > maxNum) maxNum = num;
      }
    });
  }
  return maxNum + 1;
}

/**
 * บันทึกใบเสนอราคา — สแนปช็อตข้อมูลลูกค้า ณ เวลาที่เสนอ (กันข้อมูลลูกค้าเปลี่ยนย้อนหลัง
 * เหมือน saveTaxInvoice) แก้ไขซ้ำ (มี d.docId) จะคงเลขที่เดิม/สถานะเดิม/ผู้สร้างเดิมไว้
 * เพราะ saveMasterData ใช้ PATCH แบบเขียนทับทั้งฉบับ — ฟิลด์ไหนไม่ส่งไปจะหาย
 */
function saveQuotation_(d, callerUsername) {
  d = d || {};
  var user = callerUsername || getCurrentUsername_();
  var request = documentCreateRequest_("Quotation", d, user);
  if (request) {
    var replay = replayDocumentCreate_(request, QUOTATION_COLLECTION, "quotation", mapQuotationDoc_);
    if (replay) return replay;
  }
  var items = Array.isArray(d.items) ? d.items : [];
  if (items.length > 200 || items.some(function(it) {
    return !it || !validDocumentId_(it.productCode) || !validBusinessNumber_(it.qty,0,true) ||
      !validBusinessNumber_(it.unitPrice,0,false) ||
      !validBusinessNumber_(it.costPrice == null || it.costPrice === "" ? 0 : it.costPrice,0,false);
  })) return {success:false, message:"รายการสินค้าต้องมีจำนวนมากกว่า 0 และราคาตั้งแต่ 0 ขึ้นไป"};
  var cleanItems = items.map(function(it) {
    return {
      productCode : String(it.productCode).trim(),
      productName : String(it.productName || "").trim(),
      partNumber  : String(it.partNumber  || "").trim(),
      qty         : Number(it.qty),
      unitPrice   : Number(it.unitPrice),
      costPrice   : Number(it.costPrice || 0)
    };
  });
  if (!cleanItems.length) {
    return { success: false, title: "ข้อมูลไม่ครบ", message: "กรุณาเพิ่มรายการสินค้าอย่างน้อย 1 รายการ" };
  }
  if (!validDocumentId_(d.customerId)) {
    return { success: false, title: "ข้อมูลไม่ครบ", message: "กรุณาเลือกลูกค้า" };
  }

  var existingDoc = null;
  if (d.docId) {
    try { existingDoc = readExistingDocument_(QUOTATION_COLLECTION, d.docId); }
    catch (e) { return {success:false, message:e.message}; }
    if (d.expectedUpdateTime !== undefined && d.expectedUpdateTime !== existingDoc.updateTime) return documentEditConflict_();
  }
  var ef = existingDoc ? existingDoc.fields || {} : {};
  // Preserve the customer snapshot when editing the same document/customer.
  var cust = existingDoc && parseFirestoreValue_(ef.Customer_ID) === d.customerId ? {
    Customer_Name:parseFirestoreValue_(ef.Customer_Name) || "",
    Customer_Type:parseFirestoreValue_(ef.Customer_Type) || "",
    Address:parseFirestoreValue_(ef.Customer_Address) || "",
    Tax_ID:parseFirestoreValue_(ef.Customer_Tax_ID) || "",
    Branch:parseFirestoreValue_(ef.Customer_Branch) || "",
    Phone:parseFirestoreValue_(ef.Customer_Phone) || ""
  } : getCustomerById_(d.customerId);
  if (!cust) return { success: false, title: "ไม่พบข้อมูล", message: "ไม่พบลูกค้ารายนี้ในระบบ — อาจถูกลบไปแล้ว" };

  var quoteDate  = String(d.quoteDate || "").trim() || businessDate_();
  if (!isValidBusinessDate_(quoteDate)) {
    return {success:false, message:"วันที่ใบเสนอราคาไม่ถูกต้อง"};
  }
  var validDays  = parseInt(d.validDays, 10) || 15;
  var validUntil = addCalendarDays_(quoteDate,validDays);

  var totals = calcQuoteTotals_(cleanItems, d.discPct);
  var nowIso = new Date().toISOString();

  var quoteNo = "", status = "ร่าง", createdUser = user, createdAt = nowIso;
  if (existingDoc) {
    quoteNo     = parseFirestoreValue_(ef.Quote_No) || "";
    if (!quoteNo) return {success:false, message:"ไม่พบเลขที่เอกสารเดิม กรุณาตรวจสอบก่อนแก้ไข"};
    status      = parseFirestoreValue_(ef.Status) || "ร่าง";
    createdUser = parseFirestoreValue_(ef.User) || user;
    createdAt   = parseFirestoreValue_(ef.Timestamp) || nowIso;
  }

  var dataObject = {
    Quote_Date       : quoteDate,
    Valid_Days       : validDays,
    Valid_Until      : validUntil,
    Customer_ID      : d.customerId,
    Customer_Name    : cust.Customer_Name,
    Customer_Type    : cust.Customer_Type,
    Customer_Address : cust.Address,
    Customer_Tax_ID  : cust.Tax_ID,
    Customer_Branch  : cust.Branch,
    Customer_Phone   : cust.Phone,
    Vehicle_Note     : String(d.vehicleNote || "").trim(),
    Customer_PO      : String(d.customerPo  || "").trim(),
    Items_JSON       : JSON.stringify(cleanItems),
    Disc_Pct         : totals.discPct,
    Subtotal         : totals.subtotal,
    Disc_Amount      : totals.discAmount,
    Vat_Amount       : totals.vat,
    Grand_Total      : totals.grandTotal,
    Cost_Total       : totals.costTotal,
    Profit_Total     : totals.profit,
    Margin_Pct       : totals.marginPct,
    Status           : status,
    Note             : String(d.note || "").trim(),
    User             : createdUser,
    Timestamp        : createdAt,
    Updated_At       : nowIso
  };

  var quoteYearBE = new Date(quoteDate + "T00:00:00").getFullYear() + 543;

  if (d.docId && quoteNo) {
    dataObject.Quote_No = quoteNo;
    var editRes = saveMasterData_(QUOTATION_COLLECTION, QUOTATION_PREFIX, d.docId, dataObject, null, {updateTime:existingDoc.updateTime});
    if (editRes.success) {
      try { updateQuotationYearsMeta_(quoteYearBE); } catch (metaError) { editRes.refreshWarning="เอกสารบันทึกแล้ว แต่ปีในรายการยังไม่อัปเดต กรุณาแจ้งผู้ดูแลระบบ"; }
      var savedFields = Object.assign({}, ef, mapToFirestoreFields_(dataObject));
      editRes.quotation = mapQuotationDoc_({id:editRes.id, fields:savedFields,updateTime:editRes.updateTime});
    }
    return editRes;
  }

  var periodKey = docPeriodKey_(quoteDate);
  var lastErr = "";
  for (var attempt = 0; attempt < 10; attempt++) {
    // ★ FIX (โควตา Firestore Reads): ใช้ตัวนับแทนการสแกน Quotation ทั้ง collection ทุกครั้ง
    //   (ดูคำอธิบายเต็มที่ nextRunningNumber_) — seedFn (getNextQuoteRunningNumber เดิม) จะถูกเรียก
    //   แค่ครั้งเดียวตอนตัวนับของเดือนนี้ยังไม่เคยถูกสร้างเท่านั้น
    var runningNum = nextRunningNumber_("Quotation", periodKey, function() {
      return getNextQuoteRunningNumber_(quoteDate, d.docId || null);
    });
    if(runningNum===null)return {success:false,message:'ระบบเลขเอกสารไม่พร้อม กรุณาลองใหม่ภายหลัง'};
    var candidateNo = buildQuoteNoForMonth_(quoteDate, runningNum);

    // ★ จองเลขที่แบบ atomic ก่อนบันทึกจริง — กันเลขซ้ำเมื่อมีคนออกใบเสนอราคาพร้อมกัน (ดู reserveDocNo_)
    if (!request && !reserveDocNo_("Quotation", candidateNo)) continue;

    dataObject.Quote_No = candidateNo;
    var res = request ? commitDocumentCreate_(request,QUOTATION_COLLECTION,QUOTATION_PREFIX,"Quotation",candidateNo,dataObject,"quotation",mapQuotationDoc_)
      : saveMasterData_(QUOTATION_COLLECTION, QUOTATION_PREFIX, d.docId || null, dataObject, null);
    if (res.numberConflict) continue;
    if (res.replayed || res.uncertain) return res;
    if (res.success) {
      try { updateQuotationYearsMeta_(quoteYearBE); } catch (metaError) { res.refreshWarning="เอกสารบันทึกแล้ว แต่ปีในรายการยังไม่อัปเดต กรุณาแจ้งผู้ดูแลระบบ"; }
      res.quotation = mapQuotationDoc_({id:res.id, fields:mapToFirestoreFields_(dataObject),updateTime:res.updateTime});
      return res;
    }
    lastErr = res.message;
    if (String(res.message || "").indexOf("ALREADY_EXISTS") === -1 &&
        String(res.message || "").indexOf("409") === -1) {
      break;
    }
  }
  return { success: false, title: "ล้มเหลว", message: lastErr || "ไม่สามารถออกเลขที่ใบเสนอราคาได้ กรุณาลองอีกครั้ง" };
}

function mapQuotationDoc_(doc) {
  var f = doc.fields || {};
  var id = doc.id || doc.name.split('/').pop();
  var items = [];
  try { items = JSON.parse(parseFirestoreValue_(f.Items_JSON) || "[]"); } catch (e) {}
  return {
    id              : id,
    updateTime      : doc.updateTime || "",
    quoteNo         : parseFirestoreValue_(f.Quote_No)          || id,
    quoteDate       : parseFirestoreValue_(f.Quote_Date)        || "",
    validUntil      : parseFirestoreValue_(f.Valid_Until)       || "",
    validDays       : parseFloat(parseFirestoreValue_(f.Valid_Days)) || 0,
    customerId      : parseFirestoreValue_(f.Customer_ID)       || "",
    customerName    : parseFirestoreValue_(f.Customer_Name)     || "",
    customerType    : parseFirestoreValue_(f.Customer_Type)     || "",
    customerAddress : parseFirestoreValue_(f.Customer_Address)  || "",
    customerTaxId   : parseFirestoreValue_(f.Customer_Tax_ID)   || "",
    customerBranch  : parseFirestoreValue_(f.Customer_Branch)   || "",
    customerPhone   : parseFirestoreValue_(f.Customer_Phone)    || "",
    vehicleNote     : parseFirestoreValue_(f.Vehicle_Note)      || "",
    customerPo      : parseFirestoreValue_(f.Customer_PO)       || "",
    items           : items,
    discPct         : parseFloat(parseFirestoreValue_(f.Disc_Pct))     || 0,
    subtotal        : parseFloat(parseFirestoreValue_(f.Subtotal))     || 0,
    discAmount      : parseFloat(parseFirestoreValue_(f.Disc_Amount))  || 0,
    vat             : parseFloat(parseFirestoreValue_(f.Vat_Amount))   || 0,
    grandTotal      : parseFloat(parseFirestoreValue_(f.Grand_Total))  || 0,
    costTotal       : parseFloat(parseFirestoreValue_(f.Cost_Total))   || 0,
    profit          : parseFloat(parseFirestoreValue_(f.Profit_Total)) || 0,
    marginPct       : parseFloat(parseFirestoreValue_(f.Margin_Pct))   || 0,
    status          : parseFirestoreValue_(f.Status)    || "ร่าง",
    note            : parseFirestoreValue_(f.Note)      || "",
    user            : parseFirestoreValue_(f.User)      || "",
    timestamp       : parseFirestoreValue_(f.Timestamp) || "",
    updatedAt       : parseFirestoreValue_(f.Updated_At)|| "",
    stockIssued     : parseFirestoreValue_(f.Stock_Issued) === "true",
    stockIssueDoc   : parseFirestoreValue_(f.Stock_Issue_Doc) || "",
    stockIssueBillNo: parseFirestoreValue_(f.Stock_Issue_Bill_No) || "",
    stockIssuedBy   : parseFirestoreValue_(f.Stock_Issued_By) || "",
    stockIssuedAt   : parseFirestoreValue_(f.Stock_Issued_At) || ""
  };
}

// ★ FIX (โควตา Firestore Reads): ใช้ตอนเลือกมุมมอง "ทั้งหมด" (ทุกปีรวมกัน) — เดิมสแกนทั้ง
//   collection โดยไม่จำกัด (โตไม่มีที่สิ้นสุดตามอายุร้าน) เปลี่ยนเป็น runQuery + orderBy + limit
//   (เอาล่าสุดก่อน) เหมือน getTaxInvoiceList — ใช้งานปกติควรกรองดูทีละปีผ่าน getQuotationListByYear แทน
function getQuotationList_(){var out=[],cursor='';do{var p=getQuotationListData_('all',{pageSize:200,cursor:cursor});out=out.concat(p.quotations);cursor=p.pageInfo.nextCursor;}while(cursor);return out;}

// ★ FIX (โควตา Firestore Reads): กรองเฉพาะใบเสนอราคาของปีที่เลือกด้วย range query บน Quote_Date
//   ฝั่ง server เลย (pattern เดียวกับ getTaxInvoiceListByYear) แทนการอ่านทั้งหมดมากรองฝั่ง client
function getQuotationListByYear_(yearBE){var out=[],cursor='';do{var p=getQuotationListData_(yearBE,{pageSize:200,cursor:cursor});out=out.concat(p.quotations);cursor=p.pageInfo.nextCursor;}while(cursor);return out;}

var QUOTATION_YEARS_ID = "quotation_years";

// ★ เก็บรายชื่อปี (พ.ศ.) ที่มีใบเสนอราคาอยู่จริง ไว้ใช้สร้างตัวเลือกปีในหน้าเว็บ (pattern เดียวกับ
//   updateTaxInvoiceYearsMeta_ ของใบกำกับภาษี) — เรียกครั้งเดียวตอนบันทึกสำเร็จ ไม่ใช่ทุกครั้งที่โหลดหน้า
function updateQuotationYearsMeta_(yearBE) { appendYearMeta_(QUOTATION_YEARS_ID,yearBE,discoverQuotationYears_);clearCollectionCache_('Quotations'); }

function getQuotationAvailableYears_() {return cachedReadResult_('document-years:quotation',['Quotations'],120000,getQuotationAvailableYearsUncached_);}
function getQuotationAvailableYearsUncached_() {
  try {
    var url = "https://firestore.googleapis.com/v1/projects/" + PROJECT_ID
            + "/databases/(default)/documents/" + META_COLLECTION + "/" + QUOTATION_YEARS_ID;
    var res = UrlFetchApp.fetch(url, { method: "get", headers: getAuthHeader_(), muteHttpExceptions: true });
    if (res.getResponseCode() !== 200 && res.getResponseCode() !== 404) throw new Error("โหลดปีเอกสารไม่สำเร็จ");
    if (res.getResponseCode() === 200) {
      var doc = JSON.parse(res.getContentText());
      var years = parseFirestoreValue_((doc.fields || {}).Years) || [];
      years = years.map(function(y) { return parseInt(y, 10); }).sort(function(a, b) { return b - a; });
      if (years.length) return years;
      return discoverQuotationYears_();
    } else if (res.getResponseCode() === 404) {
      // Browsing is read-only, including a legacy database without year metadata.
      // The explicit save path seeds metadata; ordinary reads reuse this cached discovery.
      return discoverQuotationYears_();
    }
  } catch (e) {
    throw e;
  }
  return [new Date().getFullYear() + 543];
}

function discoverQuotationYears_() {
  var seen=Object.create(null),before='',readTime='';
  function query(all){
    var q={from:[{collectionId:QUOTATION_COLLECTION}],select:{fields:[{fieldPath:'Quote_Date'}]}},body={structuredQuery:q};
    if(!all){q.orderBy=[{field:{fieldPath:'Quote_Date'},direction:'DESCENDING'}];q.limit=1;if(before)q.where={fieldFilter:{field:{fieldPath:'Quote_Date'},op:'LESS_THAN',value:{stringValue:before}}};}
    if(readTime)body.readTime=readTime;
    var response=UrlFetchApp.fetch('https://firestore.googleapis.com/v1/projects/'+PROJECT_ID+'/databases/(default)/documents:runQuery',{method:'post',headers:getAuthHeader_(),payload:JSON.stringify(body),muteHttpExceptions:true});
    if(response.getResponseCode()!==200)throw new Error('อ่านปีใบเสนอราคาไม่ครบ กรุณาลองใหม่');
    var rows=JSON.parse(response.getContentText());if(!Array.isArray(rows))throw new Error('ข้อมูลปีใบเสนอราคาไม่ถูกต้อง');
    rows.forEach(function(row){if(!readTime&&row.readTime)readTime=row.readTime;});var docs=rows.filter(function(row){return row.document;}).map(function(row){return row.document;});
    if(docs.length&&!isFinite(Date.parse(readTime)))throw new Error('ไม่พบเวลายืนยันปีใบเสนอราคา');return docs;
  }
  function add(date){if(!validDateOnly_(date))return;var year=Number(date.slice(0,4))+543;if(year<2400||year>3000)throw new Error('ปีใบเสนอราคาไม่ถูกต้อง');seen[year]=true;}
  // Skip directly to the preceding year: one returned document per distinct year.
  // Malformed legacy dates retain the old skip behavior via a date-only projection.
  for(var i=0;i<602;i++){
    var docs=query(false);if(!docs.length)break;var date=parseFirestoreValue_((docs[0].fields||{}).Quote_Date);
    if(!validDateOnly_(date)){query(true).forEach(function(doc){add(parseFirestoreValue_((doc.fields||{}).Quote_Date));});break;}
    add(date);var next=date.slice(0,4)+'-01-01';if(before&&next>=before)throw new Error('ปีใบเสนอราคาวนซ้ำ');before=next;
  }
  var years=Object.keys(seen).map(Number).sort(function(a,b){return b-a;});return years.length?years:[Number(businessDate_().slice(0,4))+543];
}

// ★ FIX (โควตา Firestore Reads): รับ yearFilter เพิ่ม — ค่าเริ่มต้น (ไม่ส่ง/undefined) ใช้ปีปัจจุบัน
//   แทนการดึงใบเสนอราคาทั้งหมดทุกปีเหมือนเดิม (getQuotationList เต็มยังเรียกได้ถ้าส่ง "all" มาชัดเจน)
function getQuotationListData_(yearFilter,options){var page=queryDocumentPage_('Quotations','Quote_Date',yearFilter,options);return {quotations:page.docs.map(mapQuotationDoc_),pageInfo:page.pageInfo,availableYears:options&&(options.cursor||(options.search&&(options.search.number||options.search.from||options.search.to)))?undefined:getQuotationAvailableYears_()};}

function getQuotationPageData_(yearFilter,options){options=options||{};validateDocumentSections_(options);var result=options.editorOnly?{}:getQuotationListData_(yearFilter,options);if(!options.deferSections)documentPageSections_(result,options);result.seller=TAX_INVOICE_SELLER;result.marginMin=QUOTATION_MARGIN_MIN;result.statuses=QUOTATION_STATUSES;return result;}

function updateQuotationStatus_(docId, status, expectedUpdateTime) {
  if (QUOTATION_STATUSES.indexOf(status) === -1) {
    return { success: false, title: "ไม่ถูกต้อง", message: "สถานะไม่ถูกต้อง" };
  }
  try {
    var version = expectedUpdateTime || readExistingDocument_(QUOTATION_COLLECTION, docId).updateTime;
    var res = saveMasterData_(QUOTATION_COLLECTION, QUOTATION_PREFIX, docId,
      { Status: status, Updated_At: new Date().toISOString() }, null, { updateTime: version });
    if (res.success) res.message = "เปลี่ยนสถานะเรียบร้อย";
    return res;
  } catch (e) {
    return { success: false, title: "ข้อผิดพลาด", message: e.message };
  }
}

function deleteQuotation_(docId) { return deleteFirestoreDocument_(QUOTATION_COLLECTION, docId); }

/**
 * ★ ทำเครื่องหมายว่าใบเสนอราคานี้ถูกตัดสต๊อกไปแล้ว (เรียกจากหน้าตัดสต๊อกหลังยืนยันตัดสต๊อกสำเร็จ
 *   ที่มาจากปุ่ม "ตัดสต๊อกจากใบนี้" ในหน้าใบเสนอราคา) — ใช้ updateMask ให้กระทบแค่ 4 ฟิลด์นี้
 *   ไม่ทับข้อมูลอื่นของใบเสนอราคา (ต่างจาก saveMasterData ที่ PATCH แบบไม่มี updateMask)
 */
function markQuotationStockIssued_(docId, docNo, callerUsername) {
  try{
    var movement=readExistingDocument_(STOCK_MOVEMENT_COLLECTION,String(docNo)+"-1"),fields=movement.fields||{};
    if(parseFirestoreValue_(fields.Quote_Id)!==docId || parseFirestoreValue_(fields.User)!==callerUsername) return {success:false,message:"รายการตัดสต๊อกไม่ตรงกับใบเสนอราคา"};
    var quote=readExistingDocument_(QUOTATION_COLLECTION,docId),f=quote.fields||{};
    if(parseFirestoreValue_(f.Stock_Issued)!=="true") return {success:false,message:"ข้อมูลอ้างอิงการตัดสต๊อกไม่ครบ กรุณาแจ้งผู้ดูแลระบบ"};
    return {success:true};
  }catch(e){return {success:false,message:e.message};}
}
