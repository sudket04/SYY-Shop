// ==========================================
// 22. ★ ระบบสั่งซื้อสินค้า (Purchase Orders)
// ==========================================
function getLowStockProductsForOrder_() {
  return buildLowStockList_(buildVendorMap_());
}

function buildLowStockList_(vendorMap) {
  var result = [];
  try {
    var products = getProductCatalogRows_();
    result = products
      .filter(function(p) { return p.currentStock <= p.minStock; })
      .map(function(p) {
        var v = vendorMap[p.vendorId] || {};
        var suggestedQty = Math.max((p.minStock - p.currentStock), 1);
        return {
          productCode   : p.productCode,
          productName   : p.productName,
          partType      : p.partType,
          brandName     : p.brandName,
          categoryName  : p.categoryName,
          zoneName      : p.zoneName,
          carModel      : p.carModel,
          costPrice     : p.costPrice,
          currentStock  : p.currentStock,
          minStock      : p.minStock,
          suggestedQty  : suggestedQty,
          vendorId      : p.vendorId,
          vendorName    : v.Vendor_name  || p.vendorName || "",
          vendorContact : v.Contact_name || "",
          vendorPhone   : v.Phone        || "",
          vendorEmail   : v.Email        || "",
          vendorAddress : v.Address      || "",
          vendorTaxId   : v.Tax_ID       || "",
          vendorBranch  : v.Branch       || ""
        };
      });
  } catch (e) { console.error("buildLowStockList_ read failed", e); throw e; }
  return result;
}

function savePurchaseOrder_(d, callerUsername) {
  d = d || {};
  if (!validDateOnly_(d.orderDate)) return {success:false, message:"วันที่สั่งซื้อไม่ถูกต้อง"};
  if (["Pending","Ordered"].indexOf(d.status || "Pending") < 0) return {success:false, message:"สถานะใบสั่งซื้อไม่ถูกต้อง"};
  var items = Array.isArray(d.items) ? d.items : [];
  if (!validDocumentId_(d.vendorId)) return { success: false, title: "ข้อมูลไม่ครบ", message: "กรุณาระบุผู้จัดจำหน่าย" };
  if (!items.length) return { success: false, title: "ข้อมูลไม่ครบ", message: "กรุณาเลือกสินค้าอย่างน้อย 1 รายการ" };

  if (items.length > 200 || items.some(function(it) {return !it || !validDocumentId_(it.productCode) || !validBusinessNumber_(it.qty,0,true) || !validBusinessNumber_(it.costPrice,0,false);})) return {success:false, message:"จำนวนและต้นทุนสินค้าต้องถูกต้อง"};
  var request=documentCreateRequest_('PurchaseOrder',d,callerUsername||getCurrentUsername_());
  if(!request)return {success:false,message:'กรุณารีเฟรชหน้าสั่งซื้อเพื่อส่งรายการพร้อมรหัสคำขอ'};
  var replay=replayDocumentCreate_(request,'Purchase_Orders','po',purchaseOrderDto_);
  if(replay)return replay;
  var codes=items.map(function(item){return item.productCode;}),productNames=Object.create(null);
  if(new Set(codes).size!==codes.length)return {success:false,message:'สินค้าซ้ำในใบสั่งซื้อ'};
  try {
    readExistingDocument_("Master_Vendors", d.vendorId);
    var names=codes.map(function(code){return fsDocPath_('Master_Products',code);}),pending=new Set(names);
    var response=UrlFetchApp.fetch(backupEndpoint_()+':batchGet',{method:'post',headers:getAuthHeader_(),contentType:'application/json',payload:JSON.stringify({documents:names,mask:{fieldPaths:['Product_Name']}}),muteHttpExceptions:true});
    if(response.getResponseCode()!==200)throw Error('ตรวจสอบสินค้าก่อนสั่งซื้อไม่สำเร็จ');
    JSON.parse(response.getContentText()).forEach(function(row){
      var found=row.found;
      if(!found||!pending.delete(found.name))throw Error('มีสินค้าหายไปหรือข้อมูลสินค้าไม่ครบ กรุณารีเฟรช');
      var code=found.name.split('/').pop();productNames[code]=parseFirestoreValue_((found.fields||{}).Product_Name)||code;
    });
    if(pending.size)throw Error('ข้อมูลสินค้าไม่ครบ กรุณารีเฟรช');
  } catch (e) {return {success:false, message:e.message};}
  var totalQty = 0, totalAmount = 0;
  items = items.map(function(it) {
    var qty  = Number(it.qty);
    var cost = Number(it.costPrice);
    totalQty    += qty;
    totalAmount += qty * cost;
    return {
      productCode : it.productCode,
      productName : productNames[it.productCode],
      qty         : qty,
      costPrice   : cost,
      receivedQty : 0
    };
  });

  if(!isFinite(totalQty)||!isFinite(totalAmount)||totalQty>Number.MAX_SAFE_INTEGER||totalAmount>Number.MAX_SAFE_INTEGER)return {success:false,message:"จำนวนหรือยอดรวมเกินช่วงที่ระบบรองรับ"};
  var dataObject = {
    Vendor_ID     : String(d.vendorId  || ""),
    Order_Date    : String(d.orderDate || businessDate_()),
    Status        : String(d.status    || "Pending"),
    Items_JSON    : JSON.stringify(items),
    Receipts_JSON : JSON.stringify([]),
    Total_Qty     : totalQty,
    Total_Amount  : totalAmount,
    Note          : String(d.note || "")
  };

  var result=commitDocumentCreate_(request,'Purchase_Orders','PO','PurchaseOrder',null,dataObject,'po',purchaseOrderDto_);
  if(result.numberConflict)return {success:false,message:'ยังจัดสรรเลขใบสั่งซื้อไม่ได้ กรุณาลองอีกครั้ง'};
  if(result.success&&!result.replayed)result.po=purchaseOrderDto_({id:result.id,fields:mapToFirestoreFields_(dataObject)},{});
  return result;
}

