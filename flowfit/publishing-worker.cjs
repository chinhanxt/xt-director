// AutoSocial helpers are MIT; FlowFit owns claims, account identity and publish receipts.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const readline = require('node:readline');
const { createRequire } = require('node:module');

function emit(event) { process.stdout.write(JSON.stringify(event) + '\n'); }
async function sha256(file) {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

function accountIdentity(body) {
  const data = body?.data?.user || body?.data;
  const username = data?.unique_id || data?.uniqueId || data?.username;
  const id = data?.user_id || data?.uid || data?.id;
  if (body?.message !== 'success' && body?.status_code !== 0) return null;
  return typeof username === 'string' && id ? { username: username.toLowerCase(), id: String(id) } : null;
}

function candidateFromResponse(url, method, httpStatus, body, input) {
  const parsed = new URL(url);
  if (parsed.hostname !== 'www.tiktok.com' || method !== 'POST' || httpStatus < 200 || httpStatus >= 300) return null;
  // Upload, generic studio responses and navigation never acknowledge a new public post.
  if (!/^\/(?:api\/v1\/item\/create|api\/v1\/web\/project\/post|web\/project\/post)\/?$/.test(parsed.pathname)) return null;
  if (body?.status_code !== 0) return null;
  const item = body.aweme || body.item || body.item_info || body.data?.aweme || body.data?.item;
  const postId = item?.aweme_id || item?.id || body.item_id || body.data?.item_id;
  if (typeof postId !== 'string' || !/^\d{15,25}$/.test(postId)) return null;
  const author = item?.author?.unique_id || item?.author?.uniqueId;
  const description = item?.desc ?? item?.description;
  const created = Number(item?.create_time || item?.createTime);
  return { post_id: postId, verified: typeof author === 'string' && author.toLowerCase() === input.username
    && description === input.caption && Number.isFinite(created) && created >= input.created - 30,
    post_url: `https://www.tiktok.com/@${input.username}/video/${postId}` };
}

async function verifyAccount(page, expected) {
  const response = await page.request.get('https://www.tiktok.com/passport/web/account/info/', { timeout: 15000 });
  const identity = accountIdentity(await response.json());
  // expected rỗng = bấm Kết nối chưa có username (#158): nhận tài khoản đang đăng nhập
  if (!identity || (expected && identity.username !== expected)) throw new Error('account_identity');
  return identity;
}

async function clickOnce(page, scoreCandidate) {
  const all = page.locator('button, [role="button"]');
  const candidates = [];
  for (let i = 0; i < await all.count(); i++) {
    const candidate = all.nth(i);
    if (!await candidate.isVisible()) continue;
    const info = await candidate.evaluate(el => {
      const rect = el.getBoundingClientRect();
      return { text: el.textContent, ariaLabel: el.getAttribute('aria-label'),
        disabled: el.disabled || el.getAttribute('aria-disabled') === 'true',
        inNavigation: !!el.closest('nav,aside,[role="navigation"],[class*="sidebar"],[class*="menu"]'),
        tagName: el.tagName, role: el.getAttribute('role'), type: el.getAttribute('type'),
        className: String(el.className || ''), rect: {left:rect.left, top:rect.top, right:rect.right,
          width:rect.width, height:rect.height}, viewportWidth: innerWidth, viewportHeight: innerHeight };
    });
    const score = scoreCandidate(info);
    if (score >= 0) candidates.push({ candidate, score });
  }
  candidates.sort((a, b) => b.score - a.score);
  if (!candidates.length) throw new Error('publish_button_missing');
  // A click that times out may still reach TikTok; never force-click or try another button.
  await candidates[0].candidate.click({ timeout: 10000 });
}

async function main() {
  const lines = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  const iterator = lines[Symbol.asyncIterator]();
  const first = await iterator.next();
  const input = JSON.parse(first.value);
  const identities = { tiktok: /^[a-z0-9._]{2,24}$/, instagram: /^[a-z0-9._]{1,30}$/, youtube: /^UC[A-Za-z0-9_-]{22}$/ };
  // import (#190): nạp cookie từ file Cookie-Editor vào profile, kiểm đăng nhập không mở cửa sổ
  const connecting = input.action === 'login' || input.action === 'import';
  if (!['login', 'import', 'publish', 'reconcile'].includes(input.action) || !identities[input.platform]
      || !/^[a-f0-9]{12}$/.test(input.account_id)
      || (input.action === 'import' && !Array.isArray(input.cookies))
      || !(identities[input.platform].test(input.username) || (connecting && input.username === ''))) throw new Error('input');
  if (input.platform !== 'tiktok') {
    try { emit(await require('./publishing-platforms.cjs').run(input, {emit,iterator,sha256})); }
    finally { lines.close(); }
    return;
  }
  let context, submitted = false, candidate = null, receipt;
  try {
    const playwrightPath = process.env.FLOWFIT_PLAYWRIGHT_MODULE;
    const requireFrom = playwrightPath ? createRequire(path.resolve(playwrightPath)) : require;
    const { chromium } = requireFrom('playwright');
    const upstream = path.resolve(__dirname, 'vendor/AutoSocial/src/tiktok-uploader.js');
    const { _flowfit: helpers } = require(upstream);
    // Upstream progress can contain page data; the worker protocol emits only bounded receipts.
    console.log = () => {};
    console.error = () => {};
    context = await chromium.launchPersistentContext(input.profile, { headless: input.action !== 'login',
      viewport: { width: 1400, height: 1000 }, locale: 'en-US', timezoneId: 'Asia/Ho_Chi_Minh' });
    if (input.action === 'import') await context.addCookies(input.cookies);
    const page = context.pages()[0] || await context.newPage();
    await page.goto('https://www.tiktok.com/tiktokstudio/upload', { waitUntil: 'domcontentloaded', timeout: 60000 });
    if (connecting) {
      const deadline = Date.now() + (input.action === 'import' ? 30000 : 300000);
      while (Date.now() < deadline) {
        try {
          const identity = await verifyAccount(page, input.username);
          receipt = { status: 'ready', username: identity.username };
          break;
        } catch { await page.waitForTimeout(2000); }
      }
      receipt ||= { status: 'failed', pre_submit: true };
    } else {
      await verifyAccount(page, input.username);
      if (await sha256(input.video) !== input.video_sha256) throw new Error('video_changed');
      const base = { account_id: input.account_id, username: input.username, video_sha256: input.video_sha256 };
      if (input.action === 'reconcile') {
        // Without a post ID from this exact submit response, scraping recent posts can misidentify a repost.
        candidate = input.receipt?.candidate;
        if (candidate && /^\d{15,25}$/.test(candidate.post_id)) {
          await page.goto(`https://www.tiktok.com/@${input.username}/video/${candidate.post_id}`, {waitUntil:'domcontentloaded'});
          const item = await page.evaluate(() => {
            const script = document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__');
            const body = script ? JSON.parse(script.textContent) : {};
            return body.__DEFAULT_SCOPE__?.['webapp.video-detail']?.itemInfo?.itemStruct;
          });
          if (String(item?.id) === candidate.post_id && item?.author?.uniqueId?.toLowerCase() === input.username
              && item?.desc === input.caption && Number(item?.createTime) >= input.created - 30) {
            receipt = { ...base, status: 'published', post_id: candidate.post_id,
              post_url: `https://www.tiktok.com/@${input.username}/video/${candidate.post_id}`, evidence: 'publish-response' };
          }
        }
        receipt ||= { ...base, status: 'unknown', candidate };
      } else {
        await helpers.setVideoFile(page, input.video);
        await helpers.waitForUploadReady(page);
        await helpers.setCaption(page, input.caption);
        await verifyAccount(page, input.username);
        const responseWork = new Set();
        page.on('response', response => {
          if (!response.url().startsWith('https://www.tiktok.com/')) return;
          const task = (async () => {
            try {
              const found = candidateFromResponse(response.url(), response.request().method(), response.status(), await response.json(), input);
              if (found) candidate = found;
            } catch { /* Non-JSON responses provide no publish proof. */ }
          })();
          responseWork.add(task); task.finally(() => responseWork.delete(task));
        });
        emit({ phase: 'submitting' });
        const ack = await iterator.next();
        if (JSON.parse(ack.value)?.ack !== 'submitting') throw new Error('claim_not_acknowledged');
        submitted = true;
        await clickOnce(page, helpers.getPublishCandidateScore);
        for (let i = 0; i < 30 && !candidate?.verified; i++) await page.waitForTimeout(2000);
        await Promise.allSettled(responseWork);
        receipt = candidate?.verified ? { ...base, status: 'published', post_id: candidate.post_id,
          post_url: candidate.post_url, evidence: 'publish-response' } : { ...base, status: 'unknown', candidate };
      }
    }
  } catch (error) {
    const network = /net::ERR_(?:INTERNET_DISCONNECTED|NAME_NOT_RESOLVED|CONNECTION_(?:RESET|REFUSED))/.test(String(error.message));
    const code = error.message === 'account_identity' ? 'login' : error.message === 'video_changed' ? 'integrity'
      : error.code === 'MODULE_NOT_FOUND' ? 'dependency' : network ? 'network' : 'uploader';
    receipt = { status: submitted || input.action === 'reconcile' ? 'unknown' : 'failed',
      pre_submit: !submitted, retryable: !submitted && network, code, candidate };
  } finally {
    if (context) await context.close();
    lines.close();
  }
  emit({ ...receipt, observed_at: new Date().toISOString() });
}

if (require.main === module) main().catch(() => { emit({ status: 'failed', pre_submit: true }); process.exitCode = 1; });
module.exports = { accountIdentity, candidateFromResponse, clickOnce, verifyAccount };
