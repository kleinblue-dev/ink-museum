// main.js — v2 启动：读 content → 探测 api.mode → 恢复 session（v1→v2 迁移）→ 渲染当前 step；
// 全局角标（馆藏 / 关于 / 声）、墨侍浮动入口、新手教程、首页次入口（心迹 / 记录）、
// hash 路由（#screening #report/<id> #history #settings #agent #gallery #about #tutorial）、
// ?fresh=1 重开、?tutorial=1 强制教程、刷新恢复提示。
// 子模块（frontend-report / agent）一律静态 import（打包器禁止动态 import）。

import { CONTENT } from '../content/content.js';
import { AGENT } from '../content/agent.js';
import { EMOTIONS } from '../content/emotions.js';
import { REPORT, SCREENING_UI } from '../content/report.js';
import { currentApiMode, deleteRemoteData, ensureApiMode, exportRemoteData, getRemoteSummary, getReportRemote, listLocalScrolls, listReportsRemote, saveReportRemote, setClientId } from './api.js';
import { copyText, diagnosticsText, installDiagnostics } from './diag.js';
import { buildLocalExportBundle, downloadJson, exportFilename } from './data-export.js';
import { openAgent } from './agent-ui.js';
import { createAudioPlayer } from './audio.js';
import { openGallery } from './gallery.js';
import { openHistory } from './history.js';
import { createJourney } from './journey.js';
import { openTutorial, shouldOpenTutorial } from './onboarding.js';
import { openReport } from './report-ui.js';
import { openScreening } from './screening.js';
import { openSettings } from './settings.js';
import { createBackdrop } from './scenes.js';
import { SCHEMA_VERSION, clearAll, clearSession, findReport, loadRawSession, loadReports, markTutorialDone, migrateSession, resolveStorage, saveReport, saveSession } from './state.js';
import { announce, button, closeTopOverlay, el, hasOverlay, openOverlay, parseRoute, qs, toast } from './ui.js';

const storage = resolveStorage();
const pageParams = new URLSearchParams(window.location.search);

// content 已补字段（Lead 2026-12-01）：ui.settings / SCREENING_UI.reportMissing；这里只留极短兜底防旧 content。
const SETTINGS_LABEL = (CONTENT.ui && CONTENT.ui.settings) || '设置';
const REPORT_MISSING_TEXT = SCREENING_UI.reportMissing || '这份报告不在这台设备上。';

const migrateEnv = {
  sceneIds: (CONTENT.scenes || []).map((scene) => scene.id),
  moodKeys: ((CONTENT.post && CONTENT.post.moods) || []).map((mood) => mood.key),
  answerKeys: ((CONTENT.line && CONTENT.line.replies) || []).map((reply) => reply.key),
  emotionIds: EMOTIONS.map((emotion) => emotion.id)
};

// ?fresh=1：只清会话，重开一程；保留本机馆藏与报告。
if (pageParams.get('fresh') === '1') {
  clearSession(storage);
  pageParams.delete('fresh');
  const search = pageParams.toString();
  try {
    window.history.replaceState(
      null,
      '',
      window.location.pathname + (search ? '?' + search : '') + (window.location.hash || '')
    );
  } catch (err) {
    /* ignore */
  }
}

const rawSession = loadRawSession(storage);
const restored = migrateSession(rawSession, migrateEnv);
const session = restored.session;
setClientId(session.clientId);
if (restored.note === 'reset' && rawSession) clearSession(storage);

// 静态 title/meta 已写死中文；运行时再与 content 对齐。
document.title = [CONTENT.museum.title, CONTENT.museum.subtitle]
  .filter((part) => part && part.length)
  .join(' · ');
const descriptionMeta = qs('meta[name="description"]');
if (descriptionMeta) {
  const description = [CONTENT.museum.subtitle, CONTENT.ethics.short]
    .filter((part) => part && part.length)
    .join(' ');
  if (description) descriptionMeta.setAttribute('content', description);
}

const backdrop = createBackdrop(qs('#backdrop'));

// ---------- 声音（默认关；点开才播；文件缺失静默隐藏） ----------

