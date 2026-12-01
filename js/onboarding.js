// onboarding.js — v2 新手教程：3 步浮层（欢迎 / 三步+可拖一笔的轻量示范 / 数据与声音）。
// 文案全部来自 content/onboarding.js；完成态写 localStorage（ink-museum.onboarded.v2）。
// 首次进入由 main.js 自动打开；关于页与 ?tutorial=1 可重看；Esc / 跳过 -> 同样记为完成，不阻塞老用户。

import { ONBOARDING } from '../content/onboarding.js';
import { SCHEMA_VERSION, markTutorialDone, needsTutorial, resolveStorage } from './state.js';
import { announce, button, closeOverlay, el, focusNode, openOverlay } from './ui.js';

export const TUTORIAL_TOTAL_STEPS = 3;

export function tutorialStepAt(index) {
  const list = ONBOARDING.steps || [];
  const i = tutorialNormalizeIndex(index);
  return list[i] || null;
}

export function tutorialNormalizeIndex(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(TUTORIAL_TOTAL_STEPS - 1, n);
}

// 是否该自动弹：看过（且版本一致）就不弹；?tutorial=1 强制，?tutorial=0 关掉。
export function shouldOpenTutorial(storage, search) {
  let forced = null;
  try {
    const params = search instanceof URLSearchParams ? search : new URLSearchParams(search || '');
    forced = params.get('tutorial');
  } catch (err) {
    forced = null;
  }
  if (forced === '1') return true;
  if (forced === '0') return false;
  return needsTutorial(storage, ONBOARDING.version || SCHEMA_VERSION);
}

export function markTutorialComplete(storage) {
  return markTutorialDone(storage || resolveStorage(), ONBOARDING.version || SCHEMA_VERSION);
}

// 第 2 步的轻量示范：一张小纸面，拖一笔就出墨；不接重引擎。
export function createTutorialDemo(onFirstStroke) {
  const wrap = el('div', { class: 'tutorial-demo' });
  const canvas = el('canvas', {
    class: 'tutorial-paper',
    'aria-label': (ONBOARDING.steps && ONBOARDING.steps[1] && ONBOARDING.steps[1].demoHint) || ''
  });
  wrap.appendChild(canvas);
  const hint = el('p', { class: 'tutorial-demo-hint', text: (ONBOARDING.steps[1] && ONBOARDING.steps[1].demoHint) || '' });
  wrap.appendChild(hint);
  let ctx2d = null;
  let dpr = 1;
  let drawing = false;
  let last = null;
  let strokes = 0;
  let ready = false;

  function setup() {
    if (!canvas.isConnected) return;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width || 280));
    const height = Math.max(1, Math.round(rect.height || 130));
    dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx2d = canvas.getContext('2d');
    if (ctx2d) {
      ctx2d.lineCap = 'round';
      ctx2d.lineJoin = 'round';
    }
    ready = true;
  }

  function pointOf(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / Math.max(1, rect.width)) * canvas.width,
      y: ((event.clientY - rect.top) / Math.max(1, rect.height)) * canvas.height
    };
  }

  function markDone() {
    if (strokes < 1) return;
    hint.textContent = (ONBOARDING.steps[1] && ONBOARDING.steps[1].demoDone) || '';
    hint.classList.add('is-done');
  }

  function onDown(event) {
    if (!ready) setup();
    if (!ctx2d) return;
    event.preventDefault();
    if (typeof canvas.setPointerCapture === 'function') {
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch (err) {
        /* ignore */
      }
    }
    drawing = true;
    last = pointOf(event);
    ctx2d.strokeStyle = 'rgba(32, 26, 20, 0.82)';
    ctx2d.lineWidth = Math.max(2, 8 * dpr);
    ctx2d.beginPath();
    ctx2d.moveTo(last.x, last.y);
    ctx2d.lineTo(last.x + 0.4, last.y + 0.4);
    ctx2d.stroke();
  }

  function onMove(event) {
    if (!drawing || !ctx2d) return;
    event.preventDefault();
    const point = pointOf(event);
    ctx2d.strokeStyle = 'rgba(32, 26, 20, 0.82)';
    ctx2d.lineWidth = Math.max(2, 8 * dpr);
    ctx2d.beginPath();
    ctx2d.moveTo(last.x, last.y);
    ctx2d.lineTo(point.x, point.y);
    ctx2d.stroke();
    last = point;
  }

  function onUp() {
    if (!drawing) return;
    drawing = false;
    strokes += 1;
    markDone();
    if (strokes === 1 && typeof onFirstStroke === 'function') {
      try {
        onFirstStroke();
      } catch (err) {
        /* ignore */
      }
    }
  }

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('pointerleave', onUp);
  requestAnimationFrame(setup);

  return {
    node: wrap,
    setup,
    destroy() {
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('pointerleave', onUp);
    }
  };
}

