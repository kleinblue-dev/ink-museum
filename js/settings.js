// js/settings.js — 设置：声音（ctx.audio）/ 重看教程（ctx.replayTutorial）/ 清除本机数据 /
// 云端数据（ctx.deleteServerData，server 模式才显示）/ 版本 / 隐私。
// 导出：openSettings(ctx) → 浮层元素。

import { CONTENT } from '../content/content.js';
import { AUDIO } from '../content/audio.js';
import { SCREENING_UI } from '../content/report.js';
import { listLocalScrolls } from './api.js';
import { openConfirmDialog } from './confirm.js';
import { copyText, diagnosticsText } from './diag.js';
import { dexCountsLine } from './data-export.js';
import { clearAll, loadReports, resolveStorage } from './state.js';
import { announce, button, clearNode, closeOverlay, el, openOverlay, toast } from './ui.js';

const SET_STYLES = {
  body: { display: 'flex', 'flex-direction': 'column', gap: '26px' },
  section: { display: 'flex', 'flex-direction': 'column', gap: '10px', 'padding-bottom': '20px', border: '0', 'border-bottom': '1px solid var(--line-ink, rgba(29, 26, 22, 0.14))' },
  title: { margin: '0', color: 'var(--text-ink-3, #6f6759)', 'font-size': '11px', 'letter-spacing': '0.34em', 'text-indent': '0.17em' },
  row: { display: 'flex', 'flex-wrap': 'wrap', 'align-items': 'center', gap: '10px 16px' },
  toggle: { 'min-height': '44px', 'min-width': '112px' },
  trackRow: { display: 'flex', 'flex-wrap': 'wrap', gap: '10px' },
  trackDesc: { color: 'var(--text-ink-3, #6f6759)', 'font-size': '10.5px', 'letter-spacing': '0.08em' },
  volumeRow: { display: 'flex', 'align-items': 'center', gap: '12px' },
  volumeLabel: { color: 'var(--text-ink-3, #6f6759)', 'font-size': '11px', 'letter-spacing': '0.18em', 'min-width': '54px' },
  value: { color: 'var(--text-ink-2, #5c5448)', 'font-size': '11.5px', 'min-width': '38px' },
  hint: { margin: '0', color: 'var(--text-ink-3, #6f6759)', 'font-size': '11.5px', 'line-height': '1.9' },
  text: { margin: '0', color: 'var(--text-ink-2, #5c5448)', 'font-size': '12.5px', 'line-height': '2' },
  actions: { display: 'flex', 'flex-wrap': 'wrap', gap: '10px 18px' },
  version: { margin: '0', color: 'var(--text-ink, #1d1a16)', 'font-size': '13px', 'letter-spacing': '0.16em' },
  customBlock: { display: 'flex', 'flex-direction': 'column', gap: '9px', margin: '8px 0 0', 'padding-top': '16px', border: '0', 'border-top': '1px solid var(--line-ink, rgba(29, 26, 22, 0.14))' },
  customTitle: { margin: '0', color: 'var(--text-ink-3, #6f6759)', 'font-size': '11px', 'font-weight': '400', 'letter-spacing': '0.3em', 'text-indent': '0.15em' },
  customRow: { display: 'flex', 'flex-wrap': 'wrap', 'align-items': 'center', gap: '8px 14px' },
  customName: { color: 'var(--text-ink, #1d1a16)', 'font-size': '12.5px', 'max-width': '260px', overflow: 'hidden', 'text-overflow': 'ellipsis', 'white-space': 'nowrap' },
  customPlaying: { display: 'inline-block', padding: '0 6px', color: 'var(--seal, #9e3b2e)', 'font-size': '10px', 'letter-spacing': '0.14em', border: '1px solid var(--seal-dim, rgba(158, 59, 46, 0.55))', 'border-radius': '1px' }
};


