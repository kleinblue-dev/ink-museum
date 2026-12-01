// js/screening.js — 心迹筛查：介绍 → PHQ-9 九题 → GAD-7 七题 → 睡眠影响 → 备注 → 生成报告。
// 一屏一题、4 选项、可上一题、进度「第 i 题，共 16 题」、缺题拦截；提交用共享评估模块，本机落库。
// 导出：openScreening(ctx) → 浮层元素（ctx 见 docs/V2_SPEC.md §12 与 frontend-core 契约）。

import { ASSESSMENT, GAD7, PHQ9, SLEEP_ITEM } from '../content/instruments.js';
import { CONTENT } from '../content/content.js';
import { REPORT, SCREENING_UI } from '../content/report.js';
import { evaluateAssessment } from './assessment/scales.js';
import { buildScreeningReport } from './assessment/report.js';
import { loadReports, makeReportId, resolveStorage, saveReport } from './state.js';
import { openReport } from './report-ui.js';
import { announce, button, clearNode, closeOverlay, el, openOverlay, toast } from './ui.js';

const SCRN_STYLES = {
  body: { display: 'flex', 'flex-direction': 'column', gap: '18px', 'padding-top': '6px' },
  kicker: { margin: '0', color: 'var(--text-ink-3, #6f6759)', 'font-size': '11px', 'letter-spacing': '0.34em', 'text-indent': '0.17em' },
  lead: { margin: '0', color: 'var(--text-ink, #1d1a16)', 'font-size': 'clamp(18px, 2.2vw, 24px)', 'line-height': '1.7', 'letter-spacing': '0.06em' },
  line: { margin: '0', color: 'var(--text-ink-2, #5c5448)', 'font-size': '13px', 'line-height': '2' },
  progress: { display: 'flex', 'flex-direction': 'column', gap: '8px' },
  progressText: { margin: '0', color: 'var(--text-ink-3, #6f6759)', 'font-size': '11.5px', 'letter-spacing': '0.2em' },
  progressTrack: { position: 'relative', height: '2px', background: 'var(--line-ink, rgba(29, 26, 22, 0.14))', overflow: 'hidden' },
  progressBar: { position: 'absolute', top: '0', left: '0', height: '100%', background: 'var(--seal)', transition: 'width 320ms var(--ease-ink)' },
  prompt: { margin: '0', color: 'var(--text-ink, #1d1a16)', 'font-size': 'clamp(17px, 2vw, 22px)', 'font-weight': '400', 'line-height': '1.85', 'letter-spacing': '0.04em' },
  options: { display: 'flex', 'flex-direction': 'column', gap: '10px', margin: '0', padding: '0', border: '0' },
  option: {
    display: 'flex',
    'align-items': 'center',
    'justify-content': 'flex-start',
    width: '100%',
    'min-height': '52px',
    padding: '12px 18px',
    color: 'var(--text-ink, #1d1a16)',
    'font-family': 'var(--serif)',
    'font-size': '15px',
    'letter-spacing': '0.08em',
    'text-align': 'left',
    border: '1px solid var(--line-ink, rgba(29, 26, 22, 0.14))',
    'border-radius': '2px',
    background: 'var(--surface-paper-2, #efe8da)',
    transition: 'border-color 220ms var(--ease-ink), background 220ms var(--ease-ink), color 220ms var(--ease-ink)'
  },
  optionOn: { 'border-color': 'var(--seal)', background: 'var(--seal-wash, rgba(158, 59, 46, 0.12))', color: 'var(--text-ink, #1d1a16)' },
  foot: { display: 'flex', 'flex-wrap': 'wrap', 'align-items': 'center', 'justify-content': 'space-between', gap: '10px 18px', 'margin-top': 'auto', 'padding-top': '16px', border: '0', 'border-top': '1px solid var(--line-ink, rgba(29, 26, 22, 0.14))' },
  footGroup: { display: 'flex', 'flex-wrap': 'wrap', gap: '10px 18px' },
  note: {
    width: '100%',
    'min-height': '92px',
    padding: '12px 14px',
    color: 'var(--text-ink, #1d1a16)',
    'font-family': 'var(--serif)',
    'font-size': '14px',
    'line-height': '1.8',
    border: '1px solid var(--line-ink, rgba(29, 26, 22, 0.14))',
    'border-radius': '2px',
    background: 'var(--surface-paper-2, #efe8da)',
    resize: 'vertical'
  },
  noteFoot: { display: 'flex', 'justify-content': 'space-between', gap: '12px', color: 'var(--text-ink-3, #6f6759)', 'font-size': '11px', 'letter-spacing': '0.1em' },
  consent: { display: 'flex', 'flex-direction': 'column', gap: '8px', margin: '4px 0 0' },
  check: { display: 'flex', 'align-items': 'center', gap: '10px', color: 'var(--text-ink-2, #5c5448)', 'font-size': '12.5px', 'line-height': '1.7', cursor: 'pointer' },
  hint: { margin: '0', color: 'var(--text-ink-3, #6f6759)', 'font-size': '11px', 'line-height': '1.8' }
};


