/* ==========================================================================
   13. TRUNG TÂM BẢO MẬT 4 LỚP · MÃ HÓA AES-256-GCM · KHÓA APP · KHÔI PHỤC
       - Mã hóa đầu-cuối AES-256-GCM + PBKDF2-SHA256 (Web Crypto API, 0 thư viện)
       - Khóa ứng dụng + Tự khóa khi nhàn rỗi + Recovery Key 24 ký tự
       - Quản lý thiết bị đăng nhập, Mã ghép nối 5 phút, Thu hồi từ xa, Audit Log
       - Gói Khôi phục Toàn phần (.chknbackup) 4 tầng (Core + Ảnh 3x4 + Mẫu .xlsx)
   ========================================================================== */
const CHKN_SECURITY_CFG_KEY = 'chkn_security_vault_v1';
const CHKN_LOCAL_TRUST_KEY = 'chkn_sec_trusted_device_v1';
const CHKN_LOCAL_BIO_KEY = 'chkn_sec_biometric_v1';
const CHKN_MANUAL_LOCK_SESS_KEY = 'chkn_sec_manual_locked';
const CHKN_VAULT_VERIFY_TAG = 'CHKN_VAULT_VERIFY_V1';
const CHKN_KDF_ITER = 250000;
const CHKN_KDF_ITER_MIN = 100000;
const CHKN_KDF_ITER_MAX = 2000000;

function validateKdfIter(rawIter) {
  const iter = (rawIter === undefined || rawIter === null || rawIter === '') ? CHKN_KDF_ITER : Number(rawIter);
  if (!Number.isInteger(iter) || iter < CHKN_KDF_ITER_MIN || iter > CHKN_KDF_ITER_MAX) {
    const err = new Error(`Số vòng lặp PBKDF2 không hợp lệ (${iter}). Yêu cầu từ ${CHKN_KDF_ITER_MIN.toLocaleString('vi-VN')} đến ${CHKN_KDF_ITER_MAX.toLocaleString('vi-VN')}.`);
    err.code = 'INVALID_KDF_ITER';
    throw err;
  }
  return iter;
}