const SETG_THEME = {
  paper: 'var(--surface-paper, #f7f2e7)',
  paper2: 'var(--surface-paper-2, #efe8da)',
  ink: 'var(--text-ink, #1d1a16)',
  ink2: 'var(--text-ink-2, #5c5448)',
  ink3: 'var(--text-ink-3, #6f6759)',
  line: 'var(--line-ink, rgba(29, 26, 22, 0.14))',
  lineStrong: 'var(--line-ink-strong, rgba(29, 26, 22, 0.3))',
  seal: 'var(--seal, #9e3b2e)',
  sealDim: 'var(--seal-dim, rgba(158, 59, 46, 0.55))',
  sealWash: 'var(--seal-wash, rgba(158, 59, 46, 0.12))',
  scrim: 'var(--overlay-scrim-strong, rgba(247, 242, 231, 0.94))'
};

function setgTheme(wrapper) {
  if (!wrapper || !wrapper.style) return;
  wrapper.style.setProperty('background', SETG_THEME.scrim);
  const panels = wrapper.querySelectorAll('.overlay-panel');
  for (let i = 0; i < panels.length; i += 1) {
    panels[i].style.setProperty('background', SETG_THEME.paper);
    panels[i].style.setProperty('color', SETG_THEME.ink);
    panels[i].style.setProperty('box-shadow', '0 24px 70px -48px rgba(29, 26, 22, 0.45)');
  }
  const buttons = wrapper.querySelectorAll('.btn');
  for (let i = 0; i < buttons.length; i += 1) {
    const node = buttons[i];
    const primary = node.classList.contains('btn--primary');
    node.style.setProperty('color', primary ? SETG_THEME.seal : SETG_THEME.ink);
    node.style.setProperty('border-color', primary ? SETG_THEME.sealDim : SETG_THEME.lineStrong);
    node.style.setProperty('background', primary ? SETG_THEME.sealWash : 'transparent');
  }
  const tracks = wrapper.querySelectorAll('.settings-track');
  for (let i = 0; i < tracks.length; i += 1) {
    const node = tracks[i];
    const selected = node.classList.contains('is-selected');
    node.style.setProperty('border-color', selected ? SETG_THEME.seal : SETG_THEME.line);
    node.style.setProperty('background', selected ? SETG_THEME.sealWash : SETG_THEME.paper2);
    node.style.setProperty('color', selected ? SETG_THEME.seal : SETG_THEME.ink);
  }
  const closes = wrapper.querySelectorAll('.overlay-close');
  for (let i = 0; i < closes.length; i += 1) {
    closes[i].style.setProperty('color', SETG_THEME.ink2);
    closes[i].style.setProperty('border-bottom', '1px solid ' + SETG_THEME.lineStrong);
  }
}

function setgStorage(ctx) {
  if (ctx && ctx.storage) return ctx.storage;
  return resolveStorage();
}

function setgMode(ctx) {
  try {
    if (ctx && typeof ctx.mode === 'function') return ctx.mode();
  } catch (err) {
    /* ignore */
  }
  return 'local';
}

function setgNotify(ctx, text) {
  if (!text) return;
  if (ctx && typeof ctx.toast === 'function') ctx.toast(text);
  else toast(text);
  if (ctx && typeof ctx.announce === 'function') ctx.announce(text);
  else announce(text);
}

function setgAudioState(ctx) {
  const audio = ctx && ctx.audio;
  if (!audio || typeof audio.getState !== 'function') return null;
  try {
    const raw = audio.getState();
    if (!raw || typeof raw !== 'object') return null;
    const volume = Number(raw.volume);
    return {
      enabled: raw.enabled === true,
      trackId: typeof raw.trackId === 'string' ? raw.trackId : null,
      volume: Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 0.42,
      available: raw.available !== false
    };
  } catch (err) {
    return null;
  }
}

function setgSection(title, children) {
  const section = el('section', { class: 'settings-section', style: SET_STYLES.section });
  if (title) section.appendChild(el('h3', { class: 'settings-section-title', text: title, style: SET_STYLES.title }));
  const list = Array.isArray(children) ? children : [children];
  for (let i = 0; i < list.length; i += 1) {
    if (list[i]) section.appendChild(list[i]);
  }
  return section;
}