const SCRN_THEME = {
  paper: 'var(--surface-paper, #f7f2e7)',
  ink: 'var(--text-ink, #1d1a16)',
  ink2: 'var(--text-ink-2, #5c5448)',
  lineStrong: 'var(--line-ink-strong, rgba(29, 26, 22, 0.3))',
  seal: 'var(--seal, #9e3b2e)',
  sealDim: 'var(--seal-dim, rgba(158, 59, 46, 0.55))',
  sealWash: 'var(--seal-wash, rgba(158, 59, 46, 0.12))',
  scrim: 'var(--overlay-scrim-strong, rgba(247, 242, 231, 0.94))'
};

function scrnTheme(wrapper) {
  if (!wrapper || !wrapper.style) return;
  wrapper.style.setProperty('background', SCRN_THEME.scrim);
  const panels = wrapper.querySelectorAll('.overlay-panel');
  for (let i = 0; i < panels.length; i += 1) {
    panels[i].style.setProperty('background', SCRN_THEME.paper);
    panels[i].style.setProperty('color', SCRN_THEME.ink);
    panels[i].style.setProperty('box-shadow', '0 24px 70px -48px rgba(29, 26, 22, 0.45)');
  }
  const buttons = wrapper.querySelectorAll('.btn');
  for (let i = 0; i < buttons.length; i += 1) {
    const node = buttons[i];
    const primary = node.classList.contains('btn--primary');
    node.style.setProperty('color', primary ? SCRN_THEME.seal : SCRN_THEME.ink);
    node.style.setProperty('border-color', primary ? SCRN_THEME.sealDim : SCRN_THEME.lineStrong);
    node.style.setProperty('background', primary ? SCRN_THEME.sealWash : 'transparent');
  }
  const closes = wrapper.querySelectorAll('.overlay-close');
  for (let i = 0; i < closes.length; i += 1) {
    closes[i].style.setProperty('color', SCRN_THEME.ink2);
    closes[i].style.setProperty('border-bottom', '1px solid ' + SCRN_THEME.lineStrong);
  }
}

function scrnTotalQuestions() {
  return PHQ9.items.length + GAD7.items.length;
}

function scrnQuestionAt(index) {
  if (index < PHQ9.items.length) {
    return { part: 'phq9', def: PHQ9, itemIndex: index, globalIndex: index };
  }
  const gadIndex = index - PHQ9.items.length;
  return { part: 'gad7', def: GAD7, itemIndex: gadIndex, globalIndex: index };
}

function scrnAnswerOf(state, question) {
  return question.part === 'phq9' ? state.phq9[question.itemIndex] : state.gad7[question.itemIndex];
}