function bytesToBase64Url(bytes) {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

let secCfg = {
  enabled: false,
  encryptDrive: true,
  idleLockMinutes: 10,
  trustThisDevice: true,
  biometricEnabled: false,
  kdfIter: CHKN_KDF_ITER,
  passWrap: null,
  recoveryWrap: null,
  verifyHash: '',
  failCount: 0,
  lockUntilTs: 0,
  createdAt: ''
};

let activeDekBytes = null; // Uint8Array(32) chỉ giữ trong RAM khi đã mở khóa
let secIdleTimer = null;
let secIdleListenersWired = false;
let secLastActivityTs = Date.now();
let secPendingRemoteVault = null;

function getSubtleCrypto() {
  if (typeof crypto !== 'undefined' && crypto && crypto.subtle) return crypto.subtle;
  throw new Error('Trình duyệt hiện tại không hỗ trợ Web Crypto API (cần mở qua HTTPS hoặc localhost).');
}

function getRandomBytes(len) {
  const arr = new Uint8Array(len);
  crypto.getRandomValues(arr);
  return arr;
}

function bytesToBase64(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < u8.length; i += chunk) {
    bin += String.fromCharCode.apply(null, u8.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function base64ToBytes(b64) {
  const bin = atob(String(b64 || ''));
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}

function bytesToHex(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < u8.length; i++) s += (u8[i] < 16 ? '0' : '') + u8[i].toString(16);
  return s;
}

async function sha256HexAsync(input) {
  const subtle = getSubtleCrypto();
  const data = typeof input === 'string' ? new TextEncoder().encode(input) : (input instanceof Uint8Array ? input : new Uint8Array(input));
  const digest = await subtle.digest('SHA-256', data);
  return bytesToHex(new Uint8Array(digest));
}

function generateRecoveryKey24() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const rnd = getRandomBytes(24);
  let raw = '';
  for (let i = 0; i < 24; i++) raw += alphabet[rnd[i] % alphabet.length];
  return raw.match(/.{1,4}/g).join('-');
}

function normalizeRecoveryKey(raw) {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

async function deriveWrappingKey(secretStr, saltBytes, iterations = CHKN_KDF_ITER) {
  const subtle = getSubtleCrypto();
  const keyMat = await subtle.importKey(
    'raw',
    new TextEncoder().encode(String(secretStr)),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return subtle.deriveKey(
    { name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' },
    keyMat,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function wrapDekWithSecret(dekBytes, secretStr, iterations = CHKN_KDF_ITER) {
  const subtle = getSubtleCrypto();
  const salt = getRandomBytes(16);
  const iv = getRandomBytes(12);
  const wrapKey = await deriveWrappingKey(secretStr, salt, iterations);
  const ctBuf = await subtle.encrypt({ name: 'AES-GCM', iv }, wrapKey, dekBytes);
  return {
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(ctBuf))
  };
}

async function unwrapDekWithSecret(wrapObj, secretStr, iterations = CHKN_KDF_ITER) {
  if (!wrapObj || !wrapObj.salt || !wrapObj.iv || !wrapObj.ct) {
    throw new Error('Gói khóa bảo mật không hợp lệ.');
  }
  const subtle = getSubtleCrypto();
  const salt = base64ToBytes(wrapObj.salt);
  const iv = base64ToBytes(wrapObj.iv);
  const ct = base64ToBytes(wrapObj.ct);
  const wrapKey = await deriveWrappingKey(secretStr, salt, iterations);
  const plainBuf = await subtle.decrypt({ name: 'AES-GCM', iv }, wrapKey, ct);
  return new Uint8Array(plainBuf);
}

async function computeDekVerifyHash(dekBytes) {
  const tagBytes = new TextEncoder().encode(CHKN_VAULT_VERIFY_TAG);
  const combined = new Uint8Array(dekBytes.length + tagBytes.length);
  combined.set(dekBytes, 0);
  combined.set(tagBytes, dekBytes.length);
  return sha256HexAsync(combined);
}

function loadSecurityConfig() {
  try {
    const raw = JSON.parse(localStorage.getItem(CHKN_SECURITY_CFG_KEY) || 'null');
    if (raw && typeof raw === 'object') secCfg = { ...secCfg, ...raw };
  } catch (_) {}
  updateSecurityUi();
}

function persistSecurityConfig() {
  try { localStorage.setItem(CHKN_SECURITY_CFG_KEY, JSON.stringify(secCfg)); } catch (_) {}
  updateSecurityUi();
}

function isSecurityVaultEnabled() {
  return !!(secCfg.enabled && secCfg.passWrap && secCfg.verifyHash);
}

function isSecurityDriveEncryptionActive() {
  return !!(isSecurityVaultEnabled() && secCfg.encryptDrive !== false && activeDekBytes);
}

function isAppSecurityLocked() {
  return !!(isSecurityVaultEnabled() && !activeDekBytes);
}

function getPortableVaultDescriptor() {
  if (!isSecurityVaultEnabled()) return null;
  return {
    kdfIter: secCfg.kdfIter || CHKN_KDF_ITER,
    passWrap: secCfg.passWrap,
    recoveryWrap: secCfg.recoveryWrap,
    verifyHash: secCfg.verifyHash
  };
}

async function setupSecurityVault(passphrase, opts = {}) {
  const cleanPass = String(passphrase || '');
  if (cleanPass.length < 8) {
    throw new Error('Mật khẩu bảo mật phải dài ít nhất 8 ký tự (khuyên dùng chữ + số).');
  }
  const iter = Number(opts.kdfIter) || CHKN_KDF_ITER;
  const dekBytes = getRandomBytes(32);
  const recoveryKey = generateRecoveryKey24();
  const passWrap = await wrapDekWithSecret(dekBytes, cleanPass, iter);
  const recoveryWrap = await wrapDekWithSecret(dekBytes, normalizeRecoveryKey(recoveryKey), iter);
  const verifyHash = await computeDekVerifyHash(dekBytes);

  secCfg = {
    ...secCfg,
    enabled: true,
    encryptDrive: opts.encryptDrive !== false,
    idleLockMinutes: opts.idleLockMinutes != null ? Number(opts.idleLockMinutes) : (secCfg.idleLockMinutes || 10),
    kdfIter: iter,
    passWrap,
    recoveryWrap,
    verifyHash,
    failCount: 0,
    lockUntilTs: 0,
    createdAt: new Date().toISOString()
  };
  activeDekBytes = dekBytes;
  try { sessionStorage.removeItem(CHKN_MANUAL_LOCK_SESS_KEY); } catch (_) {}
  if (secCfg.trustThisDevice !== false) {
    try { await saveLocalDeviceTrustDek(dekBytes, verifyHash); } catch (_) {}
  }
  persistSecurityConfig();
  startSecurityIdleWatcher();
  return { recoveryKey, verifyHash };
}

async function unlockSecurityVault(passphrase, opts = {}) {
  const now = Date.now();
  if (secCfg.lockUntilTs && now < secCfg.lockUntilTs) {
    const waitSec = Math.max(1, Math.ceil((secCfg.lockUntilTs - now) / 1000));
    throw new Error(`Bạn đã nhập sai quá 5 lần. Vui lòng đợi ${waitSec} giây rồi thử lại.`);
  }
  const vault = (opts && opts.vault) || getPortableVaultDescriptor();
  if (!vault || !vault.passWrap) throw new Error('Chưa thiết lập két bảo mật.');
  const iter = validateKdfIter(vault.kdfIter);
  try {
    const dekBytes = await unwrapDekWithSecret(vault.passWrap, String(passphrase || ''), iter);
    const vHash = await computeDekVerifyHash(dekBytes);
    if (vault.verifyHash && vHash !== vault.verifyHash) {
      throw new Error('Sai mật khẩu bảo mật.');
    }
    activeDekBytes = dekBytes;
    if (opts && opts.adoptVault) {
      secCfg.enabled = true;
      secCfg.encryptDrive = true;
      secCfg.kdfIter = iter;
      secCfg.passWrap = vault.passWrap;
      secCfg.recoveryWrap = vault.recoveryWrap || secCfg.recoveryWrap;
      secCfg.verifyHash = vault.verifyHash || vHash;
    }
    if (opts && typeof opts.trustThisDevice === 'boolean') {
      secCfg.trustThisDevice = opts.trustThisDevice;
    }
    secCfg.failCount = 0;
    secCfg.lockUntilTs = 0;
    try { sessionStorage.removeItem(CHKN_MANUAL_LOCK_SESS_KEY); } catch (_) {}
    if (secCfg.trustThisDevice !== false) {
      try { await saveLocalDeviceTrustDek(dekBytes, secCfg.verifyHash || vHash); } catch (_) {}
    } else {
      clearLocalDeviceTrustDek();
    }
    persistSecurityConfig();
    hideSecurityLockOverlay();
    startSecurityIdleWatcher();
    return true;
  } catch (_) {
    secCfg.failCount = (Number(secCfg.failCount) || 0) + 1;
    if (secCfg.failCount >= 5) {
      secCfg.lockUntilTs = Date.now() + 60 * 1000;
    }
    persistSecurityConfig();
    if (secCfg.failCount >= 10) {
      throw new Error('Sai mật khẩu 10 lần liên tiếp. Nếu quên mật khẩu, hãy dùng Mã Khôi Phục 24 ký tự hoặc chọn xóa dữ liệu cục bộ.');
    }
    throw new Error(`Sai mật khẩu bảo mật (lần thử ${secCfg.failCount}/5).`);
  }
}

async function recoverSecurityVaultWithKey(recoveryKeyInput, newPassphrase, opts = {}) {
  const cleanNew = String(newPassphrase || '');
  if (cleanNew.length < 8) {
    throw new Error('Mật khẩu mới phải dài ít nhất 8 ký tự.');
  }
  const vault = (opts && opts.vault) || getPortableVaultDescriptor();
  if (!vault || !vault.recoveryWrap) {
    throw new Error('Không tìm thấy gói Mã Khôi Phục 24 ký tự.');
  }
  const iter = validateKdfIter(vault.kdfIter);
  const normKey = normalizeRecoveryKey(recoveryKeyInput);
  if (normKey.length !== 24) {
    throw new Error('Mã Khôi Phục phải đủ 24 ký tự (VD: XXXX-XXXX-XXXX-XXXX-XXXX-XXXX).');
  }
  let dekBytes;
  try {
    dekBytes = await unwrapDekWithSecret(vault.recoveryWrap, normKey, iter);
    const vHash = await computeDekVerifyHash(dekBytes);
    if (vault.verifyHash && vHash !== vault.verifyHash) throw new Error('Mismatch');
  } catch (_) {
    throw new Error('Mã Khôi Phục 24 ký tự không chính xác. Vui lòng kiểm tra lại từng ký tự.');
  }

  const newPassWrap = await wrapDekWithSecret(dekBytes, cleanNew, iter);
  secCfg.enabled = true;
  secCfg.encryptDrive = true;
  secCfg.kdfIter = iter;
  secCfg.passWrap = newPassWrap;
  secCfg.recoveryWrap = vault.recoveryWrap;
  secCfg.verifyHash = vault.verifyHash || await computeDekVerifyHash(dekBytes);
  secCfg.failCount = 0;
  secCfg.lockUntilTs = 0;
  activeDekBytes = dekBytes;
  try { sessionStorage.removeItem(CHKN_MANUAL_LOCK_SESS_KEY); } catch (_) {}
  if (secCfg.trustThisDevice !== false) {
    try { await saveLocalDeviceTrustDek(dekBytes, secCfg.verifyHash); } catch (_) {}
  }
  persistSecurityConfig();
  hideSecurityLockOverlay();
  startSecurityIdleWatcher();
  return true;
}

async function changeSecurityPassphrase(oldPassphrase, newPassphrase) {
  if (!isSecurityVaultEnabled()) throw new Error('Chưa bật chế độ bảo mật.');
  const cleanNew = String(newPassphrase || '');
  if (cleanNew.length < 8) throw new Error('Mật khẩu mới phải dài ít nhất 8 ký tự.');
  const iter = secCfg.kdfIter || CHKN_KDF_ITER;
  const dekBytes = await unwrapDekWithSecret(secCfg.passWrap, String(oldPassphrase || ''), iter);
  const vHash = await computeDekVerifyHash(dekBytes);
  if (vHash !== secCfg.verifyHash) throw new Error('Mật khẩu cũ không đúng.');
  secCfg.passWrap = await wrapDekWithSecret(dekBytes, cleanNew, iter);
  activeDekBytes = dekBytes;
  persistSecurityConfig();
  return true;
}

async function disableSecurityVault(currentPassphrase) {
  if (!isSecurityVaultEnabled()) return true;
  const iter = secCfg.kdfIter || CHKN_KDF_ITER;
  const dekBytes = await unwrapDekWithSecret(secCfg.passWrap, String(currentPassphrase || ''), iter);
  const vHash = await computeDekVerifyHash(dekBytes);
  if (vHash !== secCfg.verifyHash) throw new Error('Mật khẩu hiện tại không đúng.');
  secCfg.enabled = false;
  secCfg.encryptDrive = false;
  secCfg.biometricEnabled = false;
  secCfg.passWrap = null;
  secCfg.recoveryWrap = null;
  secCfg.verifyHash = '';
  secCfg.failCount = 0;
  secCfg.lockUntilTs = 0;
  activeDekBytes = null;
  clearLocalDeviceTrustDek();
  clearBiometricEnrollment();
  try { sessionStorage.removeItem(CHKN_MANUAL_LOCK_SESS_KEY); } catch (_) {}
  persistSecurityConfig();
  hideSecurityLockOverlay();
  return true;
}

async function encryptPayloadEnvelope(plainObj, meta = {}) {
  if (!isSecurityDriveEncryptionActive()) return plainObj;
  const subtle = getSubtleCrypto();
  const jsonStr = JSON.stringify(plainObj);
  const plainBytes = new TextEncoder().encode(jsonStr);
  const sha256 = await sha256HexAsync(plainBytes);
  const iv = getRandomBytes(12);
  const aesKey = await subtle.importKey('raw', activeDekBytes, { name: 'AES-GCM' }, false, ['encrypt']);
  const ctBuf = await subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, plainBytes);
  return {
    __chknEnc: 'aes-gcm-v1',
    alg: 'AES-GCM-256',
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(ctBuf)),
    sha256,
    vault: getPortableVaultDescriptor(),
    meta: {
      updatedAt: plainObj.updatedAt || new Date().toISOString(),
      deviceLabel: plainObj.deviceLabel || '',
      coreHash: plainObj.coreHash || '',
      mediaHash: plainObj.mediaHash || '',
      templateHash: plainObj.templateHash || '',
      templateName: plainObj.templateName || '',
      ...meta
    }
  };
}

async function decryptPayloadEnvelope(envelope, opts = {}) {
  if (!envelope || typeof envelope !== 'object' || !envelope.__chknEnc) {
    return envelope;
  }
  const subtle = getSubtleCrypto();
  let dekBytes = activeDekBytes;

  if (!dekBytes && opts && opts.passphrase && envelope.vault) {
    const iter = validateKdfIter(envelope.vault.kdfIter);
    dekBytes = await unwrapDekWithSecret(envelope.vault.passWrap, opts.passphrase, iter);
    const vHash = await computeDekVerifyHash(dekBytes);
    if (envelope.vault.verifyHash && vHash !== envelope.vault.verifyHash) {
      throw new Error('Sai mật khẩu giải mã dữ liệu.');
    }
    if (opts.adoptToSession) {
      activeDekBytes = dekBytes;
      secCfg.enabled = true;
      secCfg.encryptDrive = true;
      secCfg.kdfIter = iter;
      secCfg.passWrap = envelope.vault.passWrap;
      secCfg.recoveryWrap = envelope.vault.recoveryWrap || secCfg.recoveryWrap;
      secCfg.verifyHash = envelope.vault.verifyHash || vHash;
      persistSecurityConfig();
    }
  } else if (!dekBytes && opts && opts.recoveryKey && envelope.vault) {
    const iter = validateKdfIter(envelope.vault.kdfIter);
    dekBytes = await unwrapDekWithSecret(envelope.vault.recoveryWrap, normalizeRecoveryKey(opts.recoveryKey), iter);
    const vHash = await computeDekVerifyHash(dekBytes);
    if (envelope.vault.verifyHash && vHash !== envelope.vault.verifyHash) {
      throw new Error('Sai Mã Khôi Phục 24 ký tự.');
    }
  }

  if (!dekBytes) {
    // Máy mới gặp dữ liệu đã mã hóa trên Drive → lưu tạm vault và mở màn hình nhập mật khẩu giải mã
    if (envelope.vault) {
      secPendingRemoteVault = envelope.vault;
      showSecurityLockOverlay('remote-decrypt');
    }
    const err = new Error('Dữ liệu trên Google Drive được mã hóa AES-256 — cần nhập Mật khẩu bảo mật để giải mã.');
    err.code = 'NEED_PASSPHRASE';
    throw err;
  }

  const aesKey = await subtle.importKey('raw', dekBytes, { name: 'AES-GCM' }, false, ['decrypt']);
  let plainBuf;
  try {
    plainBuf = await subtle.decrypt(
      { name: 'AES-GCM', iv: base64ToBytes(envelope.iv) },
      aesKey,
      base64ToBytes(envelope.ct)
    );
  } catch (_) {
    const err = new Error('Không giải mã được dữ liệu (sai khóa hoặc tệp bị thay đổi).');
    err.code = 'DECRYPT_FAILED';
    throw err;
  }

  const plainBytes = new Uint8Array(plainBuf);
  if (envelope.sha256) {
    const actualSha = await sha256HexAsync(plainBytes);
    if (actualSha !== envelope.sha256) {
      const err = new Error('Tệp dữ liệu không khớp mã kiểm tra toàn vẹn SHA-256.');
      err.code = 'CHECKSUM_MISMATCH';
      throw err;
    }
  }
  return JSON.parse(new TextDecoder().decode(plainBytes));
}

/* ==========================================================================
   MÀN HÌNH KHÓA APP & TỰ KHÓA KHI NHÀN RỖI
   ========================================================================== */
function lockAppNow(reason = 'manual') {
  if (!isSecurityVaultEnabled()) {
    if (reason === 'manual' && typeof showToast === 'function') {
      showToast('Hãy bật Khóa Bảo mật ở Tab 9 trước khi sử dụng Khóa nhanh.', 'warn');
    }
    return;
  }
  activeDekBytes = null;
  if (reason === 'manual') {
    try { sessionStorage.setItem(CHKN_MANUAL_LOCK_SESS_KEY, '1'); } catch (_) {}
  }
  showSecurityLockOverlay(reason);
  updateSecurityUi();
}

function showSecurityLockOverlay(mode = 'unlock') {
  const overlay = document.getElementById('securityLockOverlay');
  if (!overlay) return;
  const sub = document.getElementById('secLockSubtitle');
  const errEl = document.getElementById('secLockError');
  const inp = document.getElementById('inpSecUnlockPass');
  const recWrap = document.getElementById('secLockRecoveryWrap');
  const wipeBtn = document.getElementById('btnSecLockWipe');
  const bioBtn = document.getElementById('btnSecBioUnlock');
  const chkTrust = document.getElementById('chkSecLockTrustDevice');
  if (errEl) { errEl.textContent = ''; errEl.hidden = true; }
  if (inp) inp.value = '';
  if (recWrap) recWrap.hidden = true;
  if (wipeBtn) wipeBtn.hidden = (secCfg.failCount || 0) < 5;
  if (chkTrust) chkTrust.checked = secCfg.trustThisDevice !== false;
  const showBio = !secPendingRemoteVault && hasBiometricEnrollment();
  if (bioBtn) bioBtn.hidden = !showBio;
  if (sub) {
    if (mode === 'remote-decrypt') {
      sub.textContent = 'Dữ liệu trên Google Drive được mã hóa AES-256. Nhập Mật khẩu bảo mật đã đặt trên máy chính để giải mã & tự đồng bộ về thiết bị này.';
    } else if (showBio) {
      sub.textContent = 'Chạm nút Vân tay / Khuôn mặt bên dưới để mở khóa nhanh, hoặc nhập Mật khẩu bảo mật.';
    } else if (mode === 'idle') {
      sub.textContent = `Ứng dụng đã tự động khóa sau ${secCfg.idleLockMinutes || 10} phút không thao tác để bảo vệ dữ liệu nhân sự.`;
    } else {
      sub.textContent = 'Nhập Mật khẩu bảo mật để mở khóa dữ liệu quản trị Đội CHKN.';
    }
  }
  overlay.classList.add('open');
  overlay.hidden = false;
  if (!showBio) setTimeout(() => { if (inp) inp.focus(); }, 60);
}

function hideSecurityLockOverlay() {
  const overlay = document.getElementById('securityLockOverlay');
  if (!overlay) return;
  overlay.classList.remove('open');
  overlay.hidden = true;
}

async function handleUnlockSubmit(e) {
  if (e && e.preventDefault) e.preventDefault();
  const inp = document.getElementById('inpSecUnlockPass');
  const errEl = document.getElementById('secLockError');
  const chkTrust = document.getElementById('chkSecLockTrustDevice');
  const pass = inp ? inp.value : '';
  const trustThisDevice = chkTrust ? chkTrust.checked : (secCfg.trustThisDevice !== false);
  try {
    if (secPendingRemoteVault) {
      await unlockSecurityVault(pass, { vault: secPendingRemoteVault, adoptVault: true, trustThisDevice });
      secPendingRemoteVault = null;
      if (typeof showToast === 'function') showToast('🔓 Đã mở khóa & giải mã dữ liệu thành công!');
      if (typeof syncWithDriveAuto === 'function') await syncWithDriveAuto('startup', { showFeedback: true });
    } else {
      await unlockSecurityVault(pass, { trustThisDevice });
      if (typeof showToast === 'function') showToast('🔓 Đã mở khóa ứng dụng!');
      if (typeof syncWithDriveAuto === 'function' && isDriveBridgeConfigured() && driveCfg.autoSync !== false) {
        await syncWithDriveAuto('unlock');
      }
    }
  } catch (err) {
    if (errEl) { errEl.textContent = err.message || String(err); errEl.hidden = false; }
    const wipeBtn = document.getElementById('btnSecLockWipe');
    if (wipeBtn && (secCfg.failCount || 0) >= 5) wipeBtn.hidden = false;
  }
}

function toggleLockRecoveryPanel() {
  const wrap = document.getElementById('secLockRecoveryWrap');
  if (wrap) wrap.hidden = !wrap.hidden;
}

async function handleRecoveryUnlockSubmit() {
  const keyEl = document.getElementById('inpSecRecoveryKey');
  const newPassEl = document.getElementById('inpSecRecoveryNewPass');
  const errEl = document.getElementById('secLockError');
  try {
    const vault = secPendingRemoteVault || getPortableVaultDescriptor();
    await recoverSecurityVaultWithKey(keyEl ? keyEl.value : '', newPassEl ? newPassEl.value : '', { vault });
    secPendingRemoteVault = null;
    if (typeof showToast === 'function') showToast('✅ Đã khôi phục quyền truy cập & đặt mật khẩu mới thành công!');
    if (typeof syncWithDriveAuto === 'function' && isDriveBridgeConfigured()) {
      syncWithDriveAuto('local-change');
    }
  } catch (err) {
    if (errEl) { errEl.textContent = err.message || String(err); errEl.hidden = false; }
  }
}

function startSecurityIdleWatcher() {
  if (secIdleTimer) { clearInterval(secIdleTimer); secIdleTimer = null; }
  secLastActivityTs = Date.now();
  if (!secIdleListenersWired && typeof document !== 'undefined') {
    secIdleListenersWired = true;
    const touch = () => { secLastActivityTs = Date.now(); };
    ['pointerdown', 'keydown', 'touchstart', 'scroll'].forEach(evt => {
      document.addEventListener(evt, touch, { passive: true });
    });
  }
  secIdleTimer = setInterval(() => {
    if (!isSecurityVaultEnabled() || isAppSecurityLocked()) return;
    const mins = Number(secCfg.idleLockMinutes || 0);
    if (mins <= 0) return;
    if (Date.now() - secLastActivityTs >= mins * 60 * 1000) {
      lockAppNow('idle');
    }
  }, 15000);
}

/* ==========================================================================
   GÓI KHÔI PHỤC TOÀN PHẦN (.CHKNBACKUP) 4 TẦNG (CORE + ẢNH 3X4 + MẪU .XLSX)
   ========================================================================== */
async function buildTemplateSyncPayload() {
  if (!state.template || !state.template.buf || !state.template.name) {
    return {
      type: 'chkn_template_pack_v1',
      updatedAt: new Date().toISOString(),
      templateName: '',
      templateHash: '',
      base64: ''
    };
  }
  const bytes = new Uint8Array(state.template.buf);
  const b64 = bytesToBase64(bytes);
  return {
    type: 'chkn_template_pack_v1',
    updatedAt: new Date().toISOString(),
    templateName: state.template.name,
    templateHash: quickHashStr(state.template.name + '|' + b64),
    size: bytes.byteLength,
    base64: b64
  };
}

async function applyTemplateSyncPayload(tplData) {
  if (!tplData || typeof tplData !== 'object') return false;
  if (!tplData.base64 || !tplData.templateName) return false;
  const bytes = base64ToBytes(tplData.base64);
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  let ok = false;
  if (typeof tryRegisterTemplateBuffer === 'function') {
    ok = await tryRegisterTemplateBuffer(tplData.templateName, buf, true, { silentSync: true });
  }
  if (ok && tplData.templateHash && typeof driveCfg !== 'undefined') {
    driveCfg.lastTemplateHash = tplData.templateHash;
    if (typeof persistDriveCfg === 'function') persistDriveCfg();
  }
  return ok;
}

async function exportFullRecoveryKit(opts = {}) {
  const core = buildCoreSyncPayload();
  const media = buildMediaSyncPayload();
  const template = await buildTemplateSyncPayload();
  const kitPlain = {
    type: 'chkn_recovery_kit_v2',
    appVersion: typeof APP_VERSION !== 'undefined' ? APP_VERSION : '2.2.0',
    createdAt: new Date().toISOString(),
    driveUrl: (typeof driveCfg !== 'undefined' && driveCfg.url) ? driveCfg.url : '',
    core,
    media,
    template
  };

  let outObj = kitPlain;
  if (isSecurityDriveEncryptionActive()) {
    outObj = await encryptPayloadEnvelope(kitPlain, {
      kitType: 'chkn_recovery_kit_v2',
      recordCount: records.length,
      hasTemplate: !!template.base64
    });
  } else {
    const rawBytes = new TextEncoder().encode(JSON.stringify(kitPlain));
    outObj = { ...kitPlain, sha256: await sha256HexAsync(rawBytes) };
  }

  const blob = new Blob([JSON.stringify(outObj, null, 2)], { type: 'application/json' });
  const stamp = new Date().toISOString().slice(0, 10);
  const fileName = `CHKN_KhoiPhuc_ToanPhan_${stamp}.chknbackup`;
  if (opts && opts.returnPayloadOnly) return { fileName, payload: outObj, blob };
  if (typeof downloadBlob === 'function') {
    downloadBlob(blob, fileName, 'schedExport');
  } else if (typeof downloadBlobRaw === 'function') {
    downloadBlobRaw(blob, fileName);
  }
  if (typeof showToast === 'function') {
    showToast(`📦 Đã tạo Gói Khôi phục Toàn phần (${records.length} hồ sơ, ${media.avatarCount} ảnh 3×4${template.templateName ? ', kèm biểu mẫu ' + template.templateName : ''})!`);
  }
  return { fileName, payload: outObj, blob };
}

async function importFullRecoveryKitObject(rawObj, opts = {}) {
  let kit = rawObj;
  const resolveDecOpts = () => {
    let pass = opts && opts.passphrase ? opts.passphrase : '';
    let recKey = opts && opts.recoveryKey ? opts.recoveryKey : '';
    if (!activeDekBytes && !pass && !recKey && typeof prompt === 'function') {
      pass = prompt('Gói khôi phục này được mã hóa AES-256.\nNhập Mật khẩu bảo mật (hoặc dán Mã Khôi Phục 24 ký tự):') || '';
      if (normalizeRecoveryKey(pass).length === 24) {
        recKey = pass;
        pass = '';
      }
    }
    return { passphrase: pass, recoveryKey: recKey, adoptToSession: true };
  };

  if (kit && kit.type === 'chkn_email_bundle_v1' && kit.core) {
    const unwrapLayer = async (layer) => {
      if (!layer) return null;
      if (layer.__chknEnc) return decryptPayloadEnvelope(layer, resolveDecOpts());
      return layer;
    };
    kit = {
      type: 'chkn_recovery_kit_v2',
      core: await unwrapLayer(kit.core),
      media: await unwrapLayer(kit.media),
      template: await unwrapLayer(kit.template)
    };
  } else if (kit && kit.__chknEnc) {
    kit = await decryptPayloadEnvelope(rawObj, resolveDecOpts());
  }
  if (!kit || (kit.type !== 'chkn_recovery_kit_v2' && kit.type !== 'chkn_core_sync_v1') || (!kit.core && !Array.isArray(kit.records))) {
    throw new Error('Tệp không phải Gói Khôi phục Toàn phần CHKN hợp lệ.');
  }
  if (kit.type === 'chkn_core_sync_v1') {
    kit = { type: 'chkn_recovery_kit_v2', core: kit, media: null, template: null };
  }
  await applyCoreSyncPayload(kit.core);
  let mediaCount = 0;
  if (kit.media && kit.media.avatars) {
    mediaCount = await applyMediaSyncPayload(kit.media);
  }
  let tplRestored = false;
  if (kit.template && kit.template.base64) {
    tplRestored = await applyTemplateSyncPayload(kit.template);
  }
  if (kit.driveUrl && typeof driveCfg !== 'undefined' && !driveCfg.url) {
    driveCfg.url = kit.driveUrl;
    if (typeof persistDriveCfg === 'function') persistDriveCfg();
    if (typeof loadDriveConfig === 'function') loadDriveConfig();
  }
  if (typeof renderDashboardTab === 'function') renderDashboardTab();
  if (typeof renderStorageTierStats === 'function') renderStorageTierStats();
  if (typeof showToast === 'function') {
    showToast(`✅ Đã khôi phục 100% dữ liệu (${records.length} hồ sơ, ${mediaCount} ảnh 3×4${tplRestored ? ', đã khôi phục Biểu mẫu đơn vị' : ''})!`);
  }
  return { ok: true, records: records.length, mediaCount, tplRestored };
}

async function importFullRecoveryKitFile(file) {
  if (!file) return;
  try {
    const text = await file.text();
    const obj = JSON.parse(text);
    await importFullRecoveryKitObject(obj);
  } catch (err) {
    alert('Lỗi khôi phục Gói Toàn phần: ' + (err.message || err));
  }
}

/* ==========================================================================
   QUẢN LÝ THIẾT BỊ, MÃ GHÉP NỐI 5 PHÚT, THU HỒI TỪ XA & XÓA SẠCH MÁY CÔNG CỘNG
   ========================================================================== */
async function registerCurrentDeviceToken() {
  if (typeof isDriveBridgeConfigured !== 'function' || !isDriveBridgeConfigured()) return false;
  try {
    ensureDriveDeviceIdentity();
    const res = await callDriveBridge('registerDevice', {
      deviceId: driveCfg.deviceId,
      deviceLabel: driveCfg.deviceLabel
    });
    if (res && res.ok && res.deviceToken) {
      driveCfg.deviceToken = res.deviceToken;
      driveCfg.bridgeVersion = res.bridgeVersion || '2.0';
      persistDriveCfg();
      updateSecurityUi();
      return true;
    }
  } catch (_) {}
  return false;
}

async function generateDevicePairingCodeUi() {
  if (typeof isDriveBridgeConfigured !== 'function' || !isDriveBridgeConfigured()) {
    return alert('Hãy kết nối Google Drive Bridge v2.0 ở Tab 9 trước.');
  }
  const box = document.getElementById('secPairingCodeBox');
  if (box) { box.hidden = false; box.innerHTML = '⏳ Đang tạo mã ghép nối 1 lần (hiệu lực 5 phút)...'; }
  try {
    const res = await callDriveBridge('createPairingCode');
    const pairBundle = `CHKN-PAIR:${res.code}|${driveCfg.url}`;
    if (box) {
      box.innerHTML = `
        <div style="display:flex;flex-direction:column;gap:8px">
          <div>Mã ghép nối 1 lần (hết hạn sau <b>5 phút</b>): <code style="font-size:16px;font-weight:800;letter-spacing:2px;color:var(--teal)">${esc(res.code)}</code></div>
          <div class="small muted">Copy chuỗi bên dưới gửi sang thiết bị mới (PC/điện thoại) rồi dán vào mục <b>"Đăng nhập nhanh bằng Mã ghép nối"</b>:</div>
          <div class="row center" style="gap:6px">
            <input type="text" id="inpGeneratedPairBundle" value="${esc(pairBundle)}" readonly style="flex:1;font-family:monospace;font-size:12px" />
            <button type="button" class="btn sm teal" onclick="copyGeneratedPairBundle()">📋 Copy chuỗi ghép nối</button>
          </div>
        </div>`;
    }
    if (typeof showToast === 'function') showToast(`🔑 Đã tạo mã ghép nối ${res.code} (hiệu lực 5 phút)!`);
  } catch (err) {
    if (box) box.innerHTML = `<span style="color:var(--err)">❌ ${esc(err.message || err)} (Hãy cập nhật CHKN_Drive_Bridge.gs bản v2.0 để dùng tính năng này).</span>`;
  }
}

function copyGeneratedPairBundle() {
  const el = document.getElementById('inpGeneratedPairBundle');
  if (!el) return;
  el.select();
  try { navigator.clipboard.writeText(el.value); } catch (_) { document.execCommand('copy'); }
  if (typeof showToast === 'function') showToast('Đã copy chuỗi ghép nối thiết bị mới!');
}

async function redeemDevicePairingUi() {
  const inp = document.getElementById('inpRedeemPairBundle');
  const raw = (inp ? inp.value : '').trim();
  if (!raw) return alert('Hãy dán chuỗi CHKN-PAIR:... lấy từ máy chính.');
  let code = '';
  let url = driveCfg.url || '';
  const m = /^CHKN-PAIR:([A-Z0-9]{4,10})\|(.+)$/i.exec(raw);
  if (m) {
    code = m[1].toUpperCase();
    url = normalizeDriveBridgeUrl(m[2].trim());
  } else {
    code = raw.toUpperCase();
  }
  if (!url) return alert('Chưa có Web App URL — hãy dán đầy đủ chuỗi CHKN-PAIR:MÃ|https://script.google.com/...');

  try {
    ensureDriveDeviceIdentity();
    const resp = await fetch(url, {
      method: 'POST',
      mode: 'cors',
      credentials: 'omit',
      redirect: 'follow',
      body: JSON.stringify({
        action: 'redeemPairingCode',
        pairingCode: code,
        deviceId: driveCfg.deviceId,
        deviceLabel: driveCfg.deviceLabel
      })
    });
    const data = JSON.parse(await resp.text());
    if (!data || !data.ok) throw new Error((data && data.error) || 'Mã ghép nối không hợp lệ.');

    driveCfg.url = url;
    driveCfg.deviceToken = data.deviceToken;
    driveCfg.pin = ''; // Không cần lưu PIN gốc trên máy mới
    driveCfg.autoSync = true;
    persistDriveCfg();
    loadDriveConfig();
    if (inp) inp.value = '';
    if (typeof showToast === 'function') showToast('✅ Ghép nối thành công! Đang tự tải toàn bộ dữ liệu về máy...');
    startDriveContinuousSync();
    await syncWithDriveAuto('startup', { showFeedback: true });
    refreshPairedDevicesUi();
  } catch (err) {
    alert('Lỗi ghép nối thiết bị: ' + (err.message || err));
  }
}

async function refreshPairedDevicesUi() {
  const box = document.getElementById('secDevicesList');
  if (!box) return;
  if (typeof isDriveBridgeConfigured !== 'function' || !isDriveBridgeConfigured()) {
    box.innerHTML = '<span class="muted">Kết nối Google Drive Bridge v2.0 để quản lý &amp; thu hồi thiết bị đăng nhập từ xa.</span>';
    return;
  }
  box.innerHTML = '⏳ Đang tải danh sách thiết bị đang đăng nhập...';
  try {
    const res = await callDriveBridge('listDevices');
    const list = res.devices || [];
    if (!list.length) {
      box.innerHTML = '<span class="muted">Chưa có thiết bị nào đăng ký mã bảo mật riêng. Bấm <b>Lưu &amp; Kiểm tra kết nối</b> để cấp mã thiết bị cho máy này.</span>';
      return;
    }
    box.innerHTML = `<div style="display:flex;flex-direction:column;gap:6px">${list.map(d => {
      const isMe = d.deviceId === driveCfg.deviceId;
      const statusBadge = d.revoked
        ? '<span class="pill expired">Đã thu hồi</span>'
        : (isMe ? '<span class="pill valid">Máy này</span>' : '<span class="pill teal">Đang hoạt động</span>');
      return `<div class="row center between" style="padding:7px 10px;border:1px solid var(--ln);border-radius:8px;background:var(--sf-2);gap:8px;flex-wrap:wrap">
        <div>
          <b>${esc(d.deviceLabel || d.deviceId)}</b> ${statusBadge}
          <div class="small muted">Truy cập gần nhất: ${esc(fmtSyncDateTime(d.lastSeenAt))}</div>
        </div>
        ${d.revoked ? '' : `<button type="button" class="btn sm danger" data-did="${esc(d.deviceId)}" data-dlbl="${esc(d.deviceLabel || d.deviceId)}" onclick="revokePairedDeviceUi(this.dataset.did, this.dataset.dlbl)">🚫 Thu hồi quyền</button>`}
      </div>`;
    }).join('')}</div>`;
  } catch (err) {
    box.innerHTML = `<span class="small muted">Tính năng Quản lý thiết bị yêu cầu cập nhật <code>CHKN_Drive_Bridge.gs</code> bản v2.0 (${esc(err.message || err)}).</span>`;
  }
}

async function revokePairedDeviceUi(targetDeviceId, label) {
  if (!confirm(`Thu hồi quyền đồng bộ Google Drive của thiết bị "${label}"?\n\nThiết bị đó sẽ bị chặn đồng bộ ngay lập tức (hữu ích khi mất điện thoại hoặc đổi máy).`)) return;
  try {
    await callDriveBridge('revokeDevice', { targetDeviceId });
    if (typeof showToast === 'function') showToast(`🚫 Đã thu hồi quyền của "${label}"!`);
    refreshPairedDevicesUi();
    refreshSecurityAuditLogUi();
  } catch (err) {
    alert('Lỗi thu hồi thiết bị: ' + (err.message || err));
  }
}

async function refreshSecurityAuditLogUi() {
  const box = document.getElementById('secAuditLogList');
  if (!box || typeof isDriveBridgeConfigured !== 'function' || !isDriveBridgeConfigured()) return;
  try {
    const res = await callDriveBridge('getAuditLog');
    const items = (res.items || []).slice(0, 15);
    if (!items.length) {
      box.innerHTML = '<span class="small muted">Chưa có nhật ký bảo mật nào.</span>';
      return;
    }
    box.innerHTML = `<div style="display:flex;flex-direction:column;gap:4px">${items.map(it =>
      `<div class="small" style="padding:5px 8px;border-bottom:1px dashed var(--ln-soft)">
        <b>${esc(fmtSyncDateTime(it.ts))}</b> · <span class="pill">${esc(it.action)}</span> ${esc(it.detail)} <span class="muted">(${esc(it.deviceLabel)})</span>
      </div>`
    ).join('')}</div>`;
  } catch (_) {}
}

async function deleteIndexedDbWithTimeout(dbName, timeoutMs = 1500) {
  return new Promise(resolve => {
    let req;
    try {
      req = indexedDB.deleteDatabase(dbName);
    } catch (_) {
      return resolve(false);
    }
    // Hỗ trợ môi trường test mock đơn giản trả {} không có sự kiện IDBRequest
    if (!req || (typeof req.addEventListener !== 'function' && !('onsuccess' in req) && !('onerror' in req))) {
      return resolve(true);
    }
    let settled = false;
    let timer = null;
    const finish = ok => {
      if (settled) return;
      settled = true;
      if (timer && typeof clearTimeout === 'function') {
        try { clearTimeout(timer); } catch (_) {}
      }
      resolve(ok);
    };
    try {
      if (typeof setTimeout === 'function') {
        timer = setTimeout(() => finish(false), timeoutMs);
      }
    } catch (_) {}
    req.onsuccess = () => finish(true);
    req.onerror = () => finish(false);
    req.onblocked = () => finish(false);
  });
}

async function wipeLocalDeviceSafely(opts = {}) {
  const skipConfirm = !!(opts && opts.skipConfirm);
  if (!skipConfirm && !confirm(
    'Đăng xuất & Xóa toàn bộ dữ liệu lưu cục bộ trên máy này?\n\n' +
    '• Dữ liệu đã đồng bộ trên Google Drive vẫn AN TOÀN 100%.\n' +
    '• Nên dùng sau khi làm việc trên máy tính cơ quan dùng chung.\n\n' +
    'Bấm OK để đẩy đồng bộ lần cuối rồi xóa sạch máy này.'
  )) return;

  if (!isAppSecurityLocked() && typeof syncWithDriveAuto === 'function' && isDriveBridgeConfigured() && driveCfg.pendingLocalSync) {
    try { await syncWithDriveAuto('leave'); } catch (_) {}
  }

  if (secIdleTimer) {
    try { clearInterval(secIdleTimer); } catch (_) {}
    secIdleTimer = null;
  }

  try { localStorage.clear(); } catch (_) {}
  try { sessionStorage.clear(); } catch (_) {}

  const idbPromises = [];
  try {
    if (typeof indexedDB !== 'undefined' && indexedDB.deleteDatabase) {
      const idbNames = new Set([
        'CHKN_Personnel_DB',
        'chkn_files_db',
        'chkn_safety_vault_db',
        'chkn_safe_sandbox_db',
        'chkn_undo_rollback_db'
      ]);
      if (typeof getRegisteredIdbNames === 'function') {
        for (const n of getRegisteredIdbNames()) idbNames.add(n);
      }
      idbNames.forEach(dbName => {
        idbPromises.push(deleteIndexedDbWithTimeout(dbName, 1500));
      });
    }
  } catch (_) {}
  if (idbPromises.length) {
    await Promise.allSettled(idbPromises);
  }

  try {
    if (typeof caches !== 'undefined' && caches && typeof caches.keys === 'function') {
      const keys = await caches.keys();
      await Promise.allSettled(keys.map(k => caches.delete(k)));
    }
  } catch (_) {}

  try {
    if (typeof navigator !== 'undefined' && navigator.serviceWorker && typeof navigator.serviceWorker.getRegistrations === 'function') {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.allSettled(regs.map(r => r.unregister()));
    }
  } catch (_) {}

  // Xóa sạch dữ liệu nhạy cảm còn giữ trong RAM trước khi tải lại trang
  activeDekBytes = null;
  secPendingRemoteVault = null;
  secCfg = {
    enabled: false,
    encryptDrive: false,
    idleLockMinutes: 10,
    trustThisDevice: false,
    biometricEnabled: false,
    kdfIter: CHKN_KDF_ITER,
    passWrap: null,
    recoveryWrap: null,
    verifyHash: '',
    failCount: 0,
    lockUntilTs: 0,
    createdAt: ''
  };
  try { if (typeof records !== 'undefined' && Array.isArray(records)) records.length = 0; } catch (_) {}
  try {
    if (typeof state !== 'undefined' && state && typeof state === 'object') {
      if (Array.isArray(state.staff)) state.staff.length = 0;
      if (Array.isArray(state.leaves)) state.leaves.length = 0;
      if (state.schedDays && typeof state.schedDays === 'object') state.schedDays = {};
      if (state.cellOverrides && typeof state.cellOverrides === 'object') state.cellOverrides = {};
      if ('noteText' in state) state.noteText = '';
      if (state.template && typeof state.template === 'object') {
        state.template.name = '';
        state.template.buf = null;
      }
    }
  } catch (_) {}
  try {
    if (typeof driveCfg !== 'undefined' && driveCfg && typeof driveCfg === 'object') {
      driveCfg.url = '';
      driveCfg.pin = '';
      driveCfg.deviceToken = '';
      driveCfg.lastRemoteCoreUpdatedAt = '';
      driveCfg.lastSyncedCoreHash = '';
      driveCfg.pendingLocalSync = false;
      driveCfg.pendingLocalEditedAt = '';
    }
  } catch (_) {}
  try { if (typeof pendingInboxItems !== 'undefined' && Array.isArray(pendingInboxItems)) pendingInboxItems.length = 0; } catch (_) {}
  try { if (typeof lastScannedPages !== 'undefined' && Array.isArray(lastScannedPages)) lastScannedPages.length = 0; } catch (_) {}
  try { if (typeof safeSandboxMemSnapshot !== 'undefined') safeSandboxMemSnapshot = null; } catch (_) {}
  try {
    if (typeof chknUndoMemFallback !== 'undefined' && chknUndoMemFallback && typeof chknUndoMemFallback.clear === 'function') {
      chknUndoMemFallback.clear();
    }
  } catch (_) {}

  if (typeof location !== 'undefined' && location.reload) {
    setTimeout(() => location.reload(), 200);
  }
}

/* ==========================================================================
   GIAO DIỆN CÀI ĐẶT BẢO MẬT TRONG TAB 9
   ========================================================================== */
function updateSecurityUi() {
  const enabled = isSecurityVaultEnabled();
  const bdg = document.getElementById('secVaultBadge');
  const btnQuickLock = document.getElementById('btnQuickLock');
  const setupBox = document.getElementById('secSetupBox');
  const activeBox = document.getElementById('secActiveBox');
  const selIdle = document.getElementById('selSecIdleMinutes');
  const chkEnc = document.getElementById('chkSecEncryptDrive');

  if (bdg) {
    bdg.textContent = enabled
      ? (secCfg.encryptDrive !== false ? 'Bảo mật: Khóa App + AES-256 BẬT' : 'Bảo mật: Khóa App BẬT')
      : 'Bảo mật: Chưa bật';
    bdg.className = enabled ? 'badge ok' : 'badge';
  }
  if (btnQuickLock) btnQuickLock.hidden = !enabled;
  if (setupBox) setupBox.hidden = enabled;
  if (activeBox) activeBox.hidden = !enabled;
  if (selIdle) selIdle.value = String(secCfg.idleLockMinutes != null ? secCfg.idleLockMinutes : 10);
  if (chkEnc) chkEnc.checked = secCfg.encryptDrive !== false;

  const chkTrust = document.getElementById('chkSecTrustDevice');
  if (chkTrust) chkTrust.checked = secCfg.trustThisDevice !== false;

  const bioBtn = document.getElementById('btnSecBioToggle');
  const bioStatus = document.getElementById('secBioStatusText');
  const bioEnrolled = hasBiometricEnrollment();
  const bioAvail = isBiometricSupported();
  if (bioBtn) {
    bioBtn.hidden = !enabled || (!bioAvail && !bioEnrolled);
    bioBtn.textContent = bioEnrolled ? '✅ Đang bật Vân tay (Bấm để tắt)' : '👆 Bật mở khóa Vân tay';
    bioBtn.classList.toggle('primary', !bioEnrolled);
    bioBtn.classList.toggle('teal', bioEnrolled);
  }
  if (bioStatus) {
    const publicNote = ' Lưu ý: tắt "Ghi nhớ thiết bị này" khi dùng máy tính công cộng / dùng chung.';
    if (bioEnrolled) {
      bioStatus.textContent = '👆 Mở khóa Vân tay / Khuôn mặt đang BẬT trên thiết bị này.' + publicNote;
    } else if (bioAvail) {
      bioStatus.textContent = 'Thiết bị này hỗ trợ mở khóa bằng Vân tay / Khuôn mặt.' + publicNote;
    } else {
      bioStatus.textContent = publicNote.trim();
    }
  }
}

/* ==========================================================================
   GHI NHỚ THIẾT BỊ TIN CẬY (CỤC BỘ) & MỞ KHÓA VÂN TAY / KHUÔN MẶT (WEBAUTHN)
   - Khóa cục bộ KHÔNG BAO GIỜ đồng bộ lên Google Drive.
   - Đổi sang thiết bị khác vẫn BẮT BUỘC nhập Mật khẩu bảo mật để giải mã Drive.
   ========================================================================== */
async function wrapDekWithRawKeyBytes(dekBytes, keyBytes) {
  const subtle = getSubtleCrypto();
  const iv = getRandomBytes(12);
  const aesKey = await subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['encrypt']);
  const ctBuf = await subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, dekBytes);
  return { iv: bytesToBase64(iv), ct: bytesToBase64(new Uint8Array(ctBuf)) };
}

async function unwrapDekWithRawKeyBytes(wrapObj, keyBytes) {
  const subtle = getSubtleCrypto();
  const aesKey = await subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['decrypt']);
  const plainBuf = await subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(wrapObj.iv) },
    aesKey,
    base64ToBytes(wrapObj.ct)
  );
  return new Uint8Array(plainBuf);
}