function buildVendorMap_() {
  var vendorMap = {};
  getVendorsFull_().forEach(function(v) { vendorMap[v.id] = v; });
  return vendorMap;
}

function getPurchaseOrders_() {
  return buildPurchaseOrderList_(buildVendorMap_());
}

// ★ FIX (โควตา Firestore Reads): เดิมสแกน Purchase_Orders ทั้ง collection ทุกครั้ง (ทั้งหน้า PO เอง
//   และตอน dashboard เรียก getDashboardBootstrap) เปลี่ยนเป็น runQuery + orderBy + limit เหมือนจุดอื่น
function buildPurchaseOrderList_(vendorMap){var out=[],cursor='';do{var page=queryDocumentPage_('Purchase_Orders','Order_Date','all',{pageSize:200,cursor:cursor});out=out.concat(page.docs.map(function(doc){return purchaseOrderDto_({id:doc.name.split('/').pop(),fields:doc.fields},vendorMap);}));cursor=page.pageInfo.nextCursor;}while(cursor);return out;}

function purchasePricesByVendor_(code){
  if(!validDocumentId_(code))throw Error('รหัสสินค้าไม่ถูกต้อง');
  // Only inspect movements for the requested SKU. Resolve receipt references in batches.
  return cachedReadResult_('po-price-v1:'+code,['Purchase_Orders',STOCK_MOVEMENT_COLLECTION],60000,function(){
    var query={from:[{collectionId:STOCK_MOVEMENT_COLLECTION}],
      where:{compositeFilter:{op:'AND',filters:[
        {fieldFilter:{field:{fieldPath:'Product_Code'},op:'EQUAL',value:{stringValue:code}}},
        {fieldFilter:{field:{fieldPath:'Type'},op:'EQUAL',value:{stringValue:'IN'}}}
      ]}},
      select:{fields:['Type','Timestamp','Ref_No'].map(function(name){return {fieldPath:name};})}};
    var res=UrlFetchApp.fetch('https://firestore.googleapis.com/v1/projects/'+PROJECT_ID+'/databases/(default)/documents:runQuery',
      {method:'post',headers:getAuthHeader_(),muteHttpExceptions:true,payload:JSON.stringify({structuredQuery:query})});
    if(res.getResponseCode()!==200)throw Error('ตรวจประวัติการรับสินค้าไม่ได้');
    var receipts=[];
    JSON.parse(res.getContentText()).forEach(function(row){
      if(!row.document)return;
      var f=row.document.fields,ref=parseFirestoreValue_(f.Ref_No);
      if(parseFirestoreValue_(f.Type)==='IN'&&validDocumentId_(ref)){
        receipts.push({type:'IN',productCode:code,refNo:ref,time:Date.parse(parseFirestoreValue_(f.Timestamp))||0});
      }
    });
    var records=buildPoVendorMapForMovements_(receipts,true,true),prices=Object.create(null);
    receipts.sort(function(a,b){return b.time-a.time;}).forEach(function(r){
      var record=records[r.refNo];
      if(!record||!record.vendorId||prices[record.vendorId]||!Object.prototype.hasOwnProperty.call(record.costs,code))return;
      prices[record.vendorId]={cost:record.costs[code],time:r.time};
    });
    return {prices:prices};
  });
}