function scrnSetAnswer(state, question, value) {
  if (question.part === 'phq9') state.phq9[question.itemIndex] = value;
  else state.gad7[question.itemIndex] = value;
}

function scrnCreateState(ctx) {
  return {
    ctx: ctx || {},
    screen: 'intro',
    qIndex: 0,
    phq9: new Array(PHQ9.items.length).fill(null),
    gad7: new Array(GAD7.items.length).fill(null),
    sleep: null,
    note: '',
    upload: false,
    research: false,
    startedMs: 0,
    startedAt: null,
    finished: false
  };
}

function scrnStorage(state) {
  if (state.ctx && state.ctx.storage) return state.ctx.storage;
  return resolveStorage();
}

function scrnMode(state) {
  try {
    if (state.ctx && typeof state.ctx.mode === 'function') return state.ctx.mode();
  } catch (err) {
    /* ignore */
  }
  return 'local';
}

function scrnNotify(state, text) {
  if (!text) return;
  if (state.ctx && typeof state.ctx.toast === 'function') state.ctx.toast(text);
  else toast(text);
  if (state.ctx && typeof state.ctx.announce === 'function') state.ctx.announce(text);
  else announce(text);
}

function scrnFill(template, vars) {
  return String(template).replace(/\{(\w+)\}/g, (match, key) => (vars[key] == null ? match : String(vars[key])));
}

function scrnProgress(state, question) {
  const total = scrnTotalQuestions();
  const text = scrnFill(SCREENING_UI.progress, { i: question.globalIndex + 1, n: total });
  const wrap = el('div', { class: 'screening-progress', style: SCRN_STYLES.progress });
  wrap.appendChild(el('p', { class: 'screening-progress-text', text: text, style: SCRN_STYLES.progressText, role: 'status' }));
  const track = el('div', {
    class: 'screening-progress-track',
    style: SCRN_STYLES.progressTrack,
    role: 'progressbar',
    'aria-valuemin': '1',
    'aria-valuemax': String(total),
    'aria-valuenow': String(question.globalIndex + 1),
    'aria-valuetext': text
  });
  const bar = el('span', { class: 'screening-progress-bar', style: SCRN_STYLES.progressBar });
  bar.style.width = Math.round(((question.globalIndex + 1) / total) * 100) + '%';
  track.appendChild(bar);
  wrap.appendChild(track);
  return wrap;
}

function scrnOptionButtons(state, options, selectedValue, onChoose) {
  const group = el('div', { class: 'screening-options', style: SCRN_STYLES.options, role: 'group' });
  for (let i = 0; i < options.length; i += 1) {
    const option = options[i];
    const node = el('button', {
      class: 'screening-option' + (selectedValue === option.value ? ' is-selected' : ''),
      type: 'button',
      'aria-pressed': selectedValue === option.value ? 'true' : 'false',
      style: SCRN_STYLES.option,
      text: option.label
    });
    if (selectedValue === option.value) node.style.setProperty('border-color', 'var(--seal)'), node.style.setProperty('background', 'var(--seal-wash, rgba(158, 59, 46, 0.12))'), node.style.setProperty('color', 'var(--text-ink, #1d1a16)');
    node.addEventListener('click', () => {
      const siblings = group.querySelectorAll('.screening-option');
      for (let j = 0; j < siblings.length; j += 1) {
        siblings[j].classList.remove('is-selected');
        siblings[j].setAttribute('aria-pressed', 'false');
        siblings[j].style.setProperty('border-color', 'var(--line-ink, rgba(29, 26, 22, 0.14))');
        siblings[j].style.setProperty('background', 'var(--surface-paper-2, #efe8da)');
        siblings[j].style.setProperty('color', 'var(--text-ink, #1d1a16)');
      }
      node.classList.add('is-selected');
      node.setAttribute('aria-pressed', 'true');
      node.style.setProperty('border-color', 'var(--seal)');
      node.style.setProperty('background', 'var(--seal-wash, rgba(158, 59, 46, 0.12))');
      node.style.setProperty('color', 'var(--text-ink, #1d1a16)');
      onChoose(option.value);
    });
    group.appendChild(node);
  }
  return group;
}