async function saveLocalDeviceTrustDek(dekBytes, verifyHash) {
  if (!dekBytes || typeof localStorage === 'undefined') return;
  const secretBytes = getRandomBytes(32);
  const wrappedDek = await wrapDekWithRawKeyBytes(dekBytes, secretBytes);
  const rec = {
    v: 1,
    verifyHash: verifyHash || secCfg.verifyHash || '',
    secretB64: bytesToBase64(secretBytes),
    wrappedDek,
    updatedAt: new Date().toISOString()
  };
  try { localStorage.setItem(CHKN_LOCAL_TRUST_KEY, JSON.stringify(rec)); } catch (_) {}
}

function clearLocalDeviceTrustDek() {
  try { localStorage.removeItem(CHKN_LOCAL_TRUST_KEY); } catch (_) {}
}

async function tryAutoUnlockTrustedDevice() {
  if (!isSecurityVaultEnabled() || secCfg.trustThisDevice === false) return false;
  try {
    if (typeof sessionStorage !== 'undefined' && sessionStorage.getItem(CHKN_MANUAL_LOCK_SESS_KEY) === '1') {
      return false;
    }
  } catch (_) {}
  try {
    const raw = JSON.parse(localStorage.getItem(CHKN_LOCAL_TRUST_KEY) || 'null');
    if (!raw || !raw.secretB64 || !raw.wrappedDek) return false;
    if (secCfg.verifyHash && raw.verifyHash && raw.verifyHash !== secCfg.verifyHash) return false;
    const dekBytes = await unwrapDekWithRawKeyBytes(raw.wrappedDek, base64ToBytes(raw.secretB64));
    const vHash = await computeDekVerifyHash(dekBytes);
    if (secCfg.verifyHash && vHash !== secCfg.verifyHash) return false;
    activeDekBytes = dekBytes;
    hideSecurityLockOverlay();
    startSecurityIdleWatcher();
    updateSecurityUi();
    return true;
  } catch (_) {
    return false;
  }
}