function setgBuildSound(ctx, render) {
  const state = setgAudioState(ctx);
  if (!state || !state.available) {
    return setgSection(AUDIO.labels.title, [el('p', { class: 'settings-hint', text: AUDIO.labels.unsupported, style: SET_STYLES.hint })]);
  }
  const nodes = [];
  const toggleLabel = state.enabled ? AUDIO.labels.on : AUDIO.labels.off;
  const toggle = button(toggleLabel, { class: 'btn settings-audio-toggle', ariaLabel: AUDIO.labels.title, pressed: state.enabled });
  toggle.addEventListener('click', () => {
    const audio = ctx.audio;
    try {
      if (typeof audio.setEnabled === 'function') audio.setEnabled(!state.enabled);
      else if (typeof audio.toggle === 'function') audio.toggle();
    } catch (err) {
      /* ignore */
    }
    render();
  });
  nodes.push(el('div', { class: 'settings-row', style: SET_STYLES.row }, [toggle, el('p', { class: 'settings-hint', text: AUDIO.labels.hint, style: SET_STYLES.hint })]));

  const tracks = Array.isArray(AUDIO.tracks) ? AUDIO.tracks : [];
  if (tracks.length) {
    const trackRow = el('div', { class: 'settings-track-row', style: SET_STYLES.trackRow });
    for (let i = 0; i < tracks.length; i += 1) {
      const track = tracks[i];
      const selected = state.trackId ? state.trackId === track.id : track.id === AUDIO.defaultTrack;
      const trackButton = el('button', {
        class: 'settings-track' + (selected ? ' is-selected' : ''),
        type: 'button',
        'aria-pressed': selected ? 'true' : 'false'
      }, [
        el('span', { class: 'settings-track-name', text: track.name || '' }),
        el('span', { class: 'settings-track-desc', text: track.desc || '', style: SET_STYLES.trackDesc })
      ]);
      trackButton.style.setProperty('display', 'flex');
      trackButton.style.setProperty('flex-direction', 'column');
      trackButton.style.setProperty('gap', '2px');
      trackButton.style.setProperty('padding', '10px 16px');
      trackButton.style.setProperty('font-family', 'var(--serif)');
      trackButton.style.setProperty('font-size', '13px');
      trackButton.style.setProperty('text-align', 'left');
      trackButton.style.setProperty('border', '1px solid ' + (selected ? 'var(--seal)' : 'var(--line-ink, rgba(29, 26, 22, 0.14))'));
      trackButton.style.setProperty('border-radius', '2px');
      trackButton.style.setProperty('background', selected ? 'var(--seal-wash, rgba(158, 59, 46, 0.12))' : 'var(--surface-paper-2, #efe8da)');
      trackButton.style.setProperty('color', selected ? 'var(--text-ink, #1d1a16)' : 'var(--text-ink-2, #5c5448)');
      trackButton.addEventListener('click', () => {
        const audio = ctx.audio;
        try {
          if (!state.enabled && typeof audio.setEnabled === 'function') audio.setEnabled(true);
          if (typeof audio.setTrack === 'function') audio.setTrack(track.id);
        } catch (err) {
          /* ignore */
        }
        render();
      });
      trackRow.appendChild(trackButton);
    }
    nodes.push(el('p', { class: 'settings-hint', text: AUDIO.labels.track, style: SET_STYLES.hint }));
    nodes.push(trackRow);
  }

  const volumeRow = el('div', { class: 'settings-volume-row', style: SET_STYLES.volumeRow });
  volumeRow.appendChild(el('span', { class: 'settings-volume-label', text: AUDIO.labels.volume, style: SET_STYLES.volumeLabel }));
  const range = el('input', { type: 'range', min: '0', max: '100', step: '1', class: 'settings-volume', 'aria-label': AUDIO.labels.volume });
  range.value = String(Math.round(state.volume * 100));
  range.style.setProperty('width', '100%');
  range.style.setProperty('max-width', '260px');
  range.style.setProperty('accent-color', 'var(--seal)');
  const value = el('span', { class: 'settings-volume-value', text: range.value + '%', style: SET_STYLES.value });
  range.addEventListener('input', () => {
    const next = Math.min(100, Math.max(0, Number(range.value) || 0));
    value.textContent = next + '%';
    try {
      if (ctx.audio && typeof ctx.audio.setVolume === 'function') ctx.audio.setVolume(next / 100);
    } catch (err) {
      /* ignore */
    }
  });
  volumeRow.appendChild(range);
  volumeRow.appendChild(value);
  nodes.push(volumeRow);
  const customBlock = setgBuildCustom(ctx, render);
  if (customBlock) nodes.push(customBlock);
  return setgSection(AUDIO.labels.title, nodes);
}