function tutorialAudioRow(ctx) {
  const step = ONBOARDING.steps[2] || {};
  if (!step.audioLabel) return null;
  const row = el('div', { class: 'tutorial-audio' });
  const audioCtl = ctx && ctx.audio ? ctx.audio : null;
  if (!audioCtl || typeof audioCtl.toggle !== 'function') {
    row.hidden = true;
    return row;
  }
  const available = typeof audioCtl.isAvailable === 'function' ? audioCtl.isAvailable() : true;
  if (!available) {
    row.hidden = true;
    return row;
  }
  const toggle = button(step.audioLabel, { class: 'tutorial-audio-btn', pressed: false });
  toggle.addEventListener('click', () => {
    audioCtl.toggle();
    const state = typeof audioCtl.getState === 'function' ? audioCtl.getState() : { enabled: false };
    toggle.setAttribute('aria-pressed', state && state.enabled ? 'true' : 'false');
    toggle.classList.toggle('is-on', Boolean(state && state.enabled));
  });
  const initial = typeof audioCtl.getState === 'function' ? audioCtl.getState() : null;
  if (initial && initial.enabled) {
    toggle.setAttribute('aria-pressed', 'true');
    toggle.classList.add('is-on');
  }
  row.appendChild(toggle);
  return row;
}

function buildTutorialStepBody(index, ctx) {
  const step = tutorialStepAt(index);
  const body = el('div', { class: 'tutorial-body' });
  if (!step) return body;
  if (step.seal) body.appendChild(el('span', { class: 'seal-mark tutorial-seal', text: step.seal }));
  if (step.title) body.appendChild(el('h2', { class: 'tutorial-title', text: step.title }));
  const lines = Array.isArray(step.lines) ? step.lines : [];
  for (let i = 0; i < lines.length; i += 1) {
    body.appendChild(el('p', { class: 'tutorial-line', text: lines[i] }));
  }
  const items = Array.isArray(step.items) ? step.items : [];
  if (items.length) {
    const list = el('ul', { class: 'tutorial-steps' });
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      list.appendChild(
        el('li', { class: 'tutorial-step' }, [
          el('span', { class: 'seal-mark tutorial-step-seal', text: item.seal || '' }),
          el('span', { class: 'tutorial-step-label', text: item.label || '' }),
          el('span', { class: 'tutorial-step-line', text: item.line || '' })
        ])
      );
    }
    body.appendChild(list);
  }
  if (index === 1) body.appendChild(createTutorialDemo().node);
  if (index === 2) {
    const audioRow = tutorialAudioRow(ctx);
    if (audioRow) body.appendChild(audioRow);
  }
  return body;
}