async function toggleTrustedDeviceSettingUi(enabled) {
  secCfg.trustThisDevice = !!enabled;
  if (secCfg.trustThisDevice && activeDekBytes) {
    try { await saveLocalDeviceTrustDek(activeDekBytes, secCfg.verifyHash); } catch (_) {}
  } else if (!secCfg.trustThisDevice) {
    clearLocalDeviceTrustDek();
  }
  persistSecurityConfig();
  if (typeof showToast === 'function') {
    showToast(secCfg.trustThisDevice
      ? '✅ Đã ghi nhớ thiết bị cá nhân này (nhớ TẮT trên máy công cộng / dùng chung).'
      : 'Đã tắt ghi nhớ thiết bị này — an toàn hơn cho máy công cộng, sẽ hỏi mật khẩu mỗi lần mở lại.');
  }
}

function isBiometricSupported() {
  try {
    if (typeof window === 'undefined' || !window.PublicKeyCredential) return false;
    if (!navigator.credentials || !navigator.credentials.create || !navigator.credentials.get) return false;
    const proto = typeof location !== 'undefined' ? location.protocol : '';
    const host = typeof location !== 'undefined' ? location.hostname : '';
    return proto === 'https:' || host === 'localhost' || host === '127.0.0.1';
  } catch (_) {
    return false;
  }
}

