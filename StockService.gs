/* ═══════════════════════════════════════════════════════════════════
   ส่วนเสริม "ตัดสต๊อก" (Stock Issue) — จาก UI Audit and Redesign
   ใช้ helper เดิมด้านบน: getAuthHeader, PROJECT_ID, parseFirestoreValue, fetchAllPagesRaw, logActivity_
   ═══════════════════════════════════════════════════════════════════ */

var STOCK_MOVEMENT_COLLECTION = "Stock_Movements";

// เหตุผลที่อนุญาต — ถ้าส่งค่าอื่นมาจะถูกปฏิเสธ (กันข้อมูลเพี้ยนจาก client)
var ISSUE_REASONS = ["ขายหน้าร้าน", "ขาย Online", "เบิกใช้ภายใน", "คืน Supplier", "สินค้าชำรุด", "สูญหาย"];

function fsDocPath_(collection, docId) {
  if(!validDocumentId_(String(docId || ""))) throw new Error("รหัสเอกสารไม่ถูกต้อง");
  return "projects/" + PROJECT_ID + "/databases/(default)/documents/" + collection + "/" + docId;
}

function fsCommit_(writes, includeWriteResults) {
  writes.forEach(function(w){if(w.update && w.update.name.indexOf("/"+STOCK_MOVEMENT_COLLECTION+"/")>=0){w.updateTransforms=w.updateTransforms||[{fieldPath:"Committed_At",setToServerValue:"REQUEST_TIME"}];w.currentDocument=w.currentDocument||{exists:false};}});
  var url = "https://firestore.googleapis.com/v1/projects/" + PROJECT_ID
          + "/databases/(default)/documents:commit";
  var res;try{res = UrlFetchApp.fetch(url, {
    method            : "post",
    headers           : getAuthHeader_(),
    payload           : JSON.stringify({ writes: writes }),
    muteHttpExceptions: true
  });
  }catch(e){invalidateCommittedReadScopes_(writes,true);throw e;}
  if (res.getResponseCode() === 200) {
    invalidateCommittedReadScopes_(writes,false);
    return includeWriteResults ? {ok:true,writeResults:JSON.parse(res.getContentText()).writeResults} : {ok:true};
  }
  if (res.getResponseCode() >= 500) invalidateCommittedReadScopes_(writes,true);
  console.error("fsCommit_ HTTP " + res.getResponseCode() + ": " + res.getContentText());
  return { ok: false, status:res.getResponseCode(), message: res.getContentText() };
}

function invalidateCommittedReadScopes_(writes,uncertain){
 var names={};writes.forEach(function(w){var path=w.update&&w.update.name||w.transform&&w.transform.document||w.delete||'',parts=path.split('/documents/');if(parts.length>1)names[parts[1].split('/')[0]]=true;});
 Object.keys(names).forEach(function(name){if(['Purchase_Orders','Quotations','Master_Tax_Invoice'].indexOf(name)>=0||name===STOCK_MOVEMENT_COLLECTION||uncertain&&name==='Master_Products')clearCollectionCache_(name);});
}

// ★ ใช้เช็คว่า fsCommit_ ล้มเหลวเพราะ currentDocument precondition ไม่ตรง (มีคนเขียนเอกสารแทรก
//   ระหว่างที่เราอ่าน-ตรวจ-เขียน) ซึ่งเป็นกรณีเดียวที่ควรวนลองใหม่ — error แบบอื่นไม่ควร retry
function isPreconditionFailure_(commitMessage) {
  return /FAILED_PRECONDITION/i.test(String(commitMessage || ""));
}

/**
 * อ่านสต๊อกปัจจุบันของสินค้าเฉพาะรายการที่ต้องใช้ (batchGet — ไม่ต้องอ่านทั้ง collection)
 * คืน map: productCode -> { name, stock, minStock, costPrice, updateTime }
 * ★ updateTime ใช้เป็น precondition ตอนตัดสต๊อก (issueStock) กันเขียนทับกันเมื่อมีคำขอพร้อมกัน
 */