const audio = createAudioPlayer({
  storage,
  onStateChange(state) {
    syncSoundButton(state);
  }
});

// 本机自定义音乐（task-20）：异步恢复 IndexedDB 里的曲目；按既有偏好不自动播放。
if (audio && typeof audio.restoreCustom === 'function') {
  audio.restoreCustom().catch(() => {});
}

let soundButton = null;

function syncSoundButton(state) {
  if (!soundButton) return;
  const current = state || audio.getState();
  soundButton.textContent = current.enabled ? (CONTENT.museum.soundOn || '') : (CONTENT.museum.soundOff || '');
  soundButton.setAttribute('aria-pressed', current.enabled ? 'true' : 'false');
  soundButton.dataset.state = current.enabled ? (current.playing ? 'playing' : 'paused') : 'off';
  soundButton.hidden = current.available === false;
}

// ---------- 旅程 ----------

const journey = createJourney({
  stage: qs('#stage'),
  backdrop,
  storage,
  session,
  onChange(next) {
    saveSession(storage, next);
  },
  onOpenReport(report, opts) {
    ctx.openReport(report, opts);
  },
  onOpenScreening() {
    goRoute('screening');
  },
  onOpenHistory() {
    goRoute('history');
  },
  onReplayTutorial() {
    openTutorialView(true);
  }
});

// ---------- 路由与浮层 ----------

function clearHashIf(name) {
  const current = (window.location.hash || '').replace('#', '');
  if (current === name || current.indexOf(name + '/') === 0) {
    try {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    } catch (err) {
      /* ignore */
    }
  }
}

function goRoute(name) {
  if (!name) return;
  const target = '#' + name;
  if (window.location.hash === target) {
    runRoute(parseRoute(target));
    return;
  }
  window.location.hash = target;
}

function openGalleryView() {
  openGallery(storage, {
    onClose() {
      clearHashIf('gallery');
    }
  });
}

function openScreeningView() {
  openScreening(ctx);
}

function openHistoryView() {
  openHistory(ctx);
}

function openSettingsView() {
  openSettings(ctx);
}

function openAgentView() {
  openAgent({
    mode: () => currentApiMode(),
    storage,
    session: journey.getSession(),
    getAgentContext: () => buildAgentContext()
  });
}

async function openReportRoute(id) {
  const local = findReport(storage, id);
  if (local) {
    ctx.openReport(local, {
      storage,
      mode: currentApiMode(),
      history: loadReports(storage)
    });
    return;
  }
  // 深链兜底：云端报告回源（getReportRemote 内部会 await ensureApiMode，
  // local 模式/无 API 时自然返回 null；不要在路由早期用 currentApiMode() 判断，
  // 那会在 health 探测完成前误判成 local —— 实测过这个竞态）。
  const remote = await getReportRemote(id);
  if (remote) {
    saveReport(storage, remote);
    ctx.openReport(remote, {
      storage,
      mode: currentApiMode(),
      history: loadReports(storage)
    });
    return;
  }
  toast(REPORT_MISSING_TEXT);
  clearHashIf('report');
}

function openTutorialView() {
  openTutorial({
    storage,
    audio,
    onComplete(info) {
      markTutorialDone(storage, info.version || SCHEMA_VERSION);
      const current = journey.getSession();
      current.tutorialVersion = info.version || SCHEMA_VERSION;
      saveSession(storage, current);
      clearHashIf('tutorial');
      if (journey.getStep() === 'enter') journey.refresh();
    }
  });
}

const ROUTES = {
  gallery: openGalleryView,
  about: openAboutView,
  screening: openScreeningView,
  history: openHistoryView,
  settings: openSettingsView,
  agent: openAgentView,
  tutorial: openTutorialView,
  report: null
};

function runRoute(route) {
  if (!route || !route.name) {
    if (hasOverlay()) closeTopOverlay();
    return;
  }
  const open = () => {
    if (route.name === 'report') {
      openReportRoute(route.id);
      return;
    }
    const opener = ROUTES[route.name];
    if (typeof opener === 'function') opener();
  };
  if (hasOverlay()) {
    closeTopOverlay();
    window.setTimeout(open, 480);
    return;
  }
  open();
}