const SETG_CUSTOM_MAX_BYTES = 12 * 1024 * 1024;

function setgCustomState(ctx) {
  const audio = ctx && ctx.audio;
  if (!audio || typeof audio.setCustomFile !== 'function') return null;
  let custom = null;
  try {
    if (typeof audio.getCustom === 'function') custom = audio.getCustom();
    else {
      const raw = typeof audio.getState === 'function' ? audio.getState() : null;
      if (raw && typeof raw.customName === 'string' && raw.customName) custom = { name: raw.customName };
    }
  } catch (err) {
    custom = null;
  }
  const name = custom && typeof custom.name === 'string' && custom.name ? custom.name : '';
  return { name: name, raw: custom };
}

function setgBuildCustom(ctx, render) {
  const customState = setgCustomState(ctx);
  if (!customState) return null;
  const audio = ctx.audio;
  const hasCustom = Boolean(customState.name);
  const block = el('div', { class: 'settings-custom', style: SET_STYLES.customBlock });
  block.appendChild(el('h4', { class: 'settings-custom-title', text: AUDIO.labels.custom, style: SET_STYLES.customTitle }));
  block.appendChild(el('p', { class: 'settings-hint settings-custom-hint', text: AUDIO.labels.customHint, style: SET_STYLES.hint }));

  const input = el('input', { type: 'file', accept: 'audio/*', class: 'settings-custom-file', 'aria-hidden': 'true', tabindex: '-1' });
  input.style.setProperty('display', 'none');
  block.appendChild(input);

  const row = el('div', { class: 'settings-custom-row', style: SET_STYLES.customRow });
  const nameNode = el('span', {
    class: 'settings-custom-name',
    text: hasCustom ? customState.name : '',
    style: SET_STYLES.customName,
    title: hasCustom ? customState.name : null
  });
  if (hasCustom) row.appendChild(nameNode);

  let audioState = null;
  try {
    audioState = typeof audio.getState === 'function' ? audio.getState() : null;
  } catch (err) {
    audioState = null;
  }
  if (hasCustom && audioState && audioState.enabled === true) {
    row.appendChild(el('span', { class: 'settings-custom-playing', text: AUDIO.labels.customPlaying, style: SET_STYLES.customPlaying }));
  }

  let pending = false;
  const chooseLabel = hasCustom ? AUDIO.labels.changeFile : AUDIO.labels.chooseFile;
  const chooseButton = button(chooseLabel, { class: 'btn btn--text settings-custom-choose', ariaLabel: chooseLabel });
  chooseButton.setAttribute('aria-controls', 'settings-custom-input');
  input.setAttribute('id', 'settings-custom-input');
  const setPending = (value) => {
    pending = value;
    chooseButton.disabled = value;
    chooseButton.setAttribute('aria-busy', value ? 'true' : 'false');
  };
  chooseButton.addEventListener('click', () => {
    if (pending) return;
    try {
      input.click();
    } catch (err) {
      setgNotify(ctx, AUDIO.labels.customUnsupported);
    }
  });
  row.appendChild(chooseButton);

  const removeButton = hasCustom ? button(AUDIO.labels.removeCustom, { class: 'btn btn--text settings-custom-remove', ariaLabel: AUDIO.labels.removeCustom }) : null;
  if (removeButton) {
    removeButton.addEventListener('click', () => {
      if (pending) return;
      if (typeof ctx.audio.removeCustom !== 'function') {
        setgNotify(ctx, AUDIO.labels.customFailed);
        return;
      }
      setPending(true);
      if (removeButton) removeButton.disabled = true;
      let task = null;
      try {
        task = ctx.audio.removeCustom();
      } catch (err) {
        task = null;
      }
      const done = () => {
        setPending(false);
        setgNotify(ctx, AUDIO.labels.customRemoved);
        render();
      };
      const fail = () => {
        setPending(false);
        if (removeButton) removeButton.disabled = false;
        setgNotify(ctx, AUDIO.labels.customFailed);
      };
      if (task && typeof task.then === 'function') task.then(done, fail);
      else done();
    });
    row.appendChild(removeButton);
  }
  block.appendChild(row);

  input.addEventListener('change', () => {
    const file = input.files && input.files[0] ? input.files[0] : null;
    if (!file) return;
    if (Number(file.size) > SETG_CUSTOM_MAX_BYTES) {
      input.value = '';
      setgNotify(ctx, AUDIO.labels.customLimit);
      return;
    }
    setPending(true);
    let task = null;
    try {
      task = audio.setCustomFile(file);
    } catch (err) {
      task = null;
    }
    const fail = (code) => {
      input.value = '';
      setPending(false);
      if (code === 'limit') setgNotify(ctx, AUDIO.labels.customLimit);
      else if (code === 'unsupported') setgNotify(ctx, AUDIO.labels.customUnsupported);
      else setgNotify(ctx, AUDIO.labels.customFailed);
    };
    const done = (result) => {
      input.value = '';
      if (result && result.ok === false) {
        fail(result.error);
        return;
      }
      setPending(false);
      setgNotify(ctx, result && result.persisted === false ? AUDIO.labels.customUnsupported : AUDIO.labels.customSaved);
      render();
    };
    if (task && typeof task.then === 'function') {
      task.then(done, (err) => fail((err && err.code) || 'failed'));
    } else {
      done(task);
    }
  });
  return block;
}