function getProductStockMap_(codes) {
  var map = {};
  var uniq = [];
  (codes || []).forEach(function (c) { if (c && uniq.indexOf(c) === -1) uniq.push(c); });
  if (!uniq.length) return map;

  var url = "https://firestore.googleapis.com/v1/projects/" + PROJECT_ID
          + "/databases/(default)/documents:batchGet";
  var res = UrlFetchApp.fetch(url, {
    method            : "post",
    headers           : getAuthHeader_(),
    payload           : JSON.stringify({ documents: uniq.map(function (c) { return fsDocPath_("Master_Products", c); }) }),
    muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) {
    console.error("getProductStockMap_ HTTP " + res.getResponseCode() + ": " + res.getContentText());
    throw new Error("โหลดสต๊อกปัจจุบันไม่สำเร็จ กรุณาลองใหม่");
  }

  (JSON.parse(res.getContentText()) || []).forEach(function (row) {
    if (!row.found) return;
    var f  = row.found.fields || {};
    var id = row.found.name.split("/").pop();
    ["Current_Stock","Min_Stock","Cost_Price","Selling_Price"].forEach(function(k){if(f[k] && !isFinite(Number(parseFirestoreValue_(f[k]))))throw new Error("ข้อมูลสินค้าไม่ถูกต้อง: "+id);});
    map[id] = {
      name         : parseFirestoreValue_(f.Product_Name) || id,
      stock        : parseFloat(parseFirestoreValue_(f.Current_Stock)) || 0,
      minStock     : parseFloat(parseFirestoreValue_(f.Min_Stock))     || 0,
      costPrice    : parseFloat(parseFirestoreValue_(f.Cost_Price))    || 0,
      sellingPrice : parseFloat(parseFirestoreValue_(f.Selling_Price)) || 0,
      updateTime   : row.found.updateTime || ""
    };
  });
  return map;
}

/**
 * ★ ตัดสต๊อก — ใช้จากหน้า StockIssue.html
 * d = { reason, refNo, note, items:[{productCode, productName, qty, expectedUnitPrice}] }
 * callerUsername = username จริงจาก session (apiGateway inject ให้อัตโนมัติ)
 *
 * ทำใน commit เดียว: ปรับสต๊อกพร้อม precondition + เขียน Stock_Movements ทุกบรรทัด
 * ถ้าคอมมิตไม่ผ่าน จะไม่มีอะไรถูกเขียนเลย (atomic) — สต๊อกกับ log จึงไม่หลุดจากกัน
 */
// Only the sales day changes. Stock balances and the delta cursor use actual write time.
function checkStockPeriod_(day) {
  // Optional Script Property, inclusive Gregorian YYYY-MM-DD in Bangkok.
  // Without a configured close, the role's rolling limit still applies.
  var closed = PropertiesService.getScriptProperties().getProperty('STOCK_CLOSED_THROUGH');
  if (closed && !validDateOnly_(closed)) throw Error('วันปิดงวดสต๊อกไม่ถูกต้อง กรุณาติดต่อผู้ดูแล');
  if (closed && day <= closed) throw Error('วันที่เลือกอยู่ในงวดที่ปิดแล้ว');
}

function issueDating_(data, user, now) {
  var today = businessDate_(now);
  if (data.businessDate === undefined && data.backdateReason === undefined) return null;
  var session = validatedGatewaySession_ && validatedGatewaySession_.session;
  if (!session || session.username !== user || !['admin','staff'].includes(session.role)) throw Error('ไม่มีสิทธิ์ตัดย้อนหลัง');
  var day = data.businessDate, limit = session.role === 'admin' ? 90 : 7;
  if (!validDateOnly_(day) || day >= today) throw Error('เลือกวันที่ก่อนวันนี้ตามเวลาไทยเท่านั้น');
  if (day < addCalendarDays_(today,-limit)) throw Error('ตัดย้อนหลังได้ไม่เกิน '+limit+' วัน');
  checkStockPeriod_(day);
  var reason = typeof data.backdateReason === 'string' ? data.backdateReason.trim() : '';
  if (!reason || reason.length > 200 || /[\x00-\x1f\x7f]/.test(reason)) throw Error('ระบุสาเหตุที่บันทึกย้อนหลังไม่เกิน 200 ตัวอักษร');
  return {businessDate:day,backdateReason:reason};
}

function issueDateFields_(dating) {
  return dating && dating.businessDate ? {
    Business_Date:{stringValue:dating.businessDate}, Is_Backdated:{booleanValue:true},
    Backdate_Reason:{stringValue:dating.backdateReason}
  } : {};
}

function issueStockFromClient_(d, callerUsername) {
  return issueStock_(d, callerUsername, true);
}

function issueStock_(d, callerUsername, requireReviewedPrice) {
  function fail(msg, extra) {
    var o = { success: false, title: "ไม่สำเร็จ", message: msg };
    if (extra) for (var k in extra) o[k] = extra[k];
    return o;
  }

  var commitAttempted=false;
  try {
    d = d || {};
    var items = Array.isArray(d.items) ? d.items : [];
    if (!items.length || items.length > 200 || items.some(function(it) {return !it || !validDocumentId_(it.productCode) || !validBusinessNumber_(it.qty,0,true);})) return fail("จำนวนสินค้าต้องมากกว่า 0 และไม่เกิน 200 รายการ");
    var user = callerUsername || getCurrentUsername_();
    var request = stockRequest_("SI",d,user), replay = replayStockRequest_(request);
    if (replay) return replay;
    if (requireReviewedPrice && items.some(function(it){return !validBusinessNumber_(it.expectedUnitPrice,0,false);})) {
      return fail('กรุณารีเฟรชหน้าและตรวจราคาก่อนยืนยันตัดสต๊อก', {code:'PRICE_REVIEW_REQUIRED'});
    }
    if (items.some(function(it){return it.expectedUnitPrice !== undefined && !validBusinessNumber_(it.expectedUnitPrice,0,false);})) {
      return fail('ราคาที่ตรวจสอบไม่ถูกต้อง');
    }

    var reason = String(d.reason || "").trim();
    if (ISSUE_REASONS.indexOf(reason) === -1) return fail("กรุณาเลือกเหตุผลที่ตัดสต๊อกให้ถูกต้อง");

    // รวมรายการซ้ำรหัสเดียวกันเข้าด้วยกัน กันตัดสองรอบ
    // Client prices are preconditions only. The amount written is from the server.
    var merged = Object.create(null);
    items.forEach(function (it) {
      var code = String(it.productCode);
      if (!merged[code]) merged[code] = { productCode: code, productName: it.productName || "", qty: 0 };
      var reviewedPrice = it.expectedUnitPrice;
      if (reviewedPrice !== undefined) {
        reviewedPrice = Number(reviewedPrice);
        if (merged[code].expectedUnitPrice !== undefined && merged[code].expectedUnitPrice !== reviewedPrice) {
          throw new Error('พบราคาที่ตรวจสอบไม่ตรงกันในสินค้ารหัส '+code);
        }
        merged[code].expectedUnitPrice = reviewedPrice;
      }
      merged[code].qty = addStockQuantity_(merged[code].qty, Number(it.qty));
    });
    var lines0 = Object.keys(merged).map(function (k) { return merged[k]; });

    if(lines0.some(function(l){return !validBusinessNumber_(l.qty,0,true);}))return fail("จำนวนรวมสินค้าต้องถูกต้อง");

    // ★ ถ้าตัดสต๊อกจากใบเสนอราคาที่ "ปิดงาน-ขายสำเร็จ" แล้ว ใช้ราคาที่เสนอไปจริง (ผ่านการอนุมัติแล้ว)
    //   เฉพาะสินค้าที่อยู่ในใบเสนอราคานั้น แทนราคา Master Product — ตรวจสอบจากเอกสารจริงบน server
    //   เองเท่านั้น (ไม่เชื่อราคาที่ client ส่งมาตรงๆ) กันตั้งราคาปลอมโดยอ้างว่ามาจากใบเสนอราคา
    var nowIso = new Date().toISOString(), docNo = request.docNo;
    var dating = issueDating_(d, user, nowIso);
    var billInstant = dating ? dating.businessDate+'T00:00:00+07:00' : nowIso;

    // ★ FIX: เดิมอ่านสต๊อกมาตรวจ "พอไหม" ครั้งเดียวแล้วค่อยเขียน increment แยกจังหวะกัน — ถ้า 2 คำขอ
    //   ตัดสต๊อกสินค้าตัวเดียวกัน (เช่นชิ้นสุดท้าย) มาพร้อมกันพอดี ทั้งคู่จะอ่านเจอว่า "พอ" ก่อนที่อีกฝ่าย
    //   จะเขียนจริง ทำให้สต๊อกติดลบได้ — ผูก updateTime ตอนอ่านเป็น
    //   precondition ตอนเขียน ถ้ามีคนแก้สินค้าตัวเดียวกันแทรกก่อน commit ทั้งชุดจะถูกปฏิเสธ (atomic)
    //   แล้ววนกลับไปอ่าน-ตรวจ-เขียนใหม่ในรอบถัดไปแทน
    var MAX_ATTEMPTS = 3;
    var lines, commit;
    for (var attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      var quotedPriceMap = Object.create(null), quoteDoc = null;
      if (d.quoteId) {
        quoteDoc = readExistingDocument_(QUOTATION_COLLECTION,d.quoteId);
        var qf = quoteDoc.fields || {};
        if (dating && parseFirestoreValue_(qf.Quote_Date) > dating.businessDate) return fail('วันที่ขายต้องไม่ก่อนวันที่ใบเสนอราคา');
        if (!quoteDoc.updateTime || parseFirestoreValue_(qf.Status) !== "ปิดงาน-ขายสำเร็จ") return fail("ใบเสนอราคาต้องปิดงานขายสำเร็จก่อนตัดสต๊อก");
        JSON.parse(parseFirestoreValue_(qf.Items_JSON) || "[]").forEach(function(it) {quotedPriceMap[it.productCode]=Number(it.unitPrice);});
        if (lines0.some(function(l) {return !validBusinessNumber_(quotedPriceMap[l.productCode],0,false);})) return fail("สินค้าหรือราคาไม่ตรงกับใบเสนอราคา");
      }
      var stockMap = getProductStockMap_(lines0.map(function (l) { return l.productCode; }));

      var notFound     = [];
      var insufficient = [];
      lines = lines0.map(function (l0) {
        return { productCode: l0.productCode, productName: l0.productName, qty: l0.qty, expectedUnitPrice:l0.expectedUnitPrice };
      });
      lines.forEach(function (l) {
        var info = stockMap[l.productCode];
        if (!info || !info.updateTime) { notFound.push(l.productCode); return; }
        l.before     = info.stock;
        l.after      = addStockQuantity_(info.stock, -l.qty);
        l.minStock   = info.minStock;
        l.costPrice  = info.costPrice;
        l.updateTime = info.updateTime;
        l.unitPrice  = Object.prototype.hasOwnProperty.call(quotedPriceMap,l.productCode) ? quotedPriceMap[l.productCode] : info.sellingPrice;
        l.productName = info.name;
        if (l.after < 0) insufficient.push({ productCode: l.productCode, productName: l.productName, stock: info.stock, need: l.qty });
      });

      if (notFound.length)     return fail("ไม่พบสินค้ารหัส: " + notFound.join(", "));
      if (insufficient.length) {
        return fail("จำนวนที่ตัดเกินสต๊อกคงเหลือ: " + insufficient.map(function (x) {
          return x.productName + " (คงเหลือ " + x.stock + " ต้องการ " + x.need + ")";
        }).join(", "), { insufficient: insufficient });
      }
      if (lines.some(function(l){return !validBusinessNumber_(l.unitPrice,0,false);})) return fail('ราคาสินค้าไม่ถูกต้อง');
      var priceChanges = lines.filter(function(l){return l.expectedUnitPrice !== undefined && l.expectedUnitPrice !== l.unitPrice;})
        .map(function(l){return {productCode:l.productCode,productName:l.productName,previousUnitPrice:l.expectedUnitPrice,unitPrice:l.unitPrice};});
      if (priceChanges.length) return fail('ราคาสินค้าเปลี่ยน กรุณาตรวจยอดใหม่ก่อนยืนยัน', {code:'PRICE_CHANGED',priceChanges:priceChanges});

      var bill = prepareSalesBillNumber_(billInstant,docNo);
      var writes = bill.writes.slice();
      lines.forEach(function (l, i) {
        // 1) ลดสต๊อก — ผูก precondition กับ updateTime ที่อ่านมาข้างบน
        writes.push(stockQuantityWrite_(l.productCode, l.before, -l.qty, l.after, l.updateTime));

        // 2) บันทึกประวัติ (1 บรรทัด = 1 เอกสาร ทำให้ดูประวัติรายสินค้าได้)
        writes.push({
          update: {
            name: fsDocPath_(STOCK_MOVEMENT_COLLECTION, docNo + "-" + (i + 1)),
            fields: Object.assign(issueDateFields_(dating), {
              Doc_No       : { stringValue: docNo },
              Bill_No      : { stringValue: bill.billNo },
              Type         : { stringValue: "OUT" },
              Product_Code : { stringValue: l.productCode },
              Product_Name : { stringValue: String(l.productName) },
              Qty          : { doubleValue: l.qty },
              Stock_Before : { doubleValue: l.before },
              Stock_After  : { doubleValue: l.after },
              Unit_Price   : { doubleValue: parseFloat(l.unitPrice || 0) },
              Cost_Price   : { doubleValue: parseFloat(l.costPrice || 0) },
              Reason       : { stringValue: reason },
              Quote_Id     : {stringValue:String(d.quoteId || "")},
              Ref_No       : { stringValue: String(d.refNo || "") },
              Note         : { stringValue: String(d.note  || "") },
              User         : { stringValue: user },
              Timestamp    : { stringValue: nowIso }
            })
          }
        });
      });

      var result = {success:true,title:"สำเร็จ",message:"ตัดสต๊อกเรียบร้อย",docNo:docNo,billNo:bill.billNo,
        results:lines.map(function(l) {return {productCode:l.productCode,productName:l.productName,qty:l.qty,unitPrice:l.unitPrice,before:l.before,after:l.after,belowMin:l.after <= l.minStock};})};
      if (quoteDoc) writes.push({update:{name:fsDocPath_(QUOTATION_COLLECTION,d.quoteId),fields:mapToFirestoreFields_({Stock_Issued:"true",Stock_Issue_Doc:docNo,Stock_Issue_Bill_No:bill.billNo,Stock_Issued_By:user,Stock_Issued_At:nowIso})},
        updateMask:{fieldPaths:["Stock_Issued","Stock_Issue_Doc","Stock_Issue_Bill_No","Stock_Issued_By","Stock_Issued_At"]},currentDocument:{updateTime:quoteDoc.updateTime}});
      if (dating) result.businessDate = dating.businessDate;
      sealStockRequest_(writes,request,result);
      commitAttempted=true;
      commit = fsCommit_(writes);
      if (commit.ok) break;
      replay = replayStockRequest_(request);
      if (replay) return replay;
      if (!isPreconditionFailure_(commit.message) || attempt === MAX_ATTEMPTS) {
        return { success: false, title: "ล้มเหลว", message: "บันทึกไม่สำเร็จ: " + commit.message };
      }
      // มีคนแก้สต๊อกสินค้าตัวใดตัวหนึ่งแทรกพอดีระหว่างที่กำลังตัด — วนไปอ่าน-ตรวจ-เขียนใหม่รอบถัดไป
      Utilities.sleep(150 * attempt);
    }

    refreshChangedProductsCache_(lines.map(function(it){return it.productCode;}));
    return result;
  } catch (e) {
    return {success:false,title:"ข้อผิดพลาด",message:e.message,uncertain:commitAttempted || /ตรวจสอบรายการเดิม|network|timeout/i.test(e.message)};
  }
}

/**
 * ★ เพิ่มสต๊อกแบบมีประวัติ — ใช้แทน incrementProductStockBatch() ตอนรับของ
 *   เรียกจาก receiveGoods(d, callerUsername): logStockIn_(stockAdditions, "รับของตาม PO", d.poId, callerUsername)
 */
function logStockIn_(additions, reason, refNo, callerUsername) {
  var list = (additions || []).filter(function (it) { return it && it.productCode && parseFloat(it.qty || 0) > 0; });
  if (!list.length) return true;

  var stockMap = getProductStockMap_(list.map(function (l) { return l.productCode; }));
  var user     = callerUsername || getCurrentUsername_();
  var nowIso   = new Date().toISOString();
  // ★ FIX: เดิม docNo ชนกันได้ถ้ารับของ 2 รอบในวินาทีเดียวกัน (เขียนทับประวัติกันเงียบๆ) — เติมสุ่มท้ายกันชน
  var docNo    = "SR" + Utilities.formatDate(new Date(), "Asia/Bangkok", "yyMMdd-HHmmss")
               + "-" + Utilities.getUuid().replace(/-/g, "").slice(0, 4).toUpperCase();

  var writes = [];
  list.forEach(function (l, i) {
    var info   = stockMap[l.productCode] || { stock: 0, name: l.productCode };
    var qty    = parseFloat(l.qty || 0);
    writes.push({
      transform: {
        document: fsDocPath_("Master_Products", l.productCode),
        fieldTransforms: [{ fieldPath: "Current_Stock", increment: { doubleValue: qty } }]
      }
    });
    writes.push({
      update: {
        name: fsDocPath_(STOCK_MOVEMENT_COLLECTION, docNo + "-" + (i + 1)),
        fields: {
          Doc_No       : { stringValue: docNo },
          Type         : { stringValue: "IN" },
          Product_Code : { stringValue: l.productCode },
          Product_Name : { stringValue: String(l.productName || info.name) },
          Qty          : { doubleValue: qty },
          Stock_Before : { doubleValue: info.stock },
          Stock_After  : { doubleValue: info.stock + qty },
          Reason       : { stringValue: String(reason || "รับสินค้าเข้าคลัง") },
          Ref_No       : { stringValue: String(refNo || "") },
          User         : { stringValue: user },
          Timestamp    : { stringValue: nowIso }
        }
      }
    });
  });

  var committed = fsCommit_(writes).ok;
  if (committed) refreshChangedProductsCache_(list.map(function(it){return it.productCode;}));
  return committed;
}

/** Shared DTO for recent history and an individual transaction; no additional reads. */
function stockMovementDto_(document) {
  var f = document.fields || {};
  var recordedPrice = parseFirestoreValue_(f.Unit_Price);
  var recordedCost = parseFirestoreValue_(f.Cost_Price);
  return {
    id          : document.name.split("/").pop(),
    docNo       : parseFirestoreValue_(f.Doc_No),
    billNo      : parseFirestoreValue_(f.Bill_No) || "",
    issueStatus : parseFirestoreValue_(f.Issue_Status) || "active",
    issueRevision: Number(parseFirestoreValue_(f.Issue_Revision)) || 0,
    businessDate: parseFirestoreValue_(f.Business_Date) || '',
    backdateReason: parseFirestoreValue_(f.Backdate_Reason) || '',
    reversal    : parseFirestoreValue_(f.Is_Reversal) === "true",
    replacedBy  : parseFirestoreValue_(f.Replaced_By) || "",
    correctionId: parseFirestoreValue_(f.Correction_Id) || "",
    reversesDoc : parseFirestoreValue_(f.Reverses_Doc) || "",
    replacesDoc : parseFirestoreValue_(f.Replaces_Doc) || "",
    billCountDelta: Number(parseFirestoreValue_(f.Bill_Count_Delta)) || 0,
    type        : parseFirestoreValue_(f.Type) || "OUT",
    productCode : parseFirestoreValue_(f.Product_Code),
    productName : parseFirestoreValue_(f.Product_Name),
    qty         : parseFloat(parseFirestoreValue_(f.Qty)) || 0,
    hasQty      : !!f.Qty && parseFirestoreValue_(f.Qty)!=='' && parseFirestoreValue_(f.Qty)!=null && Number.isFinite(Number(parseFirestoreValue_(f.Qty))),
    stockBefore : parseFirestoreValue_(f.Stock_Before),
    stockAfter  : parseFirestoreValue_(f.Stock_After),
    unitPrice   : parseFloat(parseFirestoreValue_(f.Unit_Price)) || 0,
    costPrice   : parseFloat(parseFirestoreValue_(f.Cost_Price)) || 0,
    hasUnitPrice: !!f.Unit_Price && recordedPrice !== "" && recordedPrice != null && isFinite(Number(recordedPrice)) && Number(recordedPrice) >= 0,
    hasCostPrice: !!f.Cost_Price && recordedCost !== "" && recordedCost != null && isFinite(Number(recordedCost)) && Number(recordedCost) >= 0,
    reason      : parseFirestoreValue_(f.Reason),
    refNo       : parseFirestoreValue_(f.Ref_No),
    quoteId     : parseFirestoreValue_(f.Quote_Id),
    note        : parseFirestoreValue_(f.Note),
    user        : parseFirestoreValue_(f.User),
    timestamp   : parseFirestoreValue_(f.Timestamp)
  };
}

/** Read one transaction on demand; never group an incomplete recent-history page. */
function getStockMovementDetail_(docNo) {
  if (typeof docNo !== "string" || !docNo.trim() || docNo.length > 160 || /[\x00-\x1f\x7f]/.test(docNo)) {
    throw new Error("เลขรายการไม่ถูกต้อง");
  }
  var q = {
    from: [{ collectionId: STOCK_MOVEMENT_COLLECTION }],
    where: { fieldFilter: { field: { fieldPath: "Doc_No" }, op: "EQUAL", value: { stringValue: docNo } } },
    limit: 1001
  };
  var url = "https://firestore.googleapis.com/v1/projects/" + PROJECT_ID + "/databases/(default)/documents:runQuery";
  var res = UrlFetchApp.fetch(url, {
    method: "post", headers: getAuthHeader_(), payload: JSON.stringify({ structuredQuery: q }), muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) throw new Error("โหลดรายละเอียดไม่สำเร็จ (" + res.getResponseCode() + ")");
  var rows = (JSON.parse(res.getContentText()) || []).filter(function(row) { return !!row.document; });
  if (!rows.length) throw new Error("ไม่พบเลขรายการนี้ กรุณารีเฟรชประวัติแล้วลองอีกครั้ง");
  var detail={
    docNo: docNo, billNo:parseFirestoreValue_((rows[0].document.fields||{}).Bill_No)||"", complete: rows.length <= 1000,
    movements: rows.slice(0, 1000).map(function(row) { return stockMovementDto_(row.document); }).sort(function(a,b) {
      return a.id.localeCompare(b.id, "en", { numeric: true });
    })
  };
  var correctionId=detail.movements[0].correctionId;
  if(correctionId)try{var audit=readExistingDocument_(DOC_NO_RESERVATION_COLLECTION,correctionId).fields||{},before=JSON.parse(parseFirestoreValue_(audit.Before_JSON)||'[]');detail.correction={action:parseFirestoreValue_(audit.Correction_Action),reason:parseFirestoreValue_(audit.Correction_Reason),user:parseFirestoreValue_(audit.User),timestamp:parseFirestoreValue_(audit.Timestamp),previousNote:before[0]&&before[0].note||'',previousRefNo:before[0]&&before[0].refNo||''};}catch(e){detail.auditWarning='ไม่สามารถโหลดประวัติแก้ไข กรุณาลองใหม่';}
  return detail;
}

/** Recent history, newest first; productCode optionally narrows the query. */
function getStockMovements_(limit, productCode) {
  var out = [];
  try {
    var q = {
      from    : [{ collectionId: STOCK_MOVEMENT_COLLECTION }],
      orderBy : [{ field: { fieldPath: "Timestamp" }, direction: "DESCENDING" }],
      limit   : Math.min(parseInt(limit, 10) || 200, 1000)
    };
    if (productCode) {
      q.where = { fieldFilter: { field: { fieldPath: "Product_Code" }, op: "EQUAL", value: { stringValue: String(productCode) } } };
    }

    var url = "https://firestore.googleapis.com/v1/projects/" + PROJECT_ID
            + "/databases/(default)/documents:runQuery";
    var res = UrlFetchApp.fetch(url, {
      method            : "post",
      headers           : getAuthHeader_(),
      payload           : JSON.stringify({ structuredQuery: q }),
      muteHttpExceptions: true
    });
    if (res.getResponseCode() !== 200) throw new Error("โหลดข้อมูลไม่สำเร็จ (" + res.getResponseCode() + ")");
    (JSON.parse(res.getContentText()) || []).forEach(function (row) {
      if (!row.document) return;
      out.push(stockMovementDto_(row.document));
    });
  } catch (e) { console.error("getStockMovements_ read failed", e); throw e; }
  return out;
}

/**
 * ★ ดึงประวัติเข้า-ออกทั้งหมด (ไม่จำกัด limit เหมือน getStockMovements) — ใช้สร้าง Dashboard สต๊อก
 * คืนค่าดิบ ให้ฝั่งหน้าเว็บไปคำนวณ KPI / กราฟ / stock health เองแบบ client-side ทั้งหมด
 * (โหลดครั้งเดียวตอนเปิดหน้า / กดรีเฟรช ไม่ต้องยิง API ซ้ำตอนสลับตัวกรอง)
 */
// Stable pages use the original readTime, including rows sharing a timestamp.
// History keeps the existing 1,000-row search scope; delta has no silent row cap.
function movementCursorSignature_(payload){
 return Utilities.base64Encode(Utilities.computeHmacSha256Signature('movement-page-v1:'+PROJECT_ID+':'+payload,getMasterKey_()));
}
function queryMovementPage_(field,from,options,cap){
 options=options||{};var size=options.pageSize==null?50:Number(options.pageSize);
 if(!Number.isInteger(size)||size<1||size>200)throw new Error('ขนาดหน้าไม่ถูกต้อง');
 var prefix=fsDocPath_(STOCK_MOVEMENT_COLLECTION,'cursor').replace(/cursor$/,''),cursor=null,offset=0;
 if(options.cursor){try{
  if(typeof options.cursor!=='string'||options.cursor.length>4096)throw new Error('invalid');
  var packed=options.cursor.split('.');if(packed.length!==2)throw new Error('invalid');
  var expected=movementCursorSignature_(packed[0]),difference=expected.length^packed[1].length;
  for(var i=0;i<expected.length;i++)difference|=expected.charCodeAt(i)^(packed[1].charCodeAt(i)||0);
  if(difference)throw new Error('invalid');
  cursor=JSON.parse(Utilities.newBlob(Utilities.base64Decode(packed[0])).getDataAsString());
  if(cursor.field!==field||cursor.from!==from||!Number.isInteger(cursor.offset)||cursor.offset<1||cap&&cursor.offset>=cap||typeof cursor.name!=='string'||!cursor.name.startsWith(prefix)||!validDocumentId_(cursor.name.slice(prefix.length))||!cursor.value||isNaN(Date.parse(cursor.value))||!cursor.readTime||isNaN(Date.parse(cursor.readTime))||Date.now()-Date.parse(cursor.readTime)>3300000||Date.parse(cursor.readTime)>Date.now()+60000)throw new Error('invalid');
  offset=cursor.offset;
 }catch(e){throw new Error('หน้าประวัติหมดอายุหรือไม่ถูกต้อง กรุณารีเฟรช');}}
 if(cap)size=Math.min(size,cap-offset);
 var q={from:[{collectionId:STOCK_MOVEMENT_COLLECTION}],orderBy:[{field:{fieldPath:field},direction:'DESCENDING'},{field:{fieldPath:'__name__'},direction:'DESCENDING'}],limit:size+1},body={structuredQuery:q};
 if(from)q.where={fieldFilter:{field:{fieldPath:field},op:'GREATER_THAN_OR_EQUAL',value:{timestampValue:from}}};
 if(cursor){body.readTime=cursor.readTime;var value=field==='Committed_At'?{timestampValue:cursor.value}:{stringValue:cursor.value};q.startAt={before:false,values:[value,{referenceValue:cursor.name}]};}
 var res=UrlFetchApp.fetch('https://firestore.googleapis.com/v1/projects/'+PROJECT_ID+'/databases/(default)/documents:runQuery',{method:'post',headers:getAuthHeader_(),muteHttpExceptions:true,payload:JSON.stringify(body)});
 if(res.getResponseCode()!==200)throw new Error('โหลดประวัติไม่สำเร็จ กรุณาลองใหม่');
 var docs=[],readTime=cursor?cursor.readTime:'';JSON.parse(res.getContentText()).forEach(function(row){if(row.document)docs.push(row.document);if(!cursor&&row.readTime&&(!readTime||row.readTime>readTime))readTime=row.readTime;});
 if(!readTime)throw new Error('ไม่พบเวลายืนยันข้อมูลจาก Firestore');
 var more=docs.length>size;docs=docs.slice(0,size);var count=offset+docs.length,next='';
 if(more&&(!cap||count<cap)){var last=docs[docs.length-1],encoded=Utilities.base64Encode(JSON.stringify({field:field,from:from,offset:count,name:last.name,value:parseFirestoreValue_(last.fields[field]),readTime:readTime}));next=encoded+'.'+movementCursorSignature_(encoded);}
 return {docs:docs,pageInfo:{nextCursor:next,hasMore:!!next,readTime:readTime,loaded:count,scopeLimit:cap||null,scopeComplete:!next,olderAvailable:more&&!!cap&&count>=cap}};
}
function getStockMovementPage_(options){
 var page=queryMovementPage_('Timestamp','',options,1000);
 if(options&&options.billMode===true)return completeMovementBillPage_(page);
 return {movements:page.docs.map(stockMovementDto_),pageInfo:page.pageInfo};
}

// Candidate browsing retains its signed 1,000-movement snapshot. Batch IN
// queries complete only the selected bills at that same readTime, never a
// collection scan or one query per visible row. Oversized batches stay explicit.
function completeMovementBillPage_(page){
 var scopes=[STOCK_MOVEMENT_COLLECTION],age=60000,version='',now=Date.now(),rows=Object.create(null),complete=Object.create(null),byDoc=Object.create(null),candidate=Object.create(null),pending=[];
 try{version=readCacheVersion_(scopes);}catch(e){}
 page.docs.forEach(function(doc){var row=stockMovementDto_(doc);rows[row.id]=row;var no=row.docNo;
   if(typeof no!=='string'||!no.trim()||no.length>160||/[\x00-\x1f\x7f]/.test(no))return;
   if(!candidate[no])candidate[no]=[];candidate[no].push(row);
   if(Object.prototype.hasOwnProperty.call(byDoc,no))return;
    var key='bill-snapshot-v2:'+page.pageInfo.readTime+':'+no,cached=readResultCache_(key,scopes,age);byDoc[no]=key;
   if(cached&&cached.docNo===no&&cached.complete===true&&Array.isArray(cached.movements)){complete[no]=true;cached.movements.forEach(function(m){rows[m.id]=m;});}else pending.push(no);
 });
 function query(batch){return {from:[{collectionId:STOCK_MOVEMENT_COLLECTION}],where:{fieldFilter:{field:{fieldPath:'Doc_No'},op:'IN',value:{arrayValue:{values:batch.map(function(no){return {stringValue:no};})}}}}};}
 function request(body,aggregate){return {url:'https://firestore.googleapis.com/v1/projects/'+PROJECT_ID+'/databases/(default)/documents:'+(aggregate?'runAggregationQuery':'runQuery'),method:'post',headers:getAuthHeader_(),muteHttpExceptions:true,payload:JSON.stringify(body)};}
 function keep(no,group,isComplete){complete[no]=isComplete;group.forEach(function(row){rows[row.id]=row;});if(isComplete&&version)writeResultCache_(byDoc[no],scopes,{docNo:no,complete:true,movements:group},age,version,now);}
 var batches=[],countRequests=[],needsRows=[];
 for(var i=0;i<pending.length;i+=10){var batch=pending.slice(i,i+10),known=batch.reduce(function(n,no){return n+candidate[no].length;},0);batches.push({names:batch,known:known});countRequests.push(request({readTime:page.pageInfo.readTime,structuredAggregationQuery:{structuredQuery:query(batch),aggregations:[{alias:'line_count',count:{upTo:String(known+1)}}]}},true));}
 // Each batch only counts up to known rows + one. Equality proves that the
 // candidate rows already contain every matching line at the pinned snapshot.
 if(countRequests.length)UrlFetchApp.fetchAll(countRequests).forEach(function(response,index){
   if(response.getResponseCode()!==200)throw new Error('ตรวจความครบของบิลไม่สำเร็จ กรุณาลองใหม่');
   var answer=JSON.parse(response.getContentText()),results=(Array.isArray(answer)?answer:[answer]).filter(function(r){return r.result&&r.result.aggregateFields&&r.result.aggregateFields.line_count;}),batch=batches[index];
   if(results.length!==1)throw new Error('ผลตรวจจำนวนบรรทัดไม่ครบ');
   var count=Number(parseFirestoreValue_(results[0].result.aggregateFields.line_count));
   if(!Number.isSafeInteger(count)||count<batch.known)throw new Error('จำนวนบรรทัดไม่ตรงกับ snapshot');
   if(count===batch.known)batch.names.forEach(function(no){keep(no,candidate[no],true);});else needsRows.push(batch.names);
 });
 var budget=needsRows.length?Math.max(100,Math.floor(2000/needsRows.length)):0,requests=needsRows.map(function(batch){var q=query(batch);q.limit=budget+1;return request({readTime:page.pageInfo.readTime,structuredQuery:q},false);});
 if(requests.length)UrlFetchApp.fetchAll(requests).forEach(function(response,index){
   if(response.getResponseCode()!==200)throw new Error('โหลดสรุปบิลไม่ครบ กรุณาลองใหม่');
   var documents=JSON.parse(response.getContentText()).filter(function(r){return !!r.document;}),truncated=documents.length>budget,groups=Object.create(null);
   needsRows[index].forEach(function(no){groups[no]=[];});
   documents.slice(0,budget).forEach(function(entry){var row=stockMovementDto_(entry.document);if(!Object.prototype.hasOwnProperty.call(groups,row.docNo))throw new Error('ข้อมูลบิลไม่ตรงกับคำขอ');groups[row.docNo].push(row);});
   needsRows[index].forEach(function(no){var group=groups[no];keep(no,group,!truncated&&group.length>0&&group.length<=1000);});
 });
 return {movements:Object.keys(rows).map(function(id){return rows[id];}),billCompleteness:Object.keys(byDoc).map(function(no){return {docNo:no,complete:complete[no]===true};}),pageInfo:page.pageInfo};
}


function fetchAllStockMovements_() {
  var out = [];
  var fetched = fetchAllPagesRaw_(STOCK_MOVEMENT_COLLECTION);
  if (!fetched.ok) return out;

  fetched.docs.forEach(function (doc) {
    var f  = doc.fields || {};
    var ts = parseFirestoreValue_(f.Timestamp);
    if (!ts) return; // เอกสารเพี้ยน/ไม่มีเวลา ข้ามไปกันกราฟพัง

    out.push({
      docNo       : parseFirestoreValue_(f.Doc_No)       || "",
      billNo      : parseFirestoreValue_(f.Bill_No) || "",
      businessDate: parseFirestoreValue_(f.Business_Date) || "",
      type        : parseFirestoreValue_(f.Type)         || "OUT",
      productCode : parseFirestoreValue_(f.Product_Code) || "",
      productName : parseFirestoreValue_(f.Product_Name) || "",
      qty         : parseFloat(parseFirestoreValue_(f.Qty))        || 0,
      stockAfter  : parseFloat(parseFirestoreValue_(f.Stock_After))|| 0,
      unitPrice   : parseFloat(parseFirestoreValue_(f.Unit_Price)) || 0,
      costPrice   : parseFloat(parseFirestoreValue_(f.Cost_Price)) || 0,
      reason      : parseFirestoreValue_(f.Reason) || "",
      refNo       : parseFirestoreValue_(f.Ref_No) || "",
      note        : parseFirestoreValue_(f.Note)   || "",
      user        : parseFirestoreValue_(f.User)   || "",
      timestamp   : ts
    });
  });
  return out;
}