function purchaseWorkspace_(force){
  return cachedReadResult_('po-workspace-v1',PRODUCT_CATALOG_SCOPES.concat(['Purchase_Orders']),60000,function(){
    var vendors=buildVendorMap_();
    return {products:packProductCatalog_(getProductCatalogRows_(),false),vendors:Object.keys(vendors).map(function(id){
      var v=vendors[id];
      return {vendorId:id,vendorName:v.Vendor_name||id,vendorContact:v.Contact_name||'',vendorPhone:v.Phone||'',
        vendorAddress:v.Address||'',vendorEmail:v.Email||'',vendorTaxId:v.Tax_ID||'',vendorBranch:v.Branch||''};
    }),pendingSummary:getPendingPurchaseOrderSummary_(null,vendors),snapshotLoadedAt:Date.now()};
  },force===true);
}

function getPurchaseOrderPageData_(options){
  options=options||{};if(options.poId)return {po:getPurchaseOrderById_(options.poId)};
  if(options.section==='prices')return purchasePricesByVendor_(options.productCode);
  if(options.section==='create'&&options.workspace===true)return purchaseWorkspace_(options.force);
  if(options.section!=null&&['create','history'].indexOf(options.section)<0)throw Error('ส่วนข้อมูลใบสั่งซื้อไม่ถูกต้อง');
  if(options.section==='create')return cachedReadResult_('po-create-v1',PRODUCT_CATALOG_SCOPES.concat(['Purchase_Orders']),60000,function(){return {lowStockItems:buildLowStockList_(buildVendorMap_()),pendingSummary:getPendingPurchaseOrderSummary_(),snapshotLoadedAt:Date.now()};},options.force===true);
  if(options.section==='history'&&!options.cursor&&!options.search)return cachedReadResult_('po-history-v2:'+Number(options.pageSize||50),['Purchase_Orders','Master_Vendors'],60000,function(){return getPurchaseOrderPageUncached_(options);},options.force===true);
  if(!options.cursor&&!options.search)return cachedReadResult_('po-bootstrap:'+Number(options.pageSize||50),['Purchase_Orders','Master_Products','Product_Images','Master_Vendors','Master_Brands','Master_Categories','Master_Zones','Master_Cars'],60000,function(){return getPurchaseOrderPageUncached_(options);},options.force===true);
  return getPurchaseOrderPageUncached_(options);
}
function getPurchaseOrderPageUncached_(options){
  var page=queryDocumentPage_('Purchase_Orders','Order_Date','all',options),vendors={};
  if(options.section==='history'||options.cursor||options.search){var ids=[];page.docs.forEach(function(doc){var id=parseFirestoreValue_((doc.fields||{}).Vendor_ID);if(id&&ids.indexOf(id)<0)ids.push(id);});
    readProductReferenceDocs_({Master_Vendors:ids}).Master_Vendors.forEach(function(doc){var vendor={};Object.keys(doc.fields||{}).forEach(function(key){vendor[key]=parseFirestoreValue_(doc.fields[key]);});vendors[doc.id]=vendor;});
  }else vendors=buildVendorMap_();
  var result={purchaseOrders:page.docs.map(function(doc){return purchaseOrderDto_({id:doc.name.split('/').pop(),fields:doc.fields},vendors);}),pageInfo:page.pageInfo};
  if(!options.cursor&&!options.search){if(options.section!=='history')result.lowStockItems=buildLowStockList_(vendors);result.pendingSummary=getPendingPurchaseOrderSummary_(page.pageInfo.readTime,vendors);result.snapshotLoadedAt=Date.parse(page.pageInfo.readTime)||Date.now();}return result;
}