function scrnBuildIntro(state, wrapper, render) {
  const body = el('div', { class: 'screening-screen screening-intro', style: SCRN_STYLES.body });
  body.appendChild(el('h3', { class: 'screening-lead', text: SCREENING_UI.introTitle, style: SCRN_STYLES.lead }));
  const lines = Array.isArray(SCREENING_UI.introLines) ? SCREENING_UI.introLines : [];
  for (let i = 0; i < lines.length; i += 1) {
    body.appendChild(el('p', { class: 'screening-line', text: lines[i], style: SCRN_STYLES.line }));
  }
  body.appendChild(el('p', { class: 'screening-hint', text: ASSESSMENT.instruction, style: SCRN_STYLES.hint }));
  const foot = el('div', { class: 'screening-foot', style: SCRN_STYLES.foot });
  const skipButton = button(SCREENING_UI.skip, { class: 'btn btn--text screening-skip' });
  skipButton.addEventListener('click', () => closeOverlay(wrapper));
  const startButton = button(SCREENING_UI.start, { class: 'btn btn--primary screening-start' });
  startButton.addEventListener('click', () => {
    if (!state.startedMs) {
      state.startedMs = Date.now();
      state.startedAt = new Date(state.startedMs).toISOString();
    }
    state.screen = 'q';
    state.qIndex = 0;
    render();
  });
  const group = el('div', { class: 'screening-foot-group', style: SCRN_STYLES.footGroup }, [skipButton, startButton]);
  foot.appendChild(group);
  body.appendChild(foot);
  return body;
}

function scrnBuildQuestion(state, wrapper, render) {
  const question = scrnQuestionAt(state.qIndex);
  const total = scrnTotalQuestions();
  const body = el('div', { class: 'screening-screen screening-question', style: SCRN_STYLES.body });
  body.appendChild(scrnProgress(state, question));
  const sectionLabel = question.def.fullName + (question.itemIndex === 0 ? ' · ' + question.def.instruction : '');
  body.appendChild(el('p', { class: 'screening-kicker', text: sectionLabel, style: SCRN_STYLES.kicker }));
  const promptId = 'screening-prompt';
  body.appendChild(el('h3', { id: promptId, class: 'screening-prompt', text: question.def.items[question.itemIndex], style: SCRN_STYLES.prompt }));
  const options = question.def.options;
  const chosen = scrnAnswerOf(state, question);
  const group = scrnOptionButtons(state, options, chosen, (value) => {
    scrnSetAnswer(state, question, value);
  });
  group.setAttribute('aria-labelledby', promptId);
  body.appendChild(group);
  const foot = el('div', { class: 'screening-foot', style: SCRN_STYLES.foot });
  const groupFoot = el('div', { class: 'screening-foot-group', style: SCRN_STYLES.footGroup });
  const backButton = button(SCREENING_UI.back, { class: 'btn btn--text screening-back' });
  backButton.addEventListener('click', () => {
    if (state.qIndex <= 0) {
      state.screen = 'intro';
    } else {
      state.qIndex -= 1;
    }
    render();
  });
  groupFoot.appendChild(backButton);
  const nextButton = button(SCREENING_UI.next, { class: 'btn btn--primary screening-next' });
  nextButton.addEventListener('click', () => {
    if (scrnAnswerOf(state, question) === null) {
      scrnNotify(state, SCREENING_UI.incomplete);
      return;
    }
    if (state.qIndex + 1 >= total) state.screen = 'sleep';
    else state.qIndex += 1;
    render();
  });
  groupFoot.appendChild(nextButton);
  foot.appendChild(groupFoot);
  body.appendChild(foot);
  return body;
}

