const URL_STUDIO = 'https://studio.youtube.com/';
const CHANNEL = /^UC[A-Za-z0-9_-]{22}$/;
const VIDEO = /^[A-Za-z0-9_-]{11}$/;

function identity(config) {
  if (!CHANNEL.test(config?.channelId || '') || config?.loggedIn !== true) return null;
  return { username: config.channelId, id: config.channelId };
}

async function verify(page, expected) {
  const config = await page.evaluate(() => ({ channelId: window.ytcfg?.get('CHANNEL_ID'),
    loggedIn: window.ytcfg?.get('LOGGED_IN') === true }));
  const cookies = await page.context().cookies(URL_STUDIO);
  config.loggedIn ||= cookies.some(cookie => ['SID', '__Secure-1PSID', '__Secure-3PSID'].includes(cookie.name) && cookie.value);
  const account = identity(config);
  if (!account || (expected && account.id !== expected) || !page.url().startsWith(URL_STUDIO)) throw new Error('account_identity');
  return account;
}

function observe(url, method, status, body, request, input, state) {
  const parsed = new URL(url);
  if (parsed.origin !== 'https://studio.youtube.com' || method !== 'POST' || status < 200 || status >= 300 || body?.error) return;
  if (parsed.pathname === '/youtubei/v1/upload/createvideo' && VIDEO.test(body?.videoId || '')) {
    const channel = request?.channelId || request?.context?.user?.delegationContext?.externalChannelId;
    if (channel === input.username) state.candidate = { post_id: body.videoId, post_url: `https://www.youtube.com/watch?v=${body.videoId}` };
  }
  if (state.submitted && parsed.pathname === '/youtubei/v1/video_manager/metadata_update'
      && state.candidate && request?.encryptedVideoId === state.candidate.post_id
      && (request?.privacyState?.newPrivacy === 'PUBLIC' || request?.privacy?.newPrivacy === 'PUBLIC')) {
    state.publicSubmit = true;
  }
}

function publicProof(body, input, candidate) {
  const video = body?.videoDetails;
  const micro = body?.microformat?.playerMicroformatRenderer;
  return Boolean(VIDEO.test(candidate?.post_id || '') && body?.playabilityStatus?.status === 'OK'
    && video?.videoId === candidate.post_id && video?.channelId === input.username
    && video?.isPrivate === false && micro?.isUnlisted === false
    && video?.shortDescription === input.caption);
}

async function prepare(page, input, helpers) {
  if (typeof input.made_for_kids !== 'boolean') throw new Error('audience_missing');
  await helpers.setVideoFile(page, input.video);
  await page.waitForTimeout(5000);
  await helpers.setTitleAndDescription(page, input.caption, 'FlowFit');
  const description = page.locator('#description-textarea #textbox[contenteditable="true"]').first();
  await description.fill(input.caption);
  const title = page.locator('#title-textarea #textbox[contenteditable="true"]').first();
  await title.fill(input.caption.trim().slice(0, 95) || 'FlowFit');
  const audience = page.locator(`tp-yt-paper-radio-button[name="${input.made_for_kids ? 'VIDEO_MADE_FOR_KIDS_MFK' : 'VIDEO_MADE_FOR_KIDS_NOT_MFK'}"]`);
  await audience.click({ timeout: 10000 });
  if (await audience.getAttribute('aria-checked') !== 'true') throw new Error('audience_not_selected');
  await helpers.clickNext(page);
  const publicOption = page.locator('tp-yt-paper-radio-button[name="PUBLIC"]').first();
  await publicOption.click({ timeout: 10000 });
  if (await publicOption.getAttribute('aria-checked') !== 'true') throw new Error('public_not_selected');
}

async function submit(page, _input, beforeSubmit) {
  const button = page.locator('ytcp-button#done-button button').first();
  await button.waitFor({ state: 'visible', timeout: 15000 });
  if (await button.isDisabled()) throw new Error('publish_button_disabled');
  await beforeSubmit();
  await button.click({ timeout: 10000 });
}

async function reconcile(page, input, _account, candidate) {
  if (!VIDEO.test(candidate?.post_id || '')) return null;
  // A clean context must see the exact new video as public; owner's private preview is insufficient.
  const browser = page.context().browser();
  if (!browser) return null;
  const context = await browser.newContext();
  try {
    const watch = await context.newPage();
    await watch.goto(`https://www.youtube.com/watch?v=${candidate.post_id}`, {waitUntil:'domcontentloaded',timeout:30000});
    const body = await watch.evaluate(() => window.ytInitialPlayerResponse || null);
    return publicProof(body, input, candidate) ? { ...candidate, verified: true } : null;
  } finally { await context.close(); }
}

module.exports = { url: URL_STUDIO, identity, verify, observe, publicProof, prepare, submit, reconcile };