function setgBuildTutorial(ctx, wrapper) {
  const replayButton = button(CONTENT.about.tutorialReplay, { class: 'btn settings-tutorial' });
  replayButton.addEventListener('click', () => {
    closeOverlay(wrapper);
    if (ctx && typeof ctx.replayTutorial === 'function') {
      ctx.replayTutorial();
    }
  });
  return setgSection(CONTENT.settings.tutorialTitle, [
    el('p', { class: 'settings-hint', text: CONTENT.settings.tutorialHint, style: SET_STYLES.hint }),
    el('div', { class: 'settings-actions', style: SET_STYLES.actions }, [replayButton])
  ]);
}

function setgBuildData(ctx, wrapper, render) {
  const storage = setgStorage(ctx);
  const settings = CONTENT.settings || {};
  const nodes = [
    el('p', { class: 'settings-hint', text: settings.dataHint, style: SET_STYLES.hint })
  ];

  const reports = loadReports(storage).length;
  const scrolls = listLocalScrolls(storage).length;
  nodes.push(el('p', {
    class: 'settings-data-local',
    text: (settings.localCountsLine || '本机：报告 {reports} 份 · 画卷 {scrolls} 幅')
      .replace('{reports}', String(reports))
      .replace('{scrolls}', String(scrolls)),
    style: SET_STYLES.text
  }));

  const actions = el('div', { class: 'settings-actions', style: SET_STYLES.actions });
  const exportButton = button(settings.exportLocal || '', { class: 'btn settings-export-local' });
  exportButton.addEventListener('click', async () => {
    if (!ctx || typeof ctx.exportLocalData !== 'function') return;
    const result = await ctx.exportLocalData();
    if (result && result.ok) setgNotify(ctx, settings.localExported);
  });
  actions.appendChild(exportButton);

  const clearButton = button(CONTENT.about.clearLabel, { class: 'btn settings-clear' });
  let armed = false;
  let timer = 0;
  clearButton.addEventListener('click', () => {
    if (!armed) {
      armed = true;
      clearButton.textContent = SCREENING_UI.confirmDelete;
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        armed = false;
        clearButton.textContent = CONTENT.about.clearLabel;
      }, 3200);
      return;
    }
    clearTimeout(timer);
    armed = false;
    clearButton.textContent = CONTENT.about.clearLabel;
    clearAll(storage);
    setgNotify(ctx, CONTENT.about.cleared);
    render();
  });
  actions.appendChild(clearButton);
  nodes.push(actions);

  if (setgMode(ctx) !== 'server' || !ctx || typeof ctx.deleteServerData !== 'function') {
    return setgSection(settings.dataTitle, nodes);
  }

  // server 模式：云端块三态。异步只更新文本节点，不整页 render()（避免打断声音区操作）。
  const cloud = el('div', { class: 'settings-cloud' });
  const cloudTitle = el('p', { class: 'settings-cloud-title', text: (settings.cloudTitle || '云端（{state}）').replace('{state}', ''), style: SET_STYLES.title });
  const cloudCounts = el('p', { class: 'settings-cloud-counts', text: '', style: SET_STYLES.text });
  const cloudHint = el('p', { class: 'settings-cloud-hint', text: settings.cloudHint || '', style: SET_STYLES.hint });
  const cloudActions = el('div', { class: 'settings-actions', style: SET_STYLES.actions });
  const retryButton = button(settings.cloudRetry || '', { class: 'btn btn--text settings-cloud-retry' });
  retryButton.hidden = true;
  const exportJson = button((settings.exportRemote || '导出云端数据') + ' · JSON', { class: 'btn settings-cloud-export' });
  const exportCsv = button((settings.exportRemote || '导出云端数据') + ' · CSV', { class: 'btn settings-cloud-export' });
  exportJson.addEventListener('click', async () => {
    if (!ctx || typeof ctx.exportRemoteData !== 'function') return;
    const result = await ctx.exportRemoteData('json');
    setgNotify(ctx, result && result.ok ? settings.cloudExported : mappingError(result && result.error));
  });
  exportCsv.addEventListener('click', async () => {
    if (!ctx || typeof ctx.exportRemoteData !== 'function') return;
    const result = await ctx.exportRemoteData('csv');
    setgNotify(ctx, result && result.ok ? settings.cloudExported : mappingError(result && result.error));
  });
  const deleteCloud = button(settings.cloudDelete || '', { class: 'btn btn--text settings-cloud-clear' });
  let latestCounts = null;
  deleteCloud.addEventListener('click', () => {
    openConfirmDialog({
      title: settings.confirmCloudTitle,
      lead: settings.confirmCloudLead,
      counts: latestCounts,
      body: settings.confirmCloudBody,
      confirmLabel: settings.confirmDelete,
      failedTemplate: settings.cloudDeleteFailed,
      theme: setgTheme,
      onConfirm: () => ctx.deleteServerData(),
      onDone: () => {
        setgNotify(ctx, settings.cloudDeleted);
        latestCounts = { reports: 0, scrolls: 0, safetyEvents: 0 };
        cloudCounts.textContent = dexCountsLine(latestCounts);
        render();
      }
    });
  });
  cloudActions.appendChild(exportJson);
  cloudActions.appendChild(exportCsv);
  cloudActions.appendChild(deleteCloud);
  cloudActions.appendChild(retryButton);
  cloud.appendChild(cloudTitle);
  cloud.appendChild(cloudCounts);
  cloud.appendChild(cloudHint);
  cloud.appendChild(cloudActions);
  nodes.push(cloud);

  function setState(state, counts) {
    cloudTitle.textContent = (settings.cloudTitle || '云端（{state}）').replace('{state}', state);
    if (counts) {
      latestCounts = counts;
      cloudCounts.textContent = dexCountsLine(counts);
    } else {
      cloudCounts.textContent = '';
    }
  }

  function load() {
    retryButton.hidden = true;
    setState((settings.cloudStates || {}).unreachable || '', null);
    const task = typeof ctx.getRemoteSummary === 'function' ? ctx.getRemoteSummary() : null;
    if (!task || typeof task.then !== 'function') {
      setState((settings.cloudStates || {}).unreachable || '', null);
      retryButton.hidden = false;
      return;
    }
    task.then(
      (summary) => {
        if (!summary) {
          setState((settings.cloudStates || {}).unreachable || '', null);
          retryButton.hidden = false;
          return;
        }
        setState((settings.cloudStates || {}).connected || '', summary);
      },
      () => {
        setState((settings.cloudStates || {}).unreachable || '', null);
        retryButton.hidden = false;
      }
    );
  }
  retryButton.addEventListener('click', load);
  // 先显示占位，异步结果只改文本节点
  setState((settings.cloudStates || {}).unreachable || '', null);
  load();
  return setgSection(settings.dataTitle, nodes);
}