function scrnBuildSleep(state, wrapper, render) {
  const body = el('div', { class: 'screening-screen screening-sleep', style: SCRN_STYLES.body });
  body.appendChild(el('p', { class: 'screening-kicker', text: REPORT.labels.sleep, style: SCRN_STYLES.kicker }));
  const promptId = 'screening-sleep-prompt';
  body.appendChild(el('h3', { id: promptId, class: 'screening-prompt', text: SLEEP_ITEM.question, style: SCRN_STYLES.prompt }));
  const group = scrnOptionButtons(state, SLEEP_ITEM.options, state.sleep, (value) => {
    state.sleep = value;
  });
  group.setAttribute('aria-labelledby', promptId);
  body.appendChild(group);
  const foot = el('div', { class: 'screening-foot', style: SCRN_STYLES.foot });
  const groupFoot = el('div', { class: 'screening-foot-group', style: SCRN_STYLES.footGroup });
  const backButton = button(SCREENING_UI.back, { class: 'btn btn--text screening-back' });
  backButton.addEventListener('click', () => {
    state.screen = 'q';
    state.qIndex = scrnTotalQuestions() - 1;
    render();
  });
  groupFoot.appendChild(backButton);
  const nextButton = button(SCREENING_UI.next, { class: 'btn btn--primary screening-next' });
  nextButton.addEventListener('click', () => {
    if (state.sleep === null) {
      scrnNotify(state, SCREENING_UI.incomplete);
      return;
    }
    state.screen = 'note';
    render();
  });
  groupFoot.appendChild(nextButton);
  foot.appendChild(groupFoot);
  body.appendChild(foot);
  return body;
}

function scrnBuildNote(state, wrapper, render) {
  const maxLength = ASSESSMENT.maxNoteLength || 80;
  const body = el('div', { class: 'screening-screen screening-note', style: SCRN_STYLES.body });
  body.appendChild(el('h3', { class: 'screening-lead', text: SCREENING_UI.noteTitle, style: SCRN_STYLES.lead }));
  body.appendChild(el('p', { class: 'screening-line', text: SCREENING_UI.noteHint, style: SCRN_STYLES.line }));
  const area = el('textarea', {
    class: 'screening-note-input',
    id: 'screening-note-input',
    rows: '3',
    maxlength: String(maxLength),
    'aria-label': ASSESSMENT.noteLabel || SCREENING_UI.noteTitle,
    placeholder: ASSESSMENT.noteLabel || '',
    style: SCRN_STYLES.note,
    text: state.note
  });
  area.value = state.note;
  const counter = el('span', { class: 'screening-note-count', text: String(state.note.length) + ' / ' + String(maxLength) });
  area.addEventListener('input', () => {
    state.note = area.value.slice(0, maxLength);
    counter.textContent = String(state.note.length) + ' / ' + String(maxLength);
  });
  body.appendChild(area);
  body.appendChild(el('div', { class: 'screening-note-foot', style: SCRN_STYLES.noteFoot }, [
    el('span', { text: ASSESSMENT.noteLabel || '', class: 'screening-note-label' }),
    counter
  ]));

  const mode = scrnMode(state);
  const canUpload = mode === 'server' && state.ctx && typeof state.ctx.saveReport === 'function';
  if (canUpload) {
    const consent = el('div', { class: 'screening-consent', style: SCRN_STYLES.consent });
    const uploadLabel = el('label', { class: 'screening-check', style: SCRN_STYLES.check });
    const uploadBox = el('input', { type: 'checkbox', class: 'screening-upload', name: 'screening-upload' });
    uploadBox.checked = state.upload === true;
    uploadBox.addEventListener('change', () => {
      state.upload = uploadBox.checked === true;
    });
    uploadLabel.appendChild(uploadBox);
    uploadLabel.appendChild(document.createTextNode(SCREENING_UI.uploadLabel));
    consent.appendChild(uploadLabel);
    const researchLabel = el('label', { class: 'screening-check', style: SCRN_STYLES.check });
    const researchBox = el('input', { type: 'checkbox', class: 'screening-research', name: 'screening-research' });
    researchBox.checked = state.research === true;
    researchBox.addEventListener('change', () => {
      state.research = researchBox.checked === true;
    });
    researchLabel.appendChild(researchBox);
    researchLabel.appendChild(document.createTextNode(SCREENING_UI.consentResearch));
    consent.appendChild(researchLabel);
    consent.appendChild(el('p', { class: 'screening-hint', text: SCREENING_UI.consentStoreHint, style: SCRN_STYLES.hint }));
    body.appendChild(consent);
  } else {
    body.appendChild(el('p', { class: 'screening-hint', text: mode === 'server' ? SCREENING_UI.serverNote : SCREENING_UI.offlineNote, style: SCRN_STYLES.hint }));
  }

  const foot = el('div', { class: 'screening-foot', style: SCRN_STYLES.foot });
  const groupFoot = el('div', { class: 'screening-foot-group', style: SCRN_STYLES.footGroup });
  const backButton = button(SCREENING_UI.back, { class: 'btn btn--text screening-back' });
  backButton.addEventListener('click', () => {
    state.screen = 'sleep';
    render();
  });
  groupFoot.appendChild(backButton);
  const submitButton = button(SCREENING_UI.submit, { class: 'btn btn--primary screening-submit' });
  submitButton.addEventListener('click', () => {
    if (state.finished) return;
    scrnSubmit(state, wrapper, render);
  });
  groupFoot.appendChild(submitButton);
  foot.appendChild(groupFoot);
  body.appendChild(foot);
  return body;
}