function updatePurchaseOrderStatus_(docId, newStatus) {
  if (!validDocumentId_(docId)) return {success:false, message:"รหัสเอกสารไม่ถูกต้อง"};
  try {
    if (["Pending","Ordered","Cancelled"].indexOf(newStatus) < 0) return {success:false, message:"สถานะไม่ถูกต้อง"};
    if (newStatus === "Received" || newStatus === "PartiallyReceived") {
      return { success: false, title: "ไม่อนุญาต", message: "กรุณาใช้ปุ่ม '📥 รับสินค้า' เพื่อบันทึกการรับสินค้าแทน" };
    }

    var url = "https://firestore.googleapis.com/v1/projects/" + PROJECT_ID
            + "/databases/(default)/documents/Purchase_Orders/" + encodeURIComponent(docId);
    var getRes = UrlFetchApp.fetch(url, { method: "get", headers: getAuthHeader_(), muteHttpExceptions: true });
    if (getRes.getResponseCode() !== 200) {
      return { success: false, title: "ไม่พบข้อมูล", message: "ไม่พบใบสั่งซื้อนี้" };
    }
    var currentDoc = JSON.parse(getRes.getContentText());
    if (!currentDoc.updateTime) throw new Error("ไม่พบเวอร์ชันใบสั่งซื้อ");
    var currentStatus = parseFirestoreValue_((currentDoc.fields || {}).Status) || "Pending";

    if (currentStatus === "Received" || currentStatus === "Cancelled" || currentStatus === "PartiallyReceived") {
      return { success: false, title: "ไม่อนุญาต", message: "ใบสั่งซื้อนี้ได้รับสินค้าครบแล้ว ไม่สามารถเปลี่ยนสถานะได้อีก" };
    }
    if (newStatus === "Cancelled" && currentStatus === "PartiallyReceived") {
      return { success: false, title: "ไม่อนุญาต", message: "ใบสั่งซื้อนี้มีการรับสินค้าบางส่วนแล้ว ไม่สามารถยกเลิกได้" };
    }

    var payload = { fields: { Status: { stringValue: String(newStatus || "Pending") } } };
    var res = UrlFetchApp.fetch(url + "?updateMask.fieldPaths=Status&currentDocument.updateTime=" + encodeURIComponent(currentDoc.updateTime), {
      method             : "patch",
      headers            : getAuthHeader_(),
      payload            : JSON.stringify(payload),
      muteHttpExceptions : true
    });
    clearCollectionCache_("Purchase_Orders");
    return res.getResponseCode() === 200
      ? { success: true,  title: "สำเร็จ",       message: "อัปเดตสถานะเรียบร้อย" }
      : { success: false, title: "ล้มเหลว",       message: "ข้อมูลเปลี่ยนแปลงแล้ว หรือบันทึกไม่สำเร็จ กรุณารีเฟรชแล้วลองใหม่" };
  } catch (e) {
    clearCollectionCache_("Purchase_Orders");
    return { success: false, title: "ข้อผิดพลาด", message: e.message };
  }
}

