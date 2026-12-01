// web-v2-route.test.mjs — hash 路由解析 + 教程完成态触发（main.js 用，纯函数无 DOM）。

import test from 'node:test';
import assert from 'node:assert/strict';

import { parseRoute, ROUTE_NAMES } from '../../js/ui.js';
import { markTutorialDone, needsTutorial, readTutorialVersion } from '../../js/state.js';
import { shouldOpenTutorial, tutorialNormalizeIndex, tutorialStepAt, TUTORIAL_TOTAL_STEPS } from '../../js/onboarding.js';
import { ONBOARDING } from '../../content/onboarding.js';

function makeStorage(initial) {
  const map = new Map();
  if (initial) {
    for (const key of Object.keys(initial)) map.set(key, initial[key]);
  }
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    }
  };
}

test('parseRoute：浮层路由都识得，未知/空返回空路由', () => {
  assert.deepEqual(ROUTE_NAMES, ['gallery', 'about', 'screening', 'history', 'settings', 'agent', 'tutorial', 'report']);
  for (const name of ROUTE_NAMES) {
    const route = parseRoute('#' + name);
    assert.equal(route.name, name);
    assert.equal(route.id, null);
  }
  assert.equal(parseRoute('#').name, '');
  assert.equal(parseRoute('').name, '');
  assert.equal(parseRoute('#nope').name, '');
  assert.equal(parseRoute(null).name, '');
  assert.equal(parseRoute('#report/journey-mx4-abc12').name, 'report');
  assert.equal(parseRoute('#report/journey-mx4-abc12').id, 'journey-mx4-abc12');
  assert.equal(parseRoute('#gallery?x=1').name, 'gallery');
  assert.equal(parseRoute('#report/').id, null);
});

test('shouldOpenTutorial：首次要弹；看过不弹；?tutorial=1 强制、?tutorial=0 关闭', () => {
  const storage = makeStorage();
  assert.equal(shouldOpenTutorial(storage, ''), true);
  assert.equal(shouldOpenTutorial(storage, '?tutorial=1'), true);
  assert.equal(shouldOpenTutorial(storage, '?tutorial=0'), false);
  markTutorialDone(storage, ONBOARDING.version);
  assert.equal(readTutorialVersion(storage), ONBOARDING.version);
  assert.equal(needsTutorial(storage, ONBOARDING.version), false);
  assert.equal(shouldOpenTutorial(storage, ''), false);
  assert.equal(shouldOpenTutorial(storage, '?tutorial=1'), true);
  assert.equal(shouldOpenTutorial(storage, new URLSearchParams('tutorial=1')), true);
});

test('教程步序：共 3 步，index 夹在 0..2，内容来自 content/onboarding.js', () => {
  assert.equal(TUTORIAL_TOTAL_STEPS, 3);
  assert.equal(ONBOARDING.steps.length, 3);
  assert.equal(tutorialNormalizeIndex(-5), 0);
  assert.equal(tutorialNormalizeIndex(9), 2);
  assert.equal(tutorialNormalizeIndex('1'), 1);
  assert.equal(tutorialNormalizeIndex('x'), 0);
  assert.equal(tutorialStepAt(0).id, 'welcome');
  assert.equal(tutorialStepAt(1).id, 'how');
  assert.equal(tutorialStepAt(2).id, 'data');
  assert.equal(tutorialStepAt(9).id, 'data');
  assert.ok(tutorialStepAt(1).demoHint);
  assert.equal(tutorialStepAt(2).audioLabel, ONBOARDING.steps[2].audioLabel);
});