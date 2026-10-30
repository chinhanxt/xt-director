const path = require('node:path');
const { createRequire } = require('node:module');
const adapters = { instagram: require('./publishing-instagram.cjs'), youtube: require('./publishing-youtube.cjs') };

async function run(input, { emit, iterator, sha256 }) {
  const adapter = adapters[input.platform];
  let context, receipt;
  const state = { submitted: false, candidate: input.receipt?.candidate || null, publicSubmit: false };
  try {
    const requireFrom = process.env.FLOWFIT_PLAYWRIGHT_MODULE ? createRequire(path.resolve(process.env.FLOWFIT_PLAYWRIGHT_MODULE)) : require;
    const { chromium } = requireFrom('playwright');
    const { _flowfit: helpers } = require(path.resolve(__dirname, `vendor/AutoSocial/src/${input.platform}-uploader.js`));
    console.log = () => {}; console.error = () => {};
    context = await chromium.launchPersistentContext(input.profile, {headless: input.action !== 'login',
      viewport:{width:1400,height:1000}, locale:'en-US', timezoneId:'Asia/Ho_Chi_Minh'});
    if (input.action === 'import') await context.addCookies(input.cookies);
    const page = context.pages()[0] || await context.newPage();
    await page.goto(adapter.url, {waitUntil:'domcontentloaded',timeout:60000});
    if (input.action === 'login' || input.action === 'import') {
      const deadline = Date.now() + (input.action === 'import' ? 30000 : 300000);
      while (Date.now() < deadline) {
        try {
          const account = await adapter.verify(page, input.username);
          receipt = {status:'ready',username:account.username}; break;
        } catch { await page.waitForTimeout(2000); }
      }
      receipt ||= {status:'failed',pre_submit:true,code:'login'};
    } else {
      const account = await adapter.verify(page, input.username);
      if (await sha256(input.video) !== input.video_sha256) throw new Error('video_changed');
      const base = {account_id:input.account_id,username:input.username,platform:input.platform,video_sha256:input.video_sha256};
      if (input.action === 'publish') {
        await page.route('**/*', async route => {
          const request = route.request();
          if (request.method() !== 'POST') return route.continue();
          const url = new URL(request.url());
          if (input.platform === 'instagram' && url.origin === 'https://www.instagram.com'
              && /^\/api\/v1\/media\/configure/.test(url.pathname) && !state.submitted) return route.abort();
          if (input.platform === 'youtube' && url.origin === 'https://studio.youtube.com') {
            let body; try { body = request.postDataJSON(); } catch { return route.continue(); }
            if (url.pathname === '/youtubei/v1/upload/createvideo'
                && body?.initialMetadata?.privacy?.newPrivacy !== 'PRIVATE') return route.abort();
            if (url.pathname === '/youtubei/v1/video_manager/metadata_update' && !state.submitted
                && (body?.privacyState?.newPrivacy === 'PUBLIC' || body?.privacy?.newPrivacy === 'PUBLIC')) return route.abort();
          }
          return route.continue();
        });
        const pending = new Set();
        page.on('response', response => {
          const task = (async () => {
            try {
              if (!response.url().startsWith(adapter.url)) return;
              const body = await response.json();
              if (input.platform === 'instagram') {
                const candidate = adapter.observe(response.url(),response.request().method(),response.status(),body,input,account,state.submitted);
                if (candidate) state.candidate = candidate;
              } else {
                let request; try { request = response.request().postDataJSON(); } catch { return; }
                adapter.observe(response.url(),response.request().method(),response.status(),body,request,input,state);
              }
            } catch { /* Unrecognized responses provide no post proof. */ }
          })();
          pending.add(task); task.finally(() => pending.delete(task));
        });
        await adapter.prepare(page,input,helpers);
        await adapter.verify(page,input.username);
        await adapter.submit(page,input,async () => {
          emit({phase:'submitting'});
          const ack = await iterator.next();
          if (JSON.parse(ack.value)?.ack !== 'submitting') throw new Error('claim_not_acknowledged');
          state.submitted = true;
        });
        for (let i=0;i<30;i++) {
          if (input.platform === 'instagram' && state.candidate?.verified || input.platform === 'youtube' && state.publicSubmit) break;
          await page.waitForTimeout(2000);
        }
        await Promise.allSettled(pending);
      }
      let proof = state.candidate?.verified ? state.candidate : null;
      if (input.action === 'reconcile' || input.platform === 'youtube' && state.publicSubmit) {
        proof = await adapter.reconcile(page,input,account,state.candidate);
      }
      receipt = proof?.verified ? {...base,status:'published',post_id:proof.post_id,post_url:proof.post_url,
        evidence:input.platform === 'youtube' ? 'publish-response-public-video' : 'publish-response'}
        : {...base,status:'unknown',candidate:state.candidate};
    }
  } catch (error) {
    receipt = {status: state.submitted || input.action === 'reconcile' ? 'unknown' : 'failed',
      pre_submit:!state.submitted,retryable:false,candidate:state.candidate,
      code:error.message === 'account_identity' ? 'login' : error.code === 'MODULE_NOT_FOUND' ? 'dependency' : 'uploader'};
  } finally { if (context) await context.close(); }
  return {...receipt,observed_at:new Date().toISOString()};
}

module.exports = {run};