function scrnFirstMissing(state) {
  for (let i = 0; i < state.phq9.length; i += 1) {
    if (state.phq9[i] === null) return i;
  }
  for (let i = 0; i < state.gad7.length; i += 1) {
    if (state.gad7[i] === null) return PHQ9.items.length + i;
  }
  return -1;
}

function scrnHistoryRows(reports) {
  const rows = [];
  if (!Array.isArray(reports)) return rows;
  for (let i = 0; i < reports.length; i += 1) {
    const entry = reports[i];
    if (!entry || entry.kind !== 'screening' || !entry.scales || !entry.scales.phq9 || !entry.scales.gad7) continue;
    const phq9 = entry.scales.phq9.total;
    const gad7 = entry.scales.gad7.total;
    if (!Number.isFinite(phq9) || !Number.isFinite(gad7)) continue;
    rows.push({ generatedAt: entry.generatedAt || null, phq9: phq9, gad7: gad7 });
  }
  return rows;
}

function scrnSessionEmotion(ctx) {
  const session = ctx && ctx.session;
  if (!session || !session.emotionPre) return null;
  return { pre: session.emotionPre, post: session.emotionPost || session.emotionPre };
}

function scrnClientRef(ctx) {
  const session = ctx && ctx.session;
  if (!session || typeof session.clientId !== 'string') return null;
  return session.clientId;
}