function incrementProductStockBatch_(items) {
  var list = (items || []).filter(function(it) { return it && it.productCode && parseFloat(it.qty || 0) > 0; });
  if (!list.length) return true;

  try {
    var docPrefix = "projects/" + PROJECT_ID + "/databases/(default)/documents/Master_Products/";
    var writes = list.map(function(it) {
      return {
        transform: {
          document: docPrefix + it.productCode,
          fieldTransforms: [{
            fieldPath: "Current_Stock",
            increment: { doubleValue: parseFloat(it.qty || 0) }
          }]
        }
      };
    });

    var url = "https://firestore.googleapis.com/v1/projects/" + PROJECT_ID
            + "/databases/(default)/documents:commit";
    var res = UrlFetchApp.fetch(url, {
      method            : "post",
      headers           : getAuthHeader_(),
      payload           : JSON.stringify({ writes: writes }),
      muteHttpExceptions: true
    });

    if (res.getResponseCode() === 200) { refreshChangedProductsCache_(list.map(function(it){return it.productCode;})); return true; }
    if (res.getResponseCode() >= 500) clearCollectionCache_('Master_Products');
    console.error("incrementProductStockBatch HTTP " + res.getResponseCode() + ": " + res.getContentText());
    return false;
  } catch (e) {
    console.error("incrementProductStockBatch error:", e);
    clearCollectionCache_('Master_Products');
    return false;
  }
}