// ---------- ctx（SPEC §12：给 report / agent 子模块的只读上下文） ----------

function journeyPayload() {
  const current = journey.getSession();
  return {
    sceneId: current.sceneId,
    pre: current.pre,
    post: current.post,
    emotionPre: current.emotionPre,
    emotionPost: current.emotionPost,
    valence: current.valence,
    sleep: current.sleep,
    ink: current.ink,
    lineAnswer: current.line ? current.line.answer : null,
    mood: current.post ? current.post.mood : null
  };
}

function emotionIdOrNull(id) {
  if (typeof id !== 'string' || !id) return null;
  for (let i = 0; i < EMOTIONS.length; i += 1) {
    if (EMOTIONS[i].id === id) return id;
  }
  return null;
}

function buildAgentContext() {
  const current = journey.getSession();
  return {
    step: journey.getStep(),
    emotion: current.emotionPre,
    reportId: current.reportId
  };
}

const ctx = {
  storage,
  mode() {
    return currentApiMode();
  },
  content: CONTENT,
  closeOverlay() {
    closeTopOverlay();
  },
  toast,
  announce,
  openReport(report, opts) {
    return openReport(ctx, report, Object.assign({ storage, mode: currentApiMode(), history: loadReports(storage) }, opts || {}));
  },
  openAgent() {
    openAgentView();
  },
  openScreening() {
    openScreeningView();
  },
  startJourney() {
    const current = journey.getSession();
    if (current.step === 'reveal') journey.resetAllState();
    else journey.refresh();
  },
  replayTutorial() {
    openTutorialView(true);
  },
  audio,
  get session() {
    return journey.getSession();
  },
  async saveReport(report, payload, consent) {
    if (currentApiMode() !== 'server' || !report) return null;
    const kind = report.kind === 'screening' ? 'screening' : 'journey';
    const body = payload || (kind === 'journey' ? journeyPayload() : null);
    if (!body) return null;
    const options = consent && typeof consent === 'object' ? consent : {};
    // screening 报告可带 emotion（后端可选；值必须是六状态 id）
    if (kind === 'screening' && body && !body.emotion) {
      const current = journey.getSession();
      const pre = emotionIdOrNull(current.emotionPre);
      const post = emotionIdOrNull(current.emotionPost) || pre;
      if (pre) body.emotion = { pre, post };
    }
    const result = await saveReportRemote({
      kind,
      payload: body,
      consent: { store: options.store !== false, research: Boolean(options.research) },
      generatedAt: report.generatedAt
    });
    if (result && result.ok === false && result.error) return { ok: false, error: result.error };
    if (result && result.report) saveReport(storage, result.report);
    return result ? { ok: true, id: result.id || null, stored: result.stored !== false } : null;
  },
  saveReportRemote(input) {
    return saveReportRemote(input);
  },
  listServerReports(limit) {
    return listReportsRemote(limit);
  },
  getServerReport(id) {
    return getReportRemote(id);
  },
  getRemoteSummary() {
    return getRemoteSummary();
  },
  exportRemoteData(format) {
    return exportRemoteData(format);
  },
  async exportLocalData() {
    const bundle = buildLocalExportBundle({
      reports: loadReports(storage),
      scrolls: listLocalScrolls(storage),
      now: Date.now(),
      appVersion: (CONTENT.about && CONTENT.about.version) || '',
      contentVersion: CONTENT.version
    });
    downloadJson(bundle, exportFilename('ink-museum-my-data'));
    return { ok: true, filename: exportFilename('ink-museum-my-data') };
  },
  deleteServerData() {
    return deleteRemoteData();
  },
  openAbout() {
    if (hasOverlay()) closeTopOverlay();
    window.setTimeout(() => goRoute('about'), 480);
  },
  currentStep() {
    return journey.getStep();
  },
  copyDiagnostics() {
    return copyText(diagnosticsText(storage, { version: (CONTENT.about && CONTENT.about.version) || '' }));
  }
};

