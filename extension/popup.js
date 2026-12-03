/* xT Studio · Tiện ích đồng bộ Cookie Muse.ai
 * Sử dụng chrome.cookies để đọc đủ 4 cookie cốt lõi (httpOnly) của muse.ai
 * và gửi trực tiếp về xT Studio qua POST /admin/accounts.
 */

const $ = (id) => document.getElementById(id);
const STORE = 'xt_studio_ext_cfg';
const DEFAULT_BASE = 'http://localhost:8638';

const ESSENTIAL = ['hatch_sess', 'hatch_gw', 'hatch_vml', 'hatch_native_auth_device'];

function log(html, cls) {
  const el = $('log');
  el.className = 'show';
  el.innerHTML = cls ? `<span class="${cls}">${html}</span>` : html;
}

function normBase(v) {
  let s = (v || '').trim();
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
  s = s.replace(/\/+$/, '');
  s = s.replace(/\/v1$/i, '');
  return s;
}

async function loadCfg() {
  const o = await chrome.storage.local.get(STORE);
  const c = o[STORE] || {};
  $('base').value = c.base || DEFAULT_BASE;
  if (c.key) $('key').value = c.key;
  if (c.label) $('label').value = c.label;
}

async function saveCfg() {
  await chrome.storage.local.set({
    [STORE]: {
      base: normBase($('base').value),
      key: $('key').value.trim(),
      label: $('label').value.trim(),
    },
  });
}

async function grabCookies() {
  const all = await chrome.cookies.getAll({ domain: 'muse.ai' });
  const out = {}, exp = {};
  for (const c of all) {
    const dom = (c.domain || '').replace(/^\./, '');
    if (!dom.endsWith('muse.ai')) continue;
    out[c.name] = c.value;
    if (c.expirationDate) exp[c.name] = Math.floor(c.expirationDate);
  }
  return { cookies: out, expires: exp };
}

async function run() {
  const base = normBase($('base').value);
  const key = $('key').value.trim();
  const label = $('label').value.trim();

  if (!base) return log('Vui lòng nhập địa chỉ máy chủ xT Studio', 'bad');

  $('go').disabled = true;
  log('Đang đọc Cookie từ muse.ai…');

  try {
    const { cookies, expires } = await grabCookies();
    const names = Object.keys(cookies);
    if (!names.length) {
      return log('Không tìm thấy Cookie của muse.ai.\nHãy mở và đăng nhập https://muse.ai/ trên trình duyệt này trước.', 'bad');
    }
    const missing = ESSENTIAL.filter((n) => !(n in cookies));
    if (missing.length) {
      log(`Đọc được ${names.length} Cookie nhưng thiếu khoá phiên: ${missing.join(', ')}\nHãy đăng nhập hoàn tất trên muse.ai rồi thử lại.`, 'warn');
      return;
    }

    log(`Đã đọc ${names.length} Cookie, đang gửi về ${base} …`);

    const headers = { 'Content-Type': 'application/json' };
    if (key) headers['Authorization'] = 'Bearer ' + key;

    const r = await fetch(base + '/admin/accounts', {
      method: 'POST',
      headers,
      body: JSON.stringify({ label, name: label || undefined, cookies, expires }),
    });

    const text = await r.text();
    let data;
    try { data = JSON.parse(text); } catch (e) { data = { raw: text }; }

    if (r.status === 401) {
      return log('API Key không hợp lệ (HTTP 401). Hãy kiểm tra lại khoá xác thực trong xT Studio.', 'bad');
    }
    if (!r.ok) {
      return log(`Đồng bộ thất bại: HTTP ${r.status}\n${text.slice(0, 300)}`, 'bad');
    }

    const a = (data.added && data.added[0]) || data.account || {};
    await saveCfg();
    log(`✓ Đồng bộ thành công về xT Studio!\nNhãn: ${a.label || a.name || label || '(Tự động)'}\nSố Cookie: ${a.cookie_count || names.length}`, 'ok');
  } catch (e) {
    log('Lỗi kết nối: ' + (e && e.message ? e.message : String(e))
        + '\n\nHãy kiểm tra xT Studio đã khởi động và đúng cổng chưa.', 'bad');
  } finally {
    $('go').disabled = false;
  }
}

$('go').addEventListener('click', run);
loadCfg();
