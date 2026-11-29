const { createServer } = require('node:http');
const { randomBytes } = require('node:crypto');
const { callbackOrigin, callbackPath } = require('./settings');

function isAuthorizationUrl(value, supabaseOrigin, redirect) {
    try {
        const url = new URL(value);
        const target = new URL(url.searchParams.get('redirect_to'));
        const expected = new URL(redirect);
        if (['redirect_to', 'provider', 'code_challenge_method', 'code_challenge'].some(key => url.searchParams.getAll(key).length !== 1)) return false;
        const flow = target.searchParams.get('sb_flow_id');
        target.searchParams.delete('sb_flow_id');
        return url.origin === supabaseOrigin && !url.username && !url.password && url.pathname === '/auth/v1/authorize' &&
            url.searchParams.get('provider') === 'google' && url.searchParams.get('code_challenge_method')?.toLowerCase() === 's256' &&
            /^[\w-]{43,128}$/.test(url.searchParams.get('code_challenge') || '') && target.href === expected.href &&
            (!flow || /^[\w-]{8,64}$/.test(flow));
    } catch { return false; }
}

function createOAuth({ supabaseOrigin, openExternal, onCallback }) {
    let pending;
    let starting = false;
    function close() {
        if (!pending) return;
        clearTimeout(pending.timer);
        pending.server.close();
        pending = null;
    }
    async function prepare() {
        if (starting) throw new Error('Google sign-in is already opening.');
        starting = true;
        close();
        const nonce = randomBytes(24).toString('base64url');
        const redirect = `${callbackOrigin}${callbackPath}?mr99_state=${nonce}`;
        const callback = new URL(callbackOrigin);
        const server = createServer((req, res) => {
            let url;
            try { url = new URL(req.url, callbackOrigin); } catch { /* Reject malformed paths below. */ }
            if (req.method !== 'GET' || req.headers.host !== callback.host || url?.origin !== callbackOrigin ||
                url.pathname !== callbackPath || url.searchParams.get('mr99_state') !== nonce || pending?.server !== server || !pending.opened) {
                res.writeHead(404, { Connection: 'close' }).end();
                return;
            }
            const code = url.searchParams.get('code');
            const flowId = url.searchParams.get('sb_flow_id');
            const result = new URLSearchParams();
            if (code && /^[\w-]{12,256}$/.test(code)) result.set('code', code);
            else result.set('error', 'cancelled');
            if (flowId && /^[\w-]{8,64}$/.test(flowId)) result.set('sb_flow_id', flowId);
            res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store',
                'Content-Security-Policy': "default-src 'none'", 'Referrer-Policy': 'no-referrer', Connection: 'close' });
            res.end('Return to MR99 to finish signing in. You can close this tab.');
            close();
            onCallback(result.toString());
        });
        pending = { server, redirect, timer: setTimeout(close, 5 * 60_000) };
        try {
            await new Promise((resolve, reject) => {
                server.once('error', reject);
                server.listen(Number(callback.port), callback.hostname, () => { server.removeListener('error', reject); resolve(); });
            });
        } catch {
            close();
            throw new Error('The Google sign-in callback port is unavailable. Close any other MR99 session and try again.');
        } finally { starting = false; }
        return redirect;
    }
    async function open(value) {
        if (typeof value !== 'string' || value.length > 8192 || !pending || pending.opened ||
            !isAuthorizationUrl(value, supabaseOrigin, pending.redirect)) throw new Error('Invalid Google sign-in request.');
        pending.opened = true;
        try { await openExternal(value); }
        catch { close(); throw new Error('Could not open your default browser.'); }
    }
    return { prepare, open, close };
}

module.exports = { createOAuth, isAuthorizationUrl };