// ---------- 角标导航 ----------

const chromeNav = qs('#chrome-nav');
if (chromeNav) {
  const galleryButton = button(CONTENT.museum.museumLabel || '', { class: 'corner-btn' });
  galleryButton.addEventListener('click', () => goRoute('gallery'));
  const aboutButton = button(CONTENT.museum.aboutLabel || '', { class: 'corner-btn' });
  aboutButton.addEventListener('click', () => goRoute('about'));
  soundButton = button(CONTENT.museum.soundOff || '', { class: 'corner-btn corner-btn--sound' });
  soundButton.setAttribute('aria-pressed', 'false');
  soundButton.setAttribute('aria-label', CONTENT.ui && CONTENT.ui.audio ? CONTENT.ui.audio : '');
  soundButton.addEventListener('click', () => {
    audio.toggle();
  });
  chromeNav.appendChild(galleryButton);
  chromeNav.appendChild(aboutButton);
  chromeNav.appendChild(soundButton);
  syncSoundButton();
}

// 墨侍浮动入口（首页与各步都在；落墨页隐藏，避免挡画布）
const agentFab = button(AGENT.name || '墨侍', { class: 'agent-fab', ariaLabel: AGENT.name || '墨侍' });
agentFab.addEventListener('click', () => goRoute('agent'));
document.body.appendChild(agentFab);

// ---------- 关于 ----------

function addAboutSection(parent, title, text) {
  if (!text) return;
  const section = el('div', { class: 'about-section' });
  if (title) section.appendChild(el('h3', { class: 'about-section-title', text: title }));
  section.appendChild(el('p', { class: 'about-text', text }));
  parent.appendChild(section);
}

/** 关于页「联系与反馈」：只有非空链接才渲染，全部新窗口打开且不自动加载 */
function addAboutContactSection(parent, about) {
  const section = el('div', { class: 'about-section about-contact' });
  section.appendChild(el('h3', { class: 'about-section-title', text: about.contactTitle || '' }));
  if (about.contactText) section.appendChild(el('p', { class: 'about-text', text: about.contactText }));
  const links = [
    { label: about.feedbackLabel, url: about.feedbackUrl },
    { label: about.emailLabel, url: about.contactEmail ? `mailto:${about.contactEmail}` : '' },
    { label: about.privacyPolicyLabel, url: about.privacyPolicyUrl }
  ].filter((item) => item.label && item.url);
  if (links.length > 0) {
    const list = el('ul', { class: 'about-links' });
    for (const item of links) {
      list.appendChild(el('li', {}, [
        el('a', { href: item.url, target: '_blank', rel: 'noopener noreferrer', text: item.label })
      ]));
    }
    section.appendChild(list);
  }
  parent.appendChild(section);
}

