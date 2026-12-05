/**
 * Cloudflare Pages Function — Trạm trung chuyển đăng nhập QR mã hóa đầu-cuối (E2EE)
 * - 100% miễn phí trên Cloudflare Pages + Cloudflare KV (binding: CHKN_QR_KV)
 * - Burn-after-read: xóa ngay khỏi KV sau 1 lần PC đọc, hoặc tự hủy sau 90 giây
 * - Không bao giờ nhận hay thấy khóa giải mã K (K chỉ nằm trong mã QR & RAM của PC)
 */

const ID_RX = /^[A-Za-z0-9_-]{16,64}$/;
const MAX_CIPHER_LEN = 32768; // 32 KB

function buildCorsHeaders(request) {
  const origin = request.headers.get('Origin') || '';
  const url = new URL(request.url);
  const allowed =
    !origin ||
    origin === url.origin ||
    origin === 'https://fukado113.github.io' ||
    /^https:\/\/[a-z0-9.-]+\.(pages|workers)\.dev$/i.test(origin);

  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    'Vary': 'Origin'
  };
  if (allowed && origin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type';
  }
  return headers;
}

function jsonResp(request, obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: buildCorsHeaders(request)
  });
}

export async function onRequestOptions({ request }) {
  return new Response(null, { status: 204, headers: buildCorsHeaders(request) });
}

export async function onRequestPost({ request, env }) {
  if (!env || !env.CHKN_QR_KV) {
    return jsonResp(request, {
      ok: false,
      error: 'Chưa gắn KV Namespace CHKN_QR_KV trên Cloudflare Pages (xem CLOUDFLARE_DEPLOY.md).'
    }, 503);
  }

  let body = null;
  try {
    body = await request.json();
  } catch (_) {
    return jsonResp(request, { ok: false, error: 'Dữ liệu JSON không hợp lệ.' }, 400);
  }

  const id = String((body && body.id) || '').trim();
  const iv = String((body && body.iv) || '').trim();
  const ciphertext = String((body && body.ciphertext) || '').trim();

  if (!ID_RX.test(id)) {
    return jsonResp(request, { ok: false, error: 'Mã phiên QR không hợp lệ.' }, 400);
  }
  if (!iv || iv.length > 64 || !ciphertext || ciphertext.length > MAX_CIPHER_LEN) {
    return jsonResp(request, { ok: false, error: 'Gói mã hóa không hợp lệ hoặc vượt quá 32KB.' }, 400);
  }

  await env.CHKN_QR_KV.put(
    'qr:' + id,
    JSON.stringify({ iv, ciphertext, ts: Date.now() }),
    { expirationTtl: 90 }
  );

  return jsonResp(request, { ok: true, expiresIn: 90 }, 200);
}

export async function onRequestGet({ request, env }) {
  if (!env || !env.CHKN_QR_KV) {
    return jsonResp(request, {
      ok: false,
      error: 'Chưa gắn KV Namespace CHKN_QR_KV trên Cloudflare Pages.'
    }, 503);
  }

  const url = new URL(request.url);
  const id = String(url.searchParams.get('id') || '').trim();
  if (!ID_RX.test(id)) {
    return jsonResp(request, { ok: false, error: 'Mã phiên QR không hợp lệ.' }, 400);
  }

  const key = 'qr:' + id;
  const raw = await env.CHKN_QR_KV.get(key);
  if (!raw) {
    return jsonResp(request, { ok: true, status: 'pending' }, 200);
  }

  // Burn-after-read: xóa ngay lập tức sau khi PC đọc 1 lần
  try {
    await env.CHKN_QR_KV.delete(key);
  } catch (_) {}

  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch (_) {
    return jsonResp(request, { ok: false, error: 'Gói phiên bị lỗi.' }, 500);
  }

  return jsonResp(request, {
    ok: true,
    status: 'ready',
    iv: parsed.iv || '',
    ciphertext: parsed.ciphertext || ''
  }, 200);
}