function hasBiometricEnrollment() {
  if (!isBiometricSupported() || !isSecurityVaultEnabled()) return false;
  try {
    const raw = JSON.parse(localStorage.getItem(CHKN_LOCAL_BIO_KEY) || 'null');
    if (!raw || !raw.credIdB64 || !raw.secretB64 || !raw.wrappedDek) return false;
    if (secCfg.verifyHash && raw.verifyHash && raw.verifyHash !== secCfg.verifyHash) return false;
    return true;
  } catch (_) {
    return false;
  }
}

function clearBiometricEnrollment() {
  try { localStorage.removeItem(CHKN_LOCAL_BIO_KEY); } catch (_) {}
}

async function enableBiometricUnlockUi() {
  if (!isBiometricSupported()) {
    alert('Trình duyệt / thiết bị này chưa hỗ trợ mở khóa Vân tay (cần mở qua HTTPS trên Android/iOS hoặc Windows Hello).');
    return false;
  }
  if (!activeDekBytes) {
    alert('Vui lòng mở khóa ứng dụng bằng mật khẩu trước khi bật Vân tay.');
    return false;
  }
  try {
    const challenge = getRandomBytes(32);
    const userId = getRandomBytes(16);
    const rpId = (typeof location !== 'undefined' && location.hostname) ? location.hostname : 'localhost';
    const cred = await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: { name: 'Quản trị Đội CHKN', id: rpId },
        user: { id: userId, name: 'chkn-admin', displayName: 'Quản trị Đội CHKN' },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 }
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'preferred'
        },
        timeout: 60000
      }
    });
    if (!cred || !cred.rawId) throw new Error('Không nhận được xác thực sinh trắc học từ thiết bị.');
    const secretBytes = getRandomBytes(32);
    const wrappedDek = await wrapDekWithRawKeyBytes(activeDekBytes, secretBytes);
    const bioRec = {
      v: 1,
      credIdB64: bytesToBase64(new Uint8Array(cred.rawId)),
      verifyHash: secCfg.verifyHash || '',
      secretB64: bytesToBase64(secretBytes),
      wrappedDek,
      createdAt: new Date().toISOString()
    };
    localStorage.setItem(CHKN_LOCAL_BIO_KEY, JSON.stringify(bioRec));
    secCfg.biometricEnabled = true;
    persistSecurityConfig();
    if (typeof showToast === 'function') {
      showToast('👆 Đã bật mở khóa bằng Vân tay / Khuôn mặt cho thiết bị này!');
    }
    return true;
  } catch (err) {
    if (err && err.name === 'NotAllowedError') {
      if (typeof showToast === 'function') showToast('Đã hủy xác thực vân tay.', 'warn');
    } else {
      alert('Không thể bật Vân tay: ' + (err.message || err));
    }
    return false;
  }
}

