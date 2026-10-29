// Receipt fields follow Instagram's configure/media response, never upload/navigation cues.
const URL_HOME = 'https://www.instagram.com/';
const HANDLE = /^[a-z0-9._]{1,30}$/;
const MEDIA_ID = /^\d{10,30}(?:_\d{1,30})?$/;
const CODE = /^[A-Za-z0-9_-]{5,30}$/;

function identity(body) {
  const user = body?.user;
  if (body?.status !== 'ok' || !HANDLE.test(user?.username?.toLowerCase() || '') || !/^\d+$/.test(String(user?.pk || ''))) return null;
  return { username: user.username.toLowerCase(), id: String(user.pk) };
}

async function verify(page, expected) {
  const response = await page.request.get(URL_HOME + 'api/v1/accounts/current_user/?edit=true',
    { headers: { 'x-ig-app-id': '936619743392459' }, timeout: 15000 });
  const user = identity(await response.json());
  const cookies = await page.context().cookies(URL_HOME);
  const account = cookies.find(cookie => cookie.name === 'ds_user_id')?.value;
  if (!user || (expected && user.username !== expected) || account !== user.id) throw new Error('account_identity');
  return user;
}

function mediaProof(media, input, account) {
  const id = String(media?.id || media?.pk || '');
  const code = media?.code;
  if (!MEDIA_ID.test(id) || !CODE.test(code || '')) return null;
  const verified = media.media_type === 2 && media.user?.username?.toLowerCase() === input.username
    && String(media.user?.pk) === account.id && media.caption?.text === input.caption
    && Number.isFinite(Number(media.taken_at)) && Number(media.taken_at) >= input.created - 30;
  return { post_id: id, code, post_url: `https://www.instagram.com/reel/${code}/`, verified };
}

function observe(url, method, status, body, input, account, submitted) {
  const parsed = new URL(url);
  if (!submitted || parsed.origin !== 'https://www.instagram.com' || method !== 'POST'
      || status < 200 || status >= 300 || body?.status !== 'ok'
      || !/^\/api\/v1\/media\/configure(?:_to_clips)?\/$/.test(parsed.pathname)) return null;
  return mediaProof(body.media, input, account);
}

async function prepare(page, input, helpers) {
  await helpers.setVideoFile(page, input.video);
  await page.waitForTimeout(5000);
  await helpers.clickNextButtons(page);
  await helpers.setCaption(page, input.caption);
  const caption = page.locator('textarea[aria-label*="caption" i],div[contenteditable="true"][role="textbox"]').first();
  if (await caption.count()) {
    const actual = await caption.evaluate(el => 'value' in el ? el.value : el.textContent);
    if (actual !== input.caption) throw new Error('caption_changed');
  } else throw new Error('caption_missing');
}

async function submit(page, _input, beforeSubmit) {
  const modal = page.locator('[role="dialog"]').last();
  const button = modal.getByRole('button', { name: /^Share$/i }).first();
  await button.waitFor({ state: 'visible', timeout: 15000 });
  if (await button.isDisabled()) throw new Error('publish_button_disabled');
  await beforeSubmit();
  // A timeout may still deliver this click; there is deliberately no click retry.
  await button.click({ timeout: 10000 });
}

async function reconcile(page, input, account, candidate) {
  if (!MEDIA_ID.test(candidate?.post_id || '')) return null;
  const response = await page.request.get(`${URL_HOME}api/v1/media/${candidate.post_id}/info/`,
    { headers: { 'x-ig-app-id': '936619743392459' }, timeout: 15000 });
  const body = await response.json();
  if (body?.status !== 'ok') return null;
  const proof = mediaProof(body.items?.[0], input, account);
  return proof?.post_id === candidate.post_id && proof?.code === candidate.code ? proof : null;
}

module.exports = { url: URL_HOME, identity, verify, observe, prepare, submit, reconcile };