function receiveGoods_(d, callerUsername) {
  function fail(msg) { return { success: false, title: "ข้อมูลไม่ครบ", message: msg }; }
  var commitAttempted=false;
  try {
    d = d || {};
    if (!validDocumentId_(d.poId)) return fail("รหัสใบสั่งซื้อไม่ถูกต้อง");
    if (!String(d.invoiceNo || "").trim()) return fail("กรุณากรอกเลขที่ Invoice");
    if (!validDateOnly_(d.receiptDate)) return fail("กรุณาระบุวันที่รับสินค้า");
    if (!String(d.receiverName || "").trim()) return fail("กรุณากรอกชื่อผู้รับสินค้า");
    var reqItems = Array.isArray(d.items) ? d.items : [];
    if (!reqItems.length || reqItems.length > 200 || reqItems.some(function(it) {return !it || !validDocumentId_(it.productCode) || !validBusinessNumber_(it.qtyReceivedNow,0,true);})) return fail("จำนวนสินค้าที่รับต้องมากกว่า 0 และไม่เกิน 200 รายการ");

    var user = callerUsername || getCurrentUsername_();
    var request = stockRequest_("SR",d,user), replay = replayStockRequest_(request);
    if (replay) return replay;
    var nowIso = new Date().toISOString(), docNo = request.docNo;
    var poUrl = "https://firestore.googleapis.com/v1/projects/" + PROJECT_ID
              + "/databases/(default)/documents/Purchase_Orders/" + encodeURIComponent(d.poId);
    var MAX_ATTEMPTS = 3;

    for (var attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      var res = UrlFetchApp.fetch(poUrl, { method:"get", headers:getAuthHeader_(), muteHttpExceptions:true });
      if (res.getResponseCode() !== 200) return fail("ไม่พบใบสั่งซื้อนี้");
      var poDoc = JSON.parse(res.getContentText());
      if (!poDoc.updateTime) throw new Error("ไม่พบเวอร์ชันใบสั่งซื้อ");
      var f = poDoc.fields || {};
      var orderedOn=parseFirestoreValue_(f.Order_Date);
      if(orderedOn&&validDateOnly_(orderedOn)&&d.receiptDate<orderedOn)return fail('วันที่รับต้องไม่ก่อนวันสั่งซื้อ');
      var currentStatus = parseFirestoreValue_(f.Status) || "Pending";
      if (currentStatus === "Received") return fail("ใบสั่งซื้อนี้ได้รับสินค้าครบแล้ว ไม่สามารถบันทึกรับซ้ำได้");
      if (currentStatus === "Cancelled") return fail("ใบสั่งซื้อนี้ถูกยกเลิกแล้ว ไม่สามารถรับสินค้าได้");

      var poItems = [];
      poItems = JSON.parse(parseFirestoreValue_(f.Items_JSON) || "[]");
      if (reqItems.some(function(it) {return !poItems.some(function(p) {return p.productCode === it.productCode;});})) return fail("สินค้าไม่ตรงกับใบสั่งซื้อ");
      var poCodes=Object.create(null);
      if(!Array.isArray(poItems)||!poItems.length)throw new Error("รายการใบสั่งซื้อไม่สมบูรณ์");
      poItems.forEach(function(it){if(!it||!it.productCode||poCodes[it.productCode]||!isFinite(Number(it.qty))||Number(it.qty)<=0||!isFinite(Number(it.receivedQty||0))||Number(it.receivedQty||0)<0||Number(it.receivedQty||0)>Number(it.qty))throw new Error("ข้อมูลใบสั่งซื้อไม่ถูกต้อง กรุณาแจ้งผู้ดูแลระบบ");poCodes[it.productCode]=true;});
      var receiveMap = Object.create(null);
      reqItems.forEach(function(it) {
        var code = String(it.productCode || "");
        receiveMap[code] = addStockQuantity_(receiveMap[code] || 0, Number(it.qtyReceivedNow));
      });
      var allComplete = true, receiptLineItems = [], stockAdditions = [];
      poItems = poItems.map(function(it) {
        var already = parseFloat(it.receivedQty || 0), ordered = parseFloat(it.qty || 0);
        var remaining = Math.max(addStockQuantity_(ordered, -already), 0);
        var receiveNow = Object.prototype.hasOwnProperty.call(receiveMap,it.productCode) ? receiveMap[it.productCode] : 0;
        if (!isFinite(receiveNow) || receiveNow < 0 || receiveNow > remaining) throw new Error("จำนวนรับสินค้าเกินจำนวนคงค้าง: " + it.productCode);
        var newReceived = addStockQuantity_(already, receiveNow);
        if (newReceived < ordered) allComplete = false;
        if (receiveNow > 0) {
          receiptLineItems.push({ productCode:it.productCode, productName:it.productName, qtyReceivedNow:receiveNow });
          stockAdditions.push({ productCode:it.productCode, productName:it.productName, qty:receiveNow, costPrice:it.costPrice == null ? null : Number(it.costPrice) });
        }
        it.receivedQty = newReceived;
        return it;
      });
      if (!receiptLineItems.length) return fail("กรุณาระบุจำนวนที่รับอย่างน้อย 1 รายการ");
      if (!allComplete && !String(d.deliveryNoteNo || "").trim()) {
        return fail("กรุณากรอกเลขที่ใบส่งของชั่วคราว เนื่องจากได้รับสินค้าไม่ครบตามจำนวนที่สั่งซื้อ");
      }

      var stockMap = getProductStockMap_(stockAdditions.map(function(x) { return x.productCode; }));
      for (var si = 0; si < stockAdditions.length; si++) {
        if (!stockMap[stockAdditions[si].productCode] || !stockMap[stockAdditions[si].productCode].updateTime) return fail("ไม่พบสินค้า " + stockAdditions[si].productCode + " ใน Master Product");
      }

      var receipts = [];
      receipts = JSON.parse(parseFirestoreValue_(f.Receipts_JSON) || "[]");
      var effectiveDeliveryNote = String(d.deliveryNoteNo || "").trim();
      var receiptExists = receipts.some(function(r) {
        return String(r.invoiceNo || "").trim() === String(d.invoiceNo || "").trim()
          && String(r.date || "") === String(d.receiptDate || "")
          && String(r.deliveryNoteNo || "").trim() === effectiveDeliveryNote;
      });
      if (receiptExists) return fail("รายการรับสินค้านี้ถูกบันทึกแล้ว กรุณาตรวจสอบประวัติการรับสินค้า");
      receipts.push({
        date:d.receiptDate, invoiceNo:d.invoiceNo, receiverName:d.receiverName,
        deliveryNoteNo:effectiveDeliveryNote,
        requestId:d.requestId, isFinal:allComplete, items:receiptLineItems
      });
      var newStatus = allComplete ? "Received" : "PartiallyReceived";
      var writes = [];
      stockAdditions.forEach(function(l, i) {
        var info = stockMap[l.productCode], qty = parseFloat(l.qty || 0);
        var after = addStockQuantity_(info.stock, qty);
        if (!validBusinessNumber_(after, -Number.MAX_SAFE_INTEGER, false)) throw Error("ยอดสต๊อกเกินขอบเขต");
        writes.push(stockQuantityWrite_(l.productCode, info.stock, qty, after, info.updateTime));
        writes.push({ update:{
          name:fsDocPath_(STOCK_MOVEMENT_COLLECTION, docNo + "-" + (i + 1)),
          fields:{
            Doc_No:{stringValue:docNo}, Type:{stringValue:"IN"},
            Product_Code:{stringValue:l.productCode}, Product_Name:{stringValue:String(l.productName || info.name)},
            Qty:{doubleValue:qty}, Stock_Before:{doubleValue:info.stock}, Stock_After:{doubleValue:after},
            Reason:{stringValue:"รับของตาม PO"}, Ref_No:{stringValue:String(d.poId)},
            User:{stringValue:user}, Timestamp:{stringValue:nowIso}
          }
        }});
      });
      var poWrite = {
        update: {
          name: fsDocPath_("Purchase_Orders", d.poId),
          fields: {
            Items_JSON:{stringValue:JSON.stringify(poItems)},
            Receipts_JSON:{stringValue:JSON.stringify(receipts)},
            Status:{stringValue:newStatus}
          }
        },
        updateMask:{ fieldPaths:["Items_JSON", "Receipts_JSON", "Status"] }
      };
      if (poDoc.updateTime) poWrite.currentDocument = { updateTime:poDoc.updateTime };
      writes.push(poWrite);

      writes.forEach(function(w) {
        if (w.update && w.update.fields.Type && w.update.fields.Type.stringValue === "IN") {
          var code = w.update.fields.Product_Code.stringValue;
          var line = stockAdditions.find(function(l) {return l.productCode === code;});
          if (line.costPrice !== null && isFinite(line.costPrice) && line.costPrice >= 0) w.update.fields.Cost_Price = {doubleValue:line.costPrice};
        }
      });
      var result = {success:true,title:"สำเร็จ",message:allComplete ? "บันทึกรับสินค้าครบถ้วน และอัปเดตสต็อกเรียบร้อย" : "บันทึกรับสินค้าบางส่วน และอัปเดตสต็อกเรียบร้อย",
        status:newStatus,po:{poId:d.poId,status:newStatus,items:poItems,receipts:receipts},
        productStocks:stockAdditions.map(function(l) {var info=stockMap[l.productCode];return {productCode:l.productCode,currentStock:addStockQuantity_(info.stock,l.qty),minStock:info.minStock,costPrice:info.costPrice,sellingPrice:info.sellingPrice};})};
      sealStockRequest_(writes,request,result);
      commitAttempted=true;
      var commit = fsCommit_(writes);
      if (commit.ok) {
        refreshChangedProductsCache_(stockAdditions.map(function(it){return it.productCode;}));
        return result;
      }
      replay = replayStockRequest_(request);
      if (replay) return replay;
      if (!isPreconditionFailure_(commit.message) || attempt === MAX_ATTEMPTS) {
        return { success:false, title:"ล้มเหลว", message:"บันทึกรับสินค้าไม่สำเร็จ: " + commit.message };
      }
      Utilities.sleep(120 * attempt);
    }
    return { success:false, title:"ล้มเหลว", message:"ข้อมูลมีการเปลี่ยนแปลงพร้อมกัน กรุณาลองใหม่" };
  } catch (e) {
    return {success:false,title:"ข้อผิดพลาด",message:e.message,uncertain:commitAttempted || /ตรวจสอบรายการเดิม|network|timeout/i.test(e.message)};
  }
}

function deletePurchaseOrder_(docId) {
  return deleteFirestoreDocument_("Purchase_Orders", docId);
}