function disableBiometricUnlockUi() {
  clearBiometricEnrollment();
  secCfg.biometricEnabled = false;
  persistSecurityConfig();
  if (typeof showToast === 'function') showToast('Đã tắt mở khóa Vân tay trên thiết bị này.');
}

async function toggleBiometricUnlockUi() {
  if (hasBiometricEnrollment()) {
    if (confirm('Tắt mở khóa bằng Vân tay / Khuôn mặt trên thiết bị này?')) {
      disableBiometricUnlockUi();
    }
  } else {
    await enableBiometricUnlockUi();
  }
}

async function unlockWithBiometricUi() {
  const errEl = document.getElementById('secLockError');
  if (errEl) { errEl.textContent = ''; errEl.hidden = true; }
  if (!hasBiometricEnrollment()) {
    if (errEl) { errEl.textContent = 'Thiết bị này chưa đăng ký Vân tay. Vui lòng mở bằng mật khẩu.'; errEl.hidden = false; }
    return false;
  }
  try {
    const bio = JSON.parse(localStorage.getItem(CHKN_LOCAL_BIO_KEY) || 'null');
    const challenge = getRandomBytes(32);
    const expectedChallengeB64Url = bytesToBase64Url(challenge);
    const rpId = (typeof location !== 'undefined' && location.hostname) ? location.hostname : 'localhost';
    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge,
        rpId,
        allowCredentials: [{
          id: base64ToBytes(bio.credIdB64),
          type: 'public-key'
        }],
        userVerification: 'required',
        timeout: 60000
      }
    });
    if (!assertion || !assertion.response || !assertion.response.clientDataJSON) {
      throw new Error('Xác thực vân tay không hợp lệ (thiếu clientDataJSON).');
    }
    let clientData = null;
    try {
      const cdStr = new TextDecoder().decode(new Uint8Array(assertion.response.clientDataJSON));
      clientData = JSON.parse(cdStr);
    } catch (_) {
      throw new Error('Không đọc được dữ liệu xác thực sinh trắc học (clientDataJSON).');
    }
    if (!clientData || clientData.type !== 'webauthn.get') {
      throw new Error('Loại xác thực sinh trắc học không hợp lệ.');
    }
    if (clientData.challenge !== expectedChallengeB64Url) {
      throw new Error('Thử thách (challenge) xác thực vân tay không khớp.');
    }
    if (typeof location !== 'undefined' && location.origin && location.origin !== 'null' && clientData.origin !== location.origin) {
      throw new Error('Nguồn trang (origin) xác thực vân tay không khớp.');
    }
    const dekBytes = await unwrapDekWithRawKeyBytes(bio.wrappedDek, base64ToBytes(bio.secretB64));
    const vHash = await computeDekVerifyHash(dekBytes);
    if (secCfg.verifyHash && vHash !== secCfg.verifyHash) {
      throw new Error('Khóa vân tay đã cũ do đổi mật khẩu. Vui lòng nhập mật khẩu mới và bật lại Vân tay.');
    }
    activeDekBytes = dekBytes;
    secCfg.failCount = 0;
    secCfg.lockUntilTs = 0;
    try { sessionStorage.removeItem(CHKN_MANUAL_LOCK_SESS_KEY); } catch (_) {}
    if (secCfg.trustThisDevice !== false) {
      try { await saveLocalDeviceTrustDek(dekBytes, secCfg.verifyHash || vHash); } catch (_) {}
    }
    persistSecurityConfig();
    hideSecurityLockOverlay();
    startSecurityIdleWatcher();
    if (typeof showToast === 'function') showToast('👆 Đã mở khóa bằng Vân tay thành công!');
    if (typeof syncWithDriveAuto === 'function' && isDriveBridgeConfigured() && driveCfg.autoSync !== false) {
      await syncWithDriveAuto('unlock');
    }
    return true;
  } catch (err) {
    if (err && err.name === 'NotAllowedError') {
      if (errEl) { errEl.textContent = 'Bạn đã hủy quét vân tay. Chạm lại nút Vân tay hoặc nhập mật khẩu.'; errEl.hidden = false; }
    } else if (errEl) {
      errEl.textContent = err.message || String(err);
      errEl.hidden = false;
    }
    return false;
  }
}

