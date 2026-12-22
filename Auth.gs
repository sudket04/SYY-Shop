// ══════════════════════════════════════════════════════════════════════════
// 23. ★★★ ระบบยืนยันตัวตน (Authentication & Authorization) ★★★
// ══════════════════════════════════════════════════════════════════════════

var AUTH_USERS_COLLECTION = "Master_Users";
// ★ FIX: CacheService รองรับ TTL สูงสุด 21,600 วิ (6 ชม.) เท่านั้น
//   ค่าเดิม 8 ชม. (28,800 วิ) เกิน limit ถูกแพลตฟอร์มตัดปัดเหลือ 6 ชม.แบบเงียบๆ อยู่แล้ว
//   แก้ให้ตรงกับพฤติกรรมจริง กันความเข้าใจผิด
var AUTH_SESSION_HOURS    = 6;
var AUTH_MAX_ATTEMPTS     = 5;
var AUTH_LOCK_MINUTES     = 15;
var AUTH_RECOVERY_COUNT   = 10;
var PASSWORD_MAX_AGE_DAYS = 90;

function getMasterKey_() {
  var props = PropertiesService.getScriptProperties();
  var key = props.getProperty("AUTH_MASTER_KEY");
  if (!key) {
    var bytes = [];
    for (var i = 0; i < 32; i++) bytes.push(Math.floor(Math.random() * 256));
    key = Utilities.base64Encode(bytes);
    props.setProperty("AUTH_MASTER_KEY", key);
  }
  return key;
}

function encryptSecret_(plainText) {
  var key   = getMasterKey_();
  var nonce = Utilities.base64Encode(Utilities.getUuid()).slice(0, 16);
  var data  = Utilities.newBlob(plainText).getBytes();
  var out   = [];

  for (var i = 0; i < data.length; i++) {
    if (i % 32 === 0) {
      var block = Utilities.computeHmacSha256Signature(nonce + ":" + Math.floor(i / 32), key);
      var ks = block;
    }
    out.push((data[i] ^ ks[i % 32]) & 0xFF);
  }

  var cipherB64 = Utilities.base64Encode(out);
  var tag = Utilities.base64Encode(Utilities.computeHmacSha256Signature(nonce + "|" + cipherB64, key));
  return nonce + "." + cipherB64 + "." + tag;
}

function decryptSecret_(packed) {
  try {
    if (!packed) return "";
    var parts = String(packed).split(".");
    if (parts.length !== 3) return "";
    var nonce = parts[0], cipherB64 = parts[1], tag = parts[2];
    var key = getMasterKey_();

    var expect = Utilities.base64Encode(Utilities.computeHmacSha256Signature(nonce + "|" + cipherB64, key));
    if (expect !== tag) {
      console.error("decryptSecret_: ลายเซ็นไม่ตรง ข้อมูลอาจถูกแก้ไข");
      return "";
    }

    var data = Utilities.base64Decode(cipherB64);
    var out = [];
    var ks = null;
    for (var i = 0; i < data.length; i++) {
      if (i % 32 === 0) ks = Utilities.computeHmacSha256Signature(nonce + ":" + Math.floor(i / 32), key);
      out.push((data[i] ^ ks[i % 32]) & 0xFF);
    }
    return Utilities.newBlob(out).getDataAsString();
  } catch (e) {
    console.error("decryptSecret_ error:", e);
    return "";
  }
}

function makeSalt_() {
  return Utilities.getUuid().replace(/-/g, "");
}

function hashPassword_(password, salt) {
  var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(password) + ":" + String(salt));
  return Utilities.base64Encode(raw);
}

function safeEquals_(a, b) {
  a = String(a || ""); b = String(b || "");
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= (a.charCodeAt(i) ^ b.charCodeAt(i));
  return diff === 0;
}

// ★ NEW: เช็คว่ารหัสผ่านใหม่ซ้ำกับรหัสผ่านปัจจุบันของ user หรือไม่ (กันตั้งรหัสเดิมซ้ำ)
//   ใช้ salt เดิมของ user มา hash รหัสใหม่แล้วเทียบกับ Password_Hash ปัจจุบัน
function isSamePassword_(user, newPassword) {
  return verifyStoredPassword_(newPassword, user);
}

var BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function generateTotpSecret_() {
  var s = "";
  for (var i = 0; i < 32; i++) s += BASE32_ALPHABET.charAt(Math.floor(Math.random() * 32));
  return s;
}

function base32Decode_(b32) {
  var clean = String(b32).toUpperCase().replace(/=+$/, "").replace(/\s/g, "");
  var bits = 0, value = 0, out = [];
  for (var i = 0; i < clean.length; i++) {
    var idx = BASE32_ALPHABET.indexOf(clean.charAt(i));
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xFF);
      bits -= 8;
    }
  }
  return out;
}

