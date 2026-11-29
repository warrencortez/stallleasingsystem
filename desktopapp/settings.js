const scheme = 'mr99';
const appOrigin = `${scheme}://app`;
const apiOrigin = 'https://stall-leasing-server.onrender.com';
const websiteOrigin = 'https://mr99commercial.netlify.app';
const callbackOrigin = 'http://127.0.0.1:42139';
const callbackPath = '/auth/callback';

function isAppUrl(value) {
    try {
        const url = new URL(value);
        return url.protocol === `${scheme}:` && url.host === 'app' && !url.username && !url.password;
    } catch { return false; }
}

module.exports = { scheme, appOrigin, apiOrigin, websiteOrigin, callbackOrigin, callbackPath, isAppUrl };