async function handleEnableSecurityVaultUi() {
  const p1 = (document.getElementById('inpSecNewPass1')?.value || '');
  const p2 = (document.getElementById('inpSecNewPass2')?.value || '');
  const idleMins = Number(document.getElementById('selSecIdleMinutes')?.value || 10);
  const encDrive = document.getElementById('chkSecEncryptDrive') ? document.getElementById('chkSecEncryptDrive').checked : true;
  if (p1.length < 8) return alert('Mật khẩu bảo mật phải dài ít nhất 8 ký tự (khuyên dùng chữ + số).');
  if (p1 !== p2) return alert('Mật khẩu nhập lại chưa khớp.');

  try {
    const { recoveryKey } = await setupSecurityVault(p1, { encryptDrive: encDrive, idleLockMinutes: idleMins });
    const rkBox = document.getElementById('secRecoveryKeyDisplay');
    const rkVal = document.getElementById('secRecoveryKeyCode');
    if (rkVal) rkVal.textContent = recoveryKey;
    if (rkBox) rkBox.hidden = false;
    const i1 = document.getElementById('inpSecNewPass1');
    const i2 = document.getElementById('inpSecNewPass2');
    if (i1) i1.value = '';
    if (i2) i2.value = '';
    if (typeof showToast === 'function') showToast('🔐 Đã bật Khóa App & Mã hóa AES-256! Hãy lưu Mã Khôi Phục 24 ký tự ngay.');
    if (encDrive && typeof isDriveBridgeConfigured === 'function' && isDriveBridgeConfigured()) {
      await pushAllToDrive(true, { silent: true });
    }
  } catch (err) {
    alert('Lỗi thiết lập bảo mật: ' + (err.message || err));
  }
}