function computeTotp_(secretB32, timeStep) {
  var keyBytes = base32Decode_(secretB32);

  var counter = [];
  var tmp = timeStep;
  for (var i = 7; i >= 0; i--) {
    counter[i] = tmp & 0xFF;
    tmp = Math.floor(tmp / 256);
  }

  var hmac = Utilities.computeHmacSignature(
    Utilities.MacAlgorithm.HMAC_SHA_1,
    counter,
    keyBytes
  );

  var offset = hmac[hmac.length - 1] & 0x0F;
  var binary = ((hmac[offset] & 0x7F) << 24) |
               ((hmac[offset + 1] & 0xFF) << 16) |
               ((hmac[offset + 2] & 0xFF) << 8) |
               (hmac[offset + 3] & 0xFF);
  var otp = binary % 1000000;
  return ("000000" + otp).slice(-6);
}

function matchingTotpStep_(secretB32, code) {
  var clean = String(code || "").trim();
  if (!secretB32 || !/^\d{6}$/.test(clean)) return null;

  var now = Math.floor(Date.now() / 1000 / 30);
  for (var drift = 1; drift >= -1; drift--) {
    if (safeEquals_(computeTotp_(secretB32, now + drift), clean)) return now + drift;
  }
  return null;
}
// ★ FIX: เดิมผูก session กับ User-Agent เพื่อกันขโมย token — แต่ UA ที่ doGet() เช็คมาจาก query
//   parameter (?ua=...) ที่ฝังไปพร้อม token ในลิงก์เดียวกันตอน redirect หลัง login สำเร็จ
//   (ดู login.html) ถ้า URL ทั้งเส้นหลุดไป ก็หลุดไปพร้อม UA ที่ "ตรง" อยู่แล้ว เช็คนี้จึงไม่ได้กัน
//   อะไรจริง — ตัดออก แล้วใช้ระบบเพิกถอน session ตรงๆ แทน (revokeUserSessions_) ซึ่งใช้งานจริง
//   ตอนแอดมินปิดบัญชี/เปลี่ยนสิทธิ์/รีเซ็ตรหัสผ่านผู้ใช้คนอื่น (ดู toggleUserStatus/updateUserAccount/
//   resetUserPassword) — เดิม session ที่ออกไปแล้วจะยังใช้งานต่อได้จนกว่าจะหมดอายุเองตาม
//   AUTH_SESSION_HOURS แม้จะโดนปิดบัญชีไปแล้วก็ตาม
function createSession_(user, userAgent) {
  var token = Utilities.getUuid() + "-" + Utilities.getUuid();
  var payload = {username:user.Username, fullName:user.Full_Name, role:user.Role, docId:user.docId,
    sessionVersion:String(user.Session_Version || ""), issuedAt:Date.now()};
  CacheService.getScriptCache().put("sess_" + token, JSON.stringify(payload), AUTH_SESSION_HOURS * 3600);
  return {token:token, profile:payload};
}

// ★ เพิกถอน session ที่ออกไปแล้วทั้งหมดของผู้ใช้คนนี้ทันที (เรียกตอนปิดบัญชี/เปลี่ยนสิทธิ์/รีเซ็ตรหัสผ่าน)
//   ไม่ได้ลบ cache key ของ session ตรงๆ เพราะไม่รู้ token ของ session ที่ออกไปแล้ว — เก็บ "เวลาที่เพิกถอน"
//   ไว้แทน แล้วให้ getSession_() เทียบกับ issuedAt ของ session นั้นๆ ทุกครั้งที่ใช้งาน
function revokeUserSessions_(username) {
  var user = findUserByUsername_(username);
  if (!user) throw new Error("ไม่พบบัญชีที่จะเพิกถอนเซสชัน");
  user = readAuthUser_(user.docId);
  if (!updateUserFields_(user.docId, {Session_Version:Utilities.getUuid()}, user.updateTime))
    throw new Error("เพิกถอนเซสชันไม่สำเร็จ กรุณาลองใหม่");
}