// 打开教程浮层；ctx = {storage, audio, onComplete({skipped, version})}。
export function openTutorial(ctx) {
  const options = ctx || {};
  const storage = options.storage || resolveStorage();
  const skipLabel = ONBOARDING.skip || '';
  let index = 0;
  let demo = null;
  let finished = false;

  const dots = el('div', { class: 'tutorial-dots', 'aria-hidden': 'true' });
  for (let i = 0; i < TUTORIAL_TOTAL_STEPS; i += 1) dots.appendChild(el('span', { class: 'tutorial-dot' }));
  const progress = el('p', { class: 'tutorial-progress sr-only' });

  const head = el('header', { class: 'tutorial-head' }, [
    el('div', { class: 'tutorial-progress-wrap' }, [dots, progress]),
    button(skipLabel, { class: 'overlay-close tutorial-skip' })
  ]);

  const bodyHost = el('div', { class: 'tutorial-body-host' });
  const backBtn = button(options.backLabel || '', { class: 'btn btn--text tutorial-back' });
  backBtn.hidden = true;
  const primary = button('', { class: 'btn btn--primary tutorial-primary' });
  const foot = el('footer', { class: 'tutorial-foot' }, [backBtn, primary]);

  const panel = el('div', { class: 'overlay-panel tutorial-panel' }, [head, bodyHost, foot]);
  panel.setAttribute('data-testid', 'onboarding');

  function finish(skipped) {
    if (finished) return;
    finished = true;
    if (demo && typeof demo.destroy === 'function') demo.destroy();
    demo = null;
    markTutorialComplete(storage);
    if (typeof options.onComplete === 'function') {
      try {
        options.onComplete({ skipped: Boolean(skipped), version: ONBOARDING.version || SCHEMA_VERSION });
      } catch (err) {
        /* ignore */
      }
    }
    closeOverlay(wrapper);
  }

  function paintDots() {
    const nodes = dots.childNodes;
    for (let i = 0; i < nodes.length; i += 1) {
      if (nodes[i] && nodes[i].classList) nodes[i].classList.toggle('is-active', i === index);
      if (nodes[i] && nodes[i].classList) nodes[i].classList.toggle('is-done', i < index);
    }
    progress.textContent = String(index + 1) + ' / ' + String(TUTORIAL_TOTAL_STEPS);
  }

  function render() {
    const step = tutorialStepAt(index);
    while (bodyHost.firstChild) bodyHost.removeChild(bodyHost.firstChild);
    if (demo && typeof demo.destroy === 'function') demo.destroy();
    demo = null;
    const body = buildTutorialStepBody(index, options);
    bodyHost.appendChild(body);
    if (index === 1) {
      const paper = body.querySelector('.tutorial-paper');
      if (paper && paper.parentNode) {
        demo = { node: paper.parentNode, destroy() {} };
        demo.setup = null;
      }
    }
    panel.dataset.step = (step && step.id) || String(index);
    panel.dataset.index = String(index);
    backBtn.hidden = index === 0;
    primary.textContent = (step && (index === TUTORIAL_TOTAL_STEPS - 1 ? step.primary || ONBOARDING.start : step.primary || ONBOARDING.next)) || '';
    paintDots();
    announce((step && step.title) || '');
    window.setTimeout(() => focusNode(primary), 30);
  }

  primary.addEventListener('click', () => {
    if (index >= TUTORIAL_TOTAL_STEPS - 1) {
      finish(false);
      return;
    }
    index = tutorialNormalizeIndex(index + 1);
    render();
  });
  backBtn.addEventListener('click', () => {
    index = tutorialNormalizeIndex(index - 1);
    render();
  });
  const skipButton = head.querySelector('.tutorial-skip');
  if (skipButton) skipButton.addEventListener('click', () => finish(true));

  const wrapper = openOverlay(panel, {
    label: (ONBOARDING.steps && ONBOARDING.steps[0] && ONBOARDING.steps[0].title) || '',
    initialFocus: '.tutorial-primary',
    onClose() {
      // Esc / 点遮罩关闭 = 跳过：同样记为完成，避免每次进来都弹。
      if (!finished) {
        finished = true;
        markTutorialComplete(storage);
        if (typeof options.onComplete === 'function') {
          try {
            options.onComplete({ skipped: true, version: ONBOARDING.version || SCHEMA_VERSION });
          } catch (err) {
            /* ignore */
          }
        }
      }
      if (demo && typeof demo.destroy === 'function') demo.destroy();
      demo = null;
    }
  });
  render();
  return wrapper;
}