function copyRecoveryKeyCode() {
  const txt = document.getElementById('secRecoveryKeyCode')?.textContent || '';
  if (!txt) return;
  try { navigator.clipboard.writeText(txt); } catch (_) {}
  if (typeof showToast === 'function') showToast('Đã copy Mã Khôi Phục 24 ký tự — hãy cất ở nơi thật an toàn!');
}

function saveSecurityPreferencesUi() {
  const selIdle = document.getElementById('selSecIdleMinutes');
  const chkEnc = document.getElementById('chkSecEncryptDrive');
  if (selIdle) secCfg.idleLockMinutes = Number(selIdle.value) || 0;
  if (chkEnc) secCfg.encryptDrive = chkEnc.checked;
  persistSecurityConfig();
  startSecurityIdleWatcher();
  if (typeof showToast === 'function') showToast('Đã lưu cài đặt bảo mật.');
}

async function handleChangeSecurityPassUi() {
  const oldP = prompt('Nhập Mật khẩu bảo mật HIỆN TẠI:');
  if (!oldP) return;
  const newP = prompt('Nhập Mật khẩu bảo mật MỚI (tối thiểu 8 ký tự):');
  if (!newP) return;
  try {
    await changeSecurityPassphrase(oldP, newP);
    if (typeof showToast === 'function') showToast('✅ Đã đổi Mật khẩu bảo mật thành công!');
    if (isSecurityDriveEncryptionActive() && isDriveBridgeConfigured()) {
      await pushAllToDrive(false, { silent: true });
    }
  } catch (err) {
    alert('Lỗi đổi mật khẩu: ' + (err.message || err));
  }
}

async function handleDisableSecurityVaultUi() {
  const curP = prompt('Nhập Mật khẩu bảo mật hiện tại để TẮT khóa & mã hóa:');
  if (!curP) return;
  if (typeof confirm === 'function' && !confirm(
    '⚠️ CẢNH BÁO KHI TẮT MÃ HÓA AES-256:\n\n' +
    '• Các bản sao lưu cũ trên Google Drive, gói Ảnh thẻ 3×4 (media), Biểu mẫu đơn vị (template) và tệp .chknbackup đã xuất trước đó VẪN CÒN Ở DẠNG MÃ HÓA.\n' +
    '• Hãy giữ lại Mã Khôi Phục 24 ký tự / Mật khẩu cũ để mở lại các bản sao lưu cũ khi cần!\n\n' +
    'Bấm OK để tiếp tục tắt Khóa App & Mã hóa AES-256.'
  )) return;
  try {
    await disableSecurityVault(curP);
    if (typeof showToast === 'function') {
      showToast('⚠️ Đã tắt Khóa App & AES-256. Lưu ý: bản sao lưu cũ / media / template trên Drive vẫn còn mã hóa — hãy giữ Mã Khôi Phục cũ!', 'warn');
    }
    if (isDriveBridgeConfigured()) await pushAllToDrive(false, { silent: true });
  } catch (err) {
    alert('Không thể tắt bảo mật: ' + (err.message || err));
  }
}

async function initSecurityBootGuard() {
  loadSecurityConfig();
  if (!isSecurityVaultEnabled()) return;
  // Nếu máy này đã bật Vân tay (trên điện thoại): hiện nút Vân tay để mở 1 chạm
  if (hasBiometricEnrollment()) {
    showSecurityLockOverlay('unlock');
    startSecurityIdleWatcher();
    return;
  }
  // Nếu máy này là thiết bị tin cậy (PC/điện thoại đã mở khóa trước đó) & không bị khóa tay: tự mở khóa êm ái
  const unlocked = await tryAutoUnlockTrustedDevice();
  if (unlocked) {
    if (typeof syncWithDriveAuto === 'function' && isDriveBridgeConfigured() && driveCfg.autoSync !== false) {
      syncWithDriveAuto('startup');
    }
    return;
  }
  showSecurityLockOverlay('unlock');
  startSecurityIdleWatcher();
}