function getSession_(token, userAgent, strict) {
  if (!token) return null;
  if (validatedGatewaySession_ && validatedGatewaySession_.token === token) return validatedGatewaySession_.session;
  try {
    var raw = CacheService.getScriptCache().get("sess_" + token);
    if (!raw) return null;
    var session;
    try { session = JSON.parse(raw); } catch(invalid) { return null; }
    if(!session || typeof session.username !== 'string' || typeof session.role !== 'string')return null;
    if (!session.docId) {
      var legacy = findUserByUsername_(session.username);
      if (!legacy) return null;
      session.docId = legacy.docId;
    }
    var revokedAt=CacheService.getScriptCache().get("revoked_"+String(session.username||"").trim().toLowerCase());
    if(revokedAt && Number(revokedAt)>=session.issuedAt)return null;
    var user = readAuthUser_(session.docId);
    if (user.Status !== "Active" || user.Username !== session.username || user.Role !== session.role ||
        String(user.Session_Version || "") !== String(session.sessionVersion || "")) return null;
    session.fullName = user.Full_Name;
    return session;
  } catch (e) {
    if(e.httpStatus === 404)return null;
    if(strict){var unavailable=new Error('ยังตรวจสอบบัญชีไม่ได้ชั่วคราว กรุณาลองอีกครั้ง');unavailable.code='AUTH_UNAVAILABLE';unavailable.retryAfterMs=2000;throw unavailable;}
    return null;
  }
}

function destroySession_(token) {
  if (token) CacheService.getScriptCache().remove("sess_" + token);
}

// ★ FIX (โควตา Firestore Reads): เดิมอ่าน Master_Users ทั้ง collection สดทุกครั้งที่ login/เช็คอีเมล
//   (ไม่มี cache เลย ทั้งที่ clearCollectionCache(Master_Users) ถูกเรียกอยู่แล้วทุกจุดที่แก้ไขบัญชี —
//   ดู updateUserFields_/saveMasterData) เปลี่ยนมาใช้ fetchCollectionDocsCached แทน (6 ชม. + invalidate
//   อัตโนมัติเมื่อมีการแก้ไขบัญชีจริง) — ผลพลอยได้อีกอย่าง: ตอนนี้ถ้า Firestore quota เต็มพอดี
//   login ยัง "ใช้ cache เดิมที่ยังไม่หมดอายุ" ต่อได้ ไม่ล่มพร้อมกันไปกับฟีเจอร์อื่นเหมือนเดิม
function findUserByUsername_(username) {return findAuthUser_('Username',username);}

function findUserByEmail_(email) {return findAuthUser_('Email',email);}

function updateUserFields_(docId, fieldsObj, updateTime) {
  try {
    fieldsObj = Object.assign({}, fieldsObj);
    if (Object.prototype.hasOwnProperty.call(fieldsObj, "Password_Hash") && !Object.prototype.hasOwnProperty.call(fieldsObj,"Session_Version")) fieldsObj.Session_Version = Utilities.getUuid();
    var names = Object.keys(fieldsObj);
    if (!names.length) return false;
    var mask = names.map(function (n) { return "updateMask.fieldPaths=" + encodeURIComponent(n); }).join("&");
    var url = "https://firestore.googleapis.com/v1/projects/" + PROJECT_ID
            + "/databases/(default)/documents/" + AUTH_USERS_COLLECTION + "/" + encodeURIComponent(docId) + "?" + mask
            + (updateTime ? "&currentDocument.updateTime=" + encodeURIComponent(updateTime) : "&currentDocument.exists=true");
    var res = UrlFetchApp.fetch(url, {
      method             : "patch",
      headers            : getAuthHeader_(),
      payload            : JSON.stringify({ fields: mapToFirestoreFields_(fieldsObj) }),
      muteHttpExceptions : true
    });
    var ok=res.getResponseCode()===200;
    if(ok)clearCollectionCache_(AUTH_USERS_COLLECTION);
    return ok;
  } catch (e) {
    console.error("updateUserFields_ error:", e);
    return false;
  }
}

function generateRecoveryCodes_() {
  var plain = [], hashed = [];
  for (var i = 0; i < AUTH_RECOVERY_COUNT; i++) {
    var code = Utilities.getUuid().replace(/-/g, "").slice(0, 10).toUpperCase();
    plain.push(code);
    hashed.push(hashPassword_(code, "recovery"));
  }
  return { plain: plain, hashedJson: JSON.stringify(hashed) };
}

function consumeRecoveryCode_(user, code) {
  try {
    var fresh = readAuthUser_(user.docId);
    if (!fresh.updateTime || fresh.Status !== "Active" || !fresh.Totp_Enabled ||
        fresh.Totp_Secret_Enc !== user.Totp_Secret_Enc || fresh.Password_Hash !== user.Password_Hash ||
        fresh.Session_Version !== user.Session_Version || Date.parse(fresh.Locked_Until) > Date.now()) return false;
    var list = JSON.parse(fresh.Recovery_Codes || "[]");
    var target = hashPassword_(String(code).trim().toUpperCase(), "recovery");
    var idx = list.findIndex(function(hash) { return safeEquals_(hash, target); });
    if (idx < 0) return false;
    list.splice(idx, 1);
    return updateUserFields_(user.docId, {Recovery_Codes:JSON.stringify(list)}, fresh.updateTime);
  } catch (e) { return false; }
}