function mappingError(error) {
  const settings = CONTENT.settings || {};
  const rid = error && error.rid ? error.rid : '';
  if (error && error.status === 429) return (CONTENT.errors.rateLimited || '').replace('{sec}', String(error.retryAfterSec || '几'));
  if (error && error.status >= 500) return (CONTENT.errors.server || '').replace('{rid}', rid);
  return settings.cloudDeleteFailed || settings.cloudUnreachable || '';
}

function setgBuildAbout(ctx) {
  const settings = CONTENT.settings || {};
  const version = CONTENT.about.version || ('v' + CONTENT.version);
  const ethics = CONTENT.ethics || {};
  const about = CONTENT.about || {};
  const actions = el('div', { class: 'settings-actions', style: SET_STYLES.actions });
  const diagButton = button(settings.diagCopy || '', { class: 'btn settings-diag-copy' });
  diagButton.addEventListener('click', async () => {
    const ok = await copyText(diagnosticsText(setgStorage(ctx), { version }));
    if (ok) setgNotify(ctx, settings.diagCopied);
  });
  actions.appendChild(diagButton);
  const contactButton = button(settings.contactRow || '', { class: 'btn settings-contact' });
  contactButton.addEventListener('click', () => {
    if (ctx && typeof ctx.openAbout === 'function') ctx.openAbout();
  });
  actions.appendChild(contactButton);
  return setgSection(settings.versionTitle, [
    el('p', { class: 'settings-version', text: version, style: SET_STYLES.version }),
    el('p', { class: 'settings-hint', text: CONTENT.museum.subtitle, style: SET_STYLES.hint }),
    el('p', { class: 'settings-title-2', text: settings.privacyTitle, style: SET_STYLES.title }),
    el('p', { class: 'settings-text', text: about.privacy || ethics.privacy || '', style: SET_STYLES.text }),
    actions
  ]);
}

