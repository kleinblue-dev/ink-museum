// web-content-v21.test.mjs — 联系入口字段与出处文案（R-10 / R-19）
import test from 'node:test';
import assert from 'node:assert/strict';
import { AUDIO } from '../../content/audio.js';
import { CONTENT } from '../../content/content.js';

test('about 联系字段：feedbackUrl 为 https，contactEmail 为空或合法邮箱', () => {
  assert.match(CONTENT.about.feedbackUrl, /^https:\/\//);
  const email = CONTENT.about.contactEmail || '';
  assert.ok(email === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
  assert.ok(CONTENT.about.privacyPolicyUrl === '' || /^https:\/\//.test(CONTENT.about.privacyPolicyUrl));
  assert.equal(CONTENT.about.version, 'v2.1.1');
});

test('关于页与伦理段的 credits 均含 CC BY 2.5，且与音频出处一致', () => {
  assert.ok(CONTENT.about.credits.includes('CC BY 2.5'));
  assert.ok(CONTENT.ethics.credits.includes('CC BY 2.5'));
  assert.ok(CONTENT.about.credits.includes('流水'));
  assert.ok(AUDIO.credit.includes('流水'));
  assert.ok(AUDIO.credit.includes('CC BY 2.5'));
});
