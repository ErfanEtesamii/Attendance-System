// ادمین دمو: همه‌چیز را می‌بیند (مثل owner) ولی هیچ نوشتنی و هیچ خروجی/بک‌آپی ندارد. default-deny بر اساس متد.
const crypto = require('crypto');

const DEMO_ROLE = 'demo';
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

// مسیرهای GET که «دیدن صفحه» نیستند و داده را از سیستم خارج می‌کنند
const BLOCKED_GET = /\/(export|backup)(\/|$)/i;

function demoMayAccess(method, path) {
  if (method === 'GET' || method === 'HEAD') return !BLOCKED_GET.test(path);
  return method === 'POST' && path === '/admin/auth/logout';
}

const normalize = (code) => String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const hashCode = (code) => crypto.createHash('sha256').update(normalize(code)).digest('hex');
const looksLikeDemoCode = (code) => normalize(code).length === 16;

function generateCode() {
  const chars = Array.from({ length: 16 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
  return chars.match(/.{4}/g).join('-');
}

module.exports = { DEMO_ROLE, demoMayAccess, generateCode, hashCode, looksLikeDemoCode };
