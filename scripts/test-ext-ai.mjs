// AI checks in `pnpm test:ext`, against a stand-in for an OpenAI-compatible server on this computer.
// No real provider is called and no key is needed.
import { createServer } from 'node:http';

export async function testAi({ context, worker, base, record, log }) {
  const calls = [];
  let answer = () => undefined;
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => { raw += d; });
    req.on('end', () => {
      const body = JSON.parse(raw);
      const call = { body, text: body.messages.at(-1).content, closed: false };
      res.on('close', () => { call.closed = !res.writableEnded; });
      calls.push(call);
      // No answer leaves the request open, like a stalled provider.
      const out = answer(call);
      if (!out) return;
      const part = (content, finish_reason = null) => res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content }, finish_reason }] })}\n\n`);
      if (!out.status && body.stream) {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        const content = JSON.stringify({ suggestions: out });
        part(content.slice(0, 20));
        // 'started' leaves the reply open after its headers and first part.
        if (out === 'started') return;
        part(content.slice(20), 'stop');
        return res.end('data: [DONE]\n\n');
      }
      res.writeHead(out.status ?? 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(out.status ? { error: out.status } : { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ suggestions: out }) } }] }));
    });
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));

  const until = async (test, problem) => {
    for (const end = Date.now() + 10000; Date.now() < end; await new Promise((ok) => setTimeout(ok, 50))) if (test()) return;
    throw new Error(problem);
  };
  const waiting = (text) => calls.find((c) => c.text.includes(text));
  const open = async (path = 'text') => {
    const page = await context.newPage();
    page.on('pageerror', (e) => record('pageerror', page.url(), e.message, e.stack));
    page.on('console', (m) => m.type() === 'error' && record('console.error', m.location().url, m.text()));
    await page.route('**/__ai/*', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><textarea style="width:600px;height:160px;font-size:16px"></textarea><textarea></textarea>' }));
    await page.goto(`${base}/__ai/${path}`);
    const field = page.locator('textarea').first();
    await field.click();
    return { page, field };
  };

  const before = await worker.evaluate(async (baseUrl) => {
    const { settings } = await chrome.storage.local.get('settings');
    await chrome.storage.local.set({ settings: { ...settings, localChecks: false, aiChecks: true, provider: { kind: 'openai-compatible', baseUrl, apiKey: 'test', model: 'stand-in' } } });
    return settings;
  }, `http://127.0.0.1:${server.address().port}/v1`);
  try {
    // The server refuses the reply schema, then answers with one unusable suggestion and one good one.
    answer = ({ body }) => body.response_format ? { status: 400 } : [
      { p: 0, original: 'The', replacements: 7 },
      { p: 0, original: 'utilize', replacements: ['use'], title: 'Simpler word', explanation: '', category: 'clarity', kind: 'none' },
    ];
    const { page, field } = await open();
    await field.fill('The team will utilize this plan tomorrow.');
    await page.locator('grammarfree-ui .mark').first().waitFor({ state: 'attached', timeout: 15000 })
      .catch(() => { throw new Error('one unusable AI suggestion lost the good one next to it'); });
    // The /try page is still open and checks its text too, so the refusal may have been to that request.
    const withSchema = calls.filter((c) => c.body.response_format).length;
    if (withSchema !== 1 || !calls[0].body.response_format) throw new Error(`the reply schema was sent ${withSchema} times to a server that refuses it, not once`);
    log('a good AI suggestion survives a bad one, on a server that refuses the reply schema');

    const stalls = async (f, text) => {
      await f.fill(text);
      await until(() => waiting(text), `no AI check was sent for "${text}"`);
      return waiting(text);
    };
    const closes = (call, when) => until(() => call.closed, `the AI request stayed open after ${when}`);
    // Known failure (issue #36): from 161.0.8210.0, Chromium's sign-in proxy drops the cancel of an
    // extension request that has no response headers yet. There such a request has to stay open, so
    // this fails once Chromium cancels it again; then delete these lines and use `closes`.
    const [major, , build] = context.browser().version().split('.').map(Number);
    const leaks = major > 161 || (major === 161 && build >= 8210);
    const closesBeforeHeaders = !leaks ? closes : async (call, when) => {
      await new Promise((ok) => setTimeout(ok, 2000));
      if (call.closed) throw new Error(`Chromium ${context.browser().version()} closed the AI request after ${when}: remove the known failure for issue #36`);
    };

    answer = () => 'started';
    const begun = await stalls(field, 'This reply starts and then stalls.');
    // Time for the headers to reach the extension.
    await new Promise((ok) => setTimeout(ok, 500));
    if (begun.closed) throw new Error('the streaming AI request was closed before the text changed');
    answer = () => undefined;
    await stalls(field, 'This text replaces it.');
    await closes(begun, 'the text changed while its reply was arriving');
    log('an AI request whose reply has started is closed on newer text');

    const old = await stalls(field, 'This first version stalls.');
    const newer = await stalls(field, 'This second version stalls too.');
    await closesBeforeHeaders(old, 'the text changed');
    if (newer.closed) throw new Error('the newer AI request was closed with the old one');
    await page.locator('textarea').nth(1).click();
    await closesBeforeHeaders(newer, 'moving to another field');
    await field.click();
    const left = await stalls(field, 'This page is about to be left.');
    await page.goto(`${base}/__ai/next`);
    await closesBeforeHeaders(left, 'leaving the page');
    await page.close();

    const last = await open('tab');
    const shut = await stalls(last.field, 'This tab is about to be closed.');
    await last.page.close();
    await closesBeforeHeaders(shut, 'closing the tab');
    log(leaks
      ? 'known failure (#36): an AI request cancelled before its response headers stays open in this Chromium'
      : 'a stalled AI request is closed on newer text, another field, leaving the page and closing the tab');
  } finally {
    await worker.evaluate((settings) => settings ? chrome.storage.local.set({ settings }) : chrome.storage.local.remove('settings'), before);
    server.closeAllConnections();
    await new Promise((ok) => server.close(ok));
  }
}
