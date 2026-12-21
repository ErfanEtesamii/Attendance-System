// نتیجه‌ی MBTI: ثبت دستیِ درصد چهار عامل و عنوان تیپ‌ها.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { TYPE_TITLES, fromAxes } = require('../src/content/mbtiQuestions');

describe('fromAxes', () => {
  test('هر ۱۶ تیپ عنوان دارد', () => {
    assert.equal(Object.keys(TYPE_TITLES).length, 16);
  });

  test('درصدها ثبت و جمع هر جفت ۱۰۰ می‌شود (INTJ: ۸۳٪ I، ۷۱٪ N، ۷۱٪ T، ۸۳٪ J)', () => {
    const r = fromAxes([{ letter: 'I', pct: 83 }, { letter: 'N', pct: 71 }, { letter: 'T', pct: 71 }, { letter: 'J', pct: 83 }]);
    assert.equal(r.type, 'INTJ');
    assert.deepEqual(r.scores, { E: 17, I: 83, S: 29, N: 71, F: 29, T: 71, J: 83, P: 17 });
  });

  test('نامعتبرها رد می‌شوند', () => {
    const ok = [{ letter: 'E', pct: 60 }, { letter: 'S', pct: 60 }, { letter: 'F', pct: 60 }, { letter: 'P', pct: 60 }];
    assert.equal(fromAxes(ok).type, 'ESFP');
    assert.equal(fromAxes(ok.slice(1)), null);
    assert.equal(fromAxes(ok.map((x, i) => (i === 0 ? { letter: 'S', pct: 60 } : x))), null);
    assert.equal(fromAxes(ok.map((x, i) => (i === 0 ? { ...x, pct: 49 } : x))), null);
    assert.equal(fromAxes(ok.map((x, i) => (i === 0 ? { ...x, pct: 101 } : x))), null);
    assert.equal(fromAxes(ok.map((x, i) => (i === 0 ? { ...x, pct: 60.5 } : x))), null);
    assert.equal(fromAxes('x'), null);
  });
});