// ─────────────────────────────────────────────────────────────
// 23.8 Login
// ─────────────────────────────────────────────────────────────
function authLogin(username, password, otpCode, userAgent, includeHome) {
  try {
    if(!allowAuthRequest_("login",username))return {success:false,message:"ส่งคำขอบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่"};
    var user = findUserByUsername_(username);

    var genericFail = { success: false, message: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง" };

    if (!user || user.Status !== "Active" || Date.parse(user.Locked_Until) > Date.now()) {
      encodePasswordHash_(password, "syy-login-timing-v1");
      return genericFail;
    }

    var legacyPassword = !usesPasswordKdf_(user.Password_Hash);
    if (!verifyStoredPassword_(password, user)) {
      if (legacyPassword) encodePasswordHash_(password, "syy-login-timing-v1");
      recordFailedLogin_(user.docId);
      return genericFail;
    }

    var otpStep = null;
    var otpFailure = {success:false, needOtp:true, message:"รหัส OTP ไม่ถูกต้องหรือใช้แล้ว กรุณารอรหัสใหม่"};
    if (user.Totp_Enabled) {
      if (!otpCode) {
        return { success: false, needOtp: true, message: "กรุณากรอกรหัส 6 หลักจากแอป Authenticator" };
      }
      var secret = decryptSecret_(user.Totp_Secret_Enc);
      otpStep = matchingTotpStep_(secret, otpCode);
      if (otpStep !== null && otpStep <= (Number(user.Last_Totp_Step) || 0)) return otpFailure;
      if (otpStep === null && !consumeRecoveryCode_(user, otpCode)) {
        recordFailedLogin_(user.docId);
        return otpFailure;
      }
    }

    var nextPasswordHash = legacyPassword ? encodePasswordHash_(password, user.Salt) : user.Password_Hash;
    var verified=readAuthUser_(user.docId);
    if(verified.Status!=='Active' || verified.Password_Hash!==user.Password_Hash || verified.Session_Version!==user.Session_Version ||
      verified.Totp_Enabled!==user.Totp_Enabled || verified.Totp_Secret_Enc!==user.Totp_Secret_Enc ||
      Date.parse(verified.Locked_Until)>Date.now())return genericFail;
    var loginFields = {Failed_Attempts:0,Locked_Until:'',Last_Login:new Date().toISOString()};
    if (otpStep !== null) {
      if (otpStep <= (Number(verified.Last_Totp_Step) || 0)) return otpFailure;
      loginFields.Last_Totp_Step = otpStep;
    }
    if (legacyPassword) {
      loginFields.Password_Hash = nextPasswordHash;
      loginFields.Session_Version = user.Session_Version;
    }
    if(!updateUserFields_(user.docId,loginFields,verified.updateTime))
      return {success:false,message:'บัญชีเปลี่ยนแปลงแล้ว กรุณาลองเข้าสู่ระบบใหม่'};
    user=readAuthUser_(user.docId);
    if(user.Status!=='Active' || user.Password_Hash!==nextPasswordHash || user.Session_Version!==verified.Session_Version ||
      user.Totp_Enabled!==verified.Totp_Enabled || user.Totp_Secret_Enc!==verified.Totp_Secret_Enc)return genericFail;
    // เช็คว่าต้องบังคับเปลี่ยนรหัสผ่านก่อนหรือไม่
    var mustChange = user.Must_Change_Password === true;
    if (!mustChange && user.Password_Changed_At) {
      var changedAt = new Date(user.Password_Changed_At);
      if (!isNaN(changedAt.getTime())) {
        var ageDays = (Date.now() - changedAt.getTime()) / (1000 * 60 * 60 * 24);
        if (ageDays >= PASSWORD_MAX_AGE_DAYS) mustChange = true;
      }
    }

    if (mustChange) {
      var tempToken = Utilities.getUuid() + "-" + Utilities.getUuid();
      CacheService.getScriptCache().put(
        "pwforce_" + tempToken,
        JSON.stringify({username:user.Username,docId:user.docId,sessionVersion:user.Session_Version,passwordHash:user.Password_Hash}),
        600
      );
      return {
        success            : false,
        needPasswordChange : true,
        tempToken          : tempToken,
        message            : "กรุณาตั้งรหัสผ่านใหม่ก่อนเข้าใช้งาน (รหัสผ่านหมดอายุ หรือเป็นการเข้าใช้งานครั้งแรก)"
      };
    }

    return loginResponse_(createSession_(user,userAgent),includeHome,"เข้าสู่ระบบสำเร็จ");

  } catch (e) {
    console.error("authLogin error:", e);
    return { success: false, message: "ตรวจสอบการเข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่" };
  }
}

function authLogout_(token) {
  destroySession_(token);
  return { success: true };
}