function buildAboutBody() {
  const about = CONTENT.about || {};
  const ethics = CONTENT.ethics || {};
  const body = el('div', { class: 'overlay-body' });
  const wrap = el('div', { class: 'about-body' });

  addAboutSection(wrap, '', ethics.long || '');
  addAboutSection(wrap, CONTENT.museum.title || '', about.what || '');

  const prevItems = Array.isArray(about.prev) ? about.prev : [];
  if (prevItems.length) {
    const prevSection = el('div', { class: 'about-section' });
    if (about.prevTitle) {
      prevSection.appendChild(el('h3', { class: 'about-section-title', text: about.prevTitle }));
    }
    const list = el('ul', { class: 'about-links' });
    for (let i = 0; i < prevItems.length; i += 1) {
      const item = prevItems[i];
      list.appendChild(
        el('li', {}, [
          el('a', {
            href: item.url || '#',
            target: '_blank',
            rel: 'noopener noreferrer',
            text: item.name || item.url || ''
          })
        ])
      );
    }
    prevSection.appendChild(list);
    wrap.appendChild(prevSection);
  }

  addAboutSection(wrap, '', about.privacy || ethics.privacy || '');
  addAboutContactSection(wrap, about);
  addAboutSection(wrap, '', about.credits || ethics.credits || '');

  if (about.repo) {
    const sourceSection = el('div', { class: 'about-section' });
    if (about.sourceTitle) {
      sourceSection.appendChild(el('h3', { class: 'about-section-title', text: about.sourceTitle }));
    }
    sourceSection.appendChild(
      el('p', { class: 'about-text' }, [
        el('a', {
          href: about.repo,
          target: '_blank',
          rel: 'noopener noreferrer',
          text: about.repo
        })
      ])
    );
    wrap.appendChild(sourceSection);
  }

  body.appendChild(wrap);

  const foot = el('div', { class: 'about-foot' });
  const footGroup = el('div', { class: 'about-foot-group' });

  const tutorialButton = button(about.tutorialReplay || CONTENT.ui.tutorial || '', { class: 'about-clear' });
  tutorialButton.addEventListener('click', () => {
    closeTopOverlay();
    window.setTimeout(() => openTutorialView(true), 480);
  });
  footGroup.appendChild(tutorialButton);

  const historyButton = button(CONTENT.museum.history || '', { class: 'about-clear' });
  historyButton.addEventListener('click', () => {
    closeTopOverlay();
    window.setTimeout(() => goRoute('history'), 480);
  });
  footGroup.appendChild(historyButton);

  const settingsButton = button(SETTINGS_LABEL, { class: 'about-clear' });
  settingsButton.addEventListener('click', () => {
    closeTopOverlay();
    window.setTimeout(() => goRoute('settings'), 480);
  });
  footGroup.appendChild(settingsButton);

  const clearButton = button(about.clearLabel || '', { class: 'about-clear' });
  clearButton.addEventListener('click', () => {
    clearAll(storage);
    journey.resetAllState();
    const clearedText = about.cleared || '';
    toast(clearedText);
    announce(clearedText);
    closeTopOverlay();
  });
  footGroup.appendChild(clearButton);
  footGroup.appendChild(el('span', { class: 'about-version', text: about.version || CONTENT.version || '' }));
  foot.appendChild(footGroup);
  body.appendChild(foot);
  return body;
}

function openAboutView() {
  const about = CONTENT.about || {};
  const panel = el('div', { class: 'overlay-panel about-panel' });
  const head = el('header', { class: 'overlay-head' }, [
    el('div', { class: 'overlay-titles' }, [
      el('h2', { class: 'overlay-title', text: about.title || '' }),
      el('p', { class: 'overlay-sub', text: CONTENT.ethics.short || '' })
    ]),
    button(about.close || '', { class: 'overlay-close' })
  ]);
  const closeButton = head.querySelector('.overlay-close');
  if (closeButton) {
    closeButton.addEventListener('click', () => closeTopOverlay());
  }
  panel.appendChild(head);
  panel.appendChild(buildAboutBody());
  openOverlay(panel, {
    label: about.title || '',
    onClose() {
      clearHashIf('about');
    }
  });
}

// ---------- 启动 ----------

installDiagnostics({
  storage,
  version: (CONTENT.about && CONTENT.about.version) || '',
  getStep: () => ctx.currentStep(),
  userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : ''
});

journey.start({ immediate: true });

if (restored.note === 'dryInk') {
  window.setTimeout(() => {
    toast(CONTENT.scroll.restored || '');
  }, 900);
}

ensureApiMode().then((mode) => {
  document.body.dataset.api = mode;
});

function handleHashChange() {
  runRoute(parseRoute(window.location.hash));
}

window.addEventListener('hashchange', handleHashChange);

const initialRoute = parseRoute(window.location.hash);
if (initialRoute.name) {
  window.setTimeout(() => {
    runRoute(initialRoute);
  }, 80);
}

// 新手教程：首次进入自动弹；?tutorial=1 强制；看过的人不阻塞。
if (shouldOpenTutorial(storage, pageParams)) {
  window.setTimeout(() => {
    openTutorialView();
  }, initialRoute.name ? 900 : 420);
}

window.addEventListener('pagehide', () => {
  saveSession(storage, journey.getSession());
  if (typeof audio.destroy === 'function') audio.destroy();
});