export function openSettings(ctx) {
  if (typeof document === 'undefined') return null;
  const panel = el('div', { class: 'overlay-panel settings-panel', style: { background: 'var(--surface-paper, #f7f2e7)', color: 'var(--text-ink, #1d1a16)', 'box-shadow': '0 24px 70px -48px rgba(29, 26, 22, 0.45)' } });
  const head = el('header', { class: 'overlay-head settings-head' }, [
    el('div', { class: 'overlay-titles' }, [
      el('h2', { class: 'overlay-title', text: CONTENT.settings.title }),
      el('p', { class: 'overlay-sub', text: CONTENT.museum.subtitle })
    ])
  ]);
  const closeButton = button(CONTENT.ui.close, { class: 'overlay-close settings-close', ariaLabel: CONTENT.ui.close });
  head.appendChild(closeButton);
  panel.appendChild(head);
  const body = el('div', { class: 'overlay-body settings-body' });
  panel.appendChild(body);
  const wrapper = openOverlay(panel, { label: CONTENT.settings.title });
  if (!wrapper) return null;
  closeButton.addEventListener('click', () => closeOverlay(wrapper));

  const render = () => {
    clearNode(body);
    body.style.setProperty('display', 'flex');
    body.style.setProperty('flex-direction', 'column');
    body.style.setProperty('gap', '26px');
    body.appendChild(setgBuildSound(ctx, render));
    body.appendChild(setgBuildTutorial(ctx, wrapper));
    body.appendChild(setgBuildData(ctx, wrapper, render));
    body.appendChild(setgBuildAbout(ctx));
    setgTheme(wrapper);
  };
  render();
  return wrapper;
}
