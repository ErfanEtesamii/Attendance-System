const test = require('node:test');
const assert = require('node:assert');
const { demoMayAccess, generateCode, hashCode, looksLikeDemoCode } = require('../src/utils/demoAccess');

test('ادمین دمو: فقط خواندن و خروج؛ نوشتن/خروجی/بک‌آپ بسته', () => {
  assert.ok(demoMayAccess('GET', '/admin/users'));
  assert.ok(demoMayAccess('POST', '/admin/auth/logout'));
  for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) assert.ok(!demoMayAccess(m, '/admin/users'));
  for (const p of ['/admin/system/backup', '/admin/System/BACKUP', '/admin/users/export', '/admin/ai/export/abc']) assert.ok(!demoMayAccess('GET', p), p);
});

test('کد دمو: ۱۶ نویسه، مستقل از خط تیره و بزرگی حروف، با کد ۸ رقمی اشتباه نمی‌شود', () => {
  const code = generateCode();
  assert.ok(looksLikeDemoCode(code));
  assert.strictEqual(hashCode(code), hashCode(code.toLowerCase().replace(/-/g, ' ')));
  assert.ok(!looksLikeDemoCode('12345678'));
});