function scrnSubmit(state, wrapper, render) {
  const missing = scrnFirstMissing(state);
  if (missing >= 0) {
    state.screen = 'q';
    state.qIndex = missing;
    render();
    scrnNotify(state, SCREENING_UI.incomplete);
    return;
  }
  if (state.sleep === null) {
    state.screen = 'sleep';
    render();
    scrnNotify(state, SCREENING_UI.incomplete);
    return;
  }
  state.finished = true;
  const ctx = state.ctx || {};
  const storage = scrnStorage(state);
  const finishedMs = Date.now();
  const finishedAt = new Date(finishedMs).toISOString();
  const startedAt = state.startedAt || finishedAt;
  const durationMs = Math.min(Math.max(0, finishedMs - (state.startedMs || finishedMs)), 2 * 60 * 60 * 1000 - 1000);
  let report = null;
  let assessment = null;
  try {
    assessment = evaluateAssessment({
      phq9: state.phq9.slice(),
      gad7: state.gad7.slice(),
      sleep: state.sleep,
      startedAt: startedAt,
      finishedAt: finishedAt,
      durationMs: durationMs,
      note: state.note
    });
    let history = [];
    try {
      history = scrnHistoryRows(loadReports(storage));
    } catch (err) {
      history = [];
    }
    report = buildScreeningReport({
      assessment: assessment,
      clientRef: scrnClientRef(ctx),
      generatedAt: finishedAt,
      reportId: makeReportId(),
      history: history,
      contentVersion: CONTENT.version,
      emotion: scrnSessionEmotion(ctx)
    });
    report.uploadPayload = {
      phq9: state.phq9.slice(),
      gad7: state.gad7.slice(),
      sleep: state.sleep,
      startedAt: startedAt,
      finishedAt: finishedAt,
      durationMs: durationMs,
      note: state.note
    };
    try {
      saveReport(storage, report);
    } catch (err) {
      /* 本机配额失败不阻塞报告 */
    }
  } catch (err) {
    state.finished = false;
    scrnNotify(state, SCREENING_UI.saveFailed);
    return;
  }
  const upload = state.upload === true && typeof ctx.saveReport === 'function';
  if (typeof ctx.openReport === 'function') {
    closeOverlay(wrapper);
    ctx.openReport(report, { source: 'screening' });
  } else {
    closeOverlay(wrapper);
    openReport(ctx, report, {});
  }
  if (upload && assessment) {
    try {
      const consent = { store: true, research: state.research === true };
      const payload = {
        phq9: state.phq9.slice(),
        gad7: state.gad7.slice(),
        sleep: state.sleep,
        startedAt: startedAt,
        finishedAt: finishedAt,
        durationMs: durationMs,
        note: state.note
      };
      const task = ctx.saveReport(report, payload, consent);
      if (task && typeof task.then === 'function') {
        task.then(
          (result) => {
            if (result && result.id) {
              report.cloudReportId = result.id;
              saveReport(storage, report);
            }
          },
          () => {}
        );
      }
    } catch (err) {
      /* 上传失败静默落本机 */
    }
  }
}

export function openScreening(ctx) {
  if (typeof document === 'undefined') return null;
  const state = scrnCreateState(ctx);
  const panel = el('div', { class: 'overlay-panel screening-panel', style: { background: 'var(--surface-paper, #f7f2e7)', color: 'var(--text-ink, #1d1a16)', 'box-shadow': '0 24px 70px -48px rgba(29, 26, 22, 0.45)' } });
  const head = el('header', { class: 'overlay-head screening-head' }, [
    el('div', { class: 'overlay-titles' }, [
      el('h2', { class: 'overlay-title', text: SCREENING_UI.title }),
      el('p', { class: 'overlay-sub', text: ASSESSMENT.subtitle })
    ])
  ]);
  const closeButton = button(CONTENT.ui.close, { class: 'overlay-close screening-close', ariaLabel: CONTENT.ui.close });
  head.appendChild(closeButton);
  panel.appendChild(head);
  const body = el('div', { class: 'overlay-body screening-body' });
  panel.appendChild(body);
  const wrapper = openOverlay(panel, { label: SCREENING_UI.title });
  if (!wrapper) return null;
  closeButton.addEventListener('click', () => closeOverlay(wrapper));

  const render = () => {
    clearNode(body);
    if (state.screen === 'intro') body.appendChild(scrnBuildIntro(state, wrapper, render));
    else if (state.screen === 'q') body.appendChild(scrnBuildQuestion(state, wrapper, render));
    else if (state.screen === 'sleep') body.appendChild(scrnBuildSleep(state, wrapper, render));
    else body.appendChild(scrnBuildNote(state, wrapper, render));
    scrnTheme(wrapper);
  };
  render();
  return wrapper;
}