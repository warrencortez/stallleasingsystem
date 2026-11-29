const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { appOrigin, apiOrigin, isAppUrl } = require('../settings');
const { createHandler, upstreamPath } = require('../protocol');
const { createOAuth } = require('../oauth');

const supabaseOrigin = 'https://mr99-fixture.supabase.co';

test('desktop origin and proxy paths reject foreign origins and encoded traversal', () => {
    assert.equal(isAppUrl(`${appOrigin}/login`), true);
    for (const value of ['https://app/login', 'mr99://app.example/login', 'mr99://admin@app/login', 'mr99://app:99/login']) {
        assert.equal(isAppUrl(value), false, value);
    }
    assert.equal(upstreamPath('/api/v1/tenants/abc'), true);
    for (const value of ['//api/v1/admin', '/api/v1/a/../private', '/api/v1/a/%2e%2e/private', '/api/v1/a%5cb', '/api/v1/a%252fb']) {
        assert.equal(upstreamPath(value), false, value);
    }
});

test('packaged startup enforces CSP and the proxy preserves headers and payloads', async () => {
    const requests = [];
    const handle = createHandler({ renderer: path.join(__dirname, '../renderer'), supabaseOrigin,
        fetcher: async (url, options) => {
            requests.push({ url, options });
            if (url.endsWith('/redirect')) return new Response(null, { status: 302, headers: { Location: 'https://example.test' } });
            if (url.endsWith('/uploads/report.html')) return new Response('<script>alert(1)</script>', { headers: { 'content-type': 'text/html' } });
            return Response.json({ success: true });
        } });
    const startup = await handle(new Request(`${appOrigin}/desktop/startup`));
    assert.equal(startup.status, 200);
    assert.match(startup.headers.get('content-security-policy'), /script-src 'self'/);
    assert.match(await startup.text(), /Retry connection/);
    const response = await handle(new Request(`${appOrigin}/api/v1/payments?status=paid`, { method: 'POST',
        headers: { Authorization: 'Bearer fixture', 'Content-Type': 'application/json', Cookie: 'private=value' }, body: '{"id":1}' }));
    assert.equal(response.status, 200);
    assert.equal(requests[0].url, `${apiOrigin}/api/v1/payments?status=paid`);
    assert.equal(requests[0].options.headers.get('authorization'), 'Bearer fixture');
    assert.equal(requests[0].options.headers.has('cookie'), false);
    assert.equal(requests[0].options.body.toString(), '{"id":1}');
    const upload = await handle(new Request(`${appOrigin}/uploads/report.html`, { headers: { Authorization: 'Bearer ignored' } }));
    assert.equal(upload.headers.get('content-type'), 'application/octet-stream');
    assert.equal(upload.headers.get('content-disposition'), 'attachment');
    assert.equal(requests[1].options.headers.has('authorization'), false);
    const redirect = await handle(new Request(`${appOrigin}/api/v1/redirect`));
    assert.equal(redirect.status, 502);
    assert.equal(requests[2].options.redirect, 'manual');
    assert.equal((await handle(new Request('mr99://foreign/api/v1/payments'))).status, 403);
});

test('Google loopback accepts only the validated system-browser request and exact nonce once', async () => {
    const opened = [], callbacks = [];
    const oauth = createOAuth({ supabaseOrigin, openExternal: async url => opened.push(url), onCallback: value => callbacks.push(value) });
    try {
        const redirect = await oauth.prepare();
        const authorize = new URL('/auth/v1/authorize', supabaseOrigin);
        authorize.search = new URLSearchParams({ provider: 'google', redirect_to: `${redirect}&sb_flow_id=fixture-flow`,
            code_challenge_method: 'S256', code_challenge: 'a'.repeat(43) });
        await assert.rejects(oauth.open(authorize.href.replace(supabaseOrigin, 'https://other.example')), /Invalid/);
        assert.equal((await fetch(`${redirect}&code=fixture-code-123456`, { headers: { Connection: 'close' } })).status, 404);
        await oauth.open(authorize.href);
        assert.equal(opened.length, 1);
        await assert.rejects(oauth.open(authorize.href), /Invalid/);
        const wrong = new URL(redirect);
        wrong.searchParams.set('mr99_state', 'wrong');
        assert.equal((await fetch(wrong, { headers: { Connection: 'close' } })).status, 404);
        const callback = await fetch(`${redirect}&code=fixture-code-123456&sb_flow_id=fixture-flow`, { headers: { Connection: 'close' } });
        assert.equal(callback.status, 200);
        assert.deepEqual(callbacks, ['code=fixture-code-123456&sb_flow_id=fixture-flow']);
    } finally { oauth.close(); }
});
