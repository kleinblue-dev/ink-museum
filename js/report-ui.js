// js/report-ui.js — 报告浮层：只渲染 js/assessment/report.js 产出的字段，不重算任何分数。
// 结构：docs/V2_SPEC.md §2.6；打印样式：css/print.css（@media print 只留报告）。
// 导出：openReport(ctx, report, opts) → 浮层元素；opts 支持 { onClose }。

import { CONTENT } from '../content/content.js';
import { REPORT, SCREENING_UI } from '../content/report.js';
import { SAFETY } from '../content/safety.js';
import { AGENT } from '../content/agent.js';
import { mapHttpError } from './api.js';
import { reportToText } from './assessment/report.js';
import { saveReport as saveLocalReport } from './state.js';
import { button, closeOverlay, el, openOverlay, toast } from './ui.js';

// TODO(content): 以下短标签暂为兜底；等 Lead 在 content/report.js 补字段后改为直接引用。
// TODO(content): 仅「保存到云端」按钮短标签暂无 content 字段；其余文案全部来自 content/*。
const REP_TEXT = {
  saveCloud: '保存到云端',
  saving: '保存中…',
  saved: '已保存',
  cloudIdLabel: '云端编号',
  localNote: '已存本机'
};

const REP_STYLES = {
  panel: {
    background: 'var(--surface-paper, #f7f2e7)',
    color: 'var(--text-ink, #1d1a16)',
    'max-width': '920px',
    height: 'auto',
    'max-height': 'calc(100dvh - 40px)',
    margin: 'auto',
    padding: 'clamp(18px, 3vh, 30px) clamp(20px, 4vw, 44px)',
    border: '1px solid var(--line-ink-strong, rgba(29, 26, 22, 0.3))',
    'border-radius': '2px',
    'box-shadow': '0 30px 90px -40px rgba(29, 26, 22, 0.4)'
  },
  head: { 'border-bottom': '1px solid var(--line-ink, rgba(29, 26, 22, 0.14))' },
  title: { color: 'var(--text-ink, #1d1a16)' },
  sub: { color: 'var(--text-ink-2, #5c5448)' },
  close: { color: 'var(--text-ink, #1d1a16)', 'border-bottom': '1px solid var(--line-ink-strong, rgba(29, 26, 22, 0.3))' },
  side: { display: 'flex', 'flex-direction': 'column', 'align-items': 'flex-end', gap: '6px' },
  badge: {
    'align-self': 'flex-end',
    margin: '0',
    padding: '3px 11px 4px',
    color: 'var(--seal, #9e3b2e)',
    'font-size': '11px',
    'letter-spacing': '0.24em',
    'text-indent': '0.12em',
    border: '1px solid var(--seal-dim, rgba(158, 59, 46, 0.55))',
    'border-radius': '1px',
    background: 'var(--seal-wash, rgba(158, 59, 46, 0.12))'
  },
  headTime: { margin: '0', color: 'var(--text-ink-2, #5c5448)', 'font-size': '11px', 'letter-spacing': '0.1em' },
  section: { margin: '0 0 clamp(18px, 3vh, 28px)' },
  sectionTitle: {
    margin: '0 0 10px',
    'padding-bottom': '6px',
    color: 'var(--text-ink-2, #5c5448)',
    'font-size': '11px',
    'font-weight': '400',
    'letter-spacing': '0.34em',
    'text-indent': '0.17em',
    border: '0',
    'border-bottom': '1px solid var(--line-ink, rgba(29, 26, 22, 0.14))'
  },
  lead: { margin: '0', color: 'var(--text-ink, #1d1a16)', 'font-size': 'clamp(15px, 1.6vw, 17px)', 'line-height': '2', 'letter-spacing': '0.04em' },
  scales: { display: 'grid', 'grid-template-columns': 'repeat(auto-fit, minmax(220px, 1fr))', gap: 'clamp(12px, 2vw, 18px)' },
  scaleCard: {
    padding: 'clamp(14px, 2.4vw, 20px)',
    border: '1px solid var(--line-ink-strong, rgba(29, 26, 22, 0.3))',
    'border-radius': '2px',
    background: 'var(--surface-paper-2, #efe8da)'
  },
  scaleTitle: { margin: '0 0 8px', color: 'var(--text-ink, #1d1a16)', 'font-size': '13px', 'letter-spacing': '0.16em', 'text-indent': '0.08em' },
  scaleTotal: { display: 'flex', 'align-items': 'baseline', gap: '8px', margin: '0 0 4px' },
  scaleNumber: { color: 'var(--text-ink, #1d1a16)', 'font-size': '34px', 'font-weight': '400', 'line-height': '1.1', 'letter-spacing': '0.02em' },
  scaleUnit: { color: 'var(--text-ink-2, #5c5448)', 'font-size': '11px', 'letter-spacing': '0.22em' },
  scaleBand: { margin: '0 0 8px', color: 'var(--text-ink, #1d1a16)', 'font-size': '12.5px', 'letter-spacing': '0.06em' },
  scaleSentence: { margin: '0', color: 'var(--text-ink, #1d1a16)', 'font-size': '12.5px', 'line-height': '1.9' },
  sleep: { margin: '14px 0 0', 'padding-top': '12px', border: '0', 'border-top': '1px solid var(--line-ink, rgba(29, 26, 22, 0.14))' },
  sleepTitle: { margin: '0 0 4px', color: 'var(--text-ink, #1d1a16)', 'font-size': '13px', 'letter-spacing': '0.1em' },
  sleepLine: { margin: '0', color: 'var(--text-ink, #1d1a16)', 'font-size': '12.5px', 'line-height': '1.9' },
  stats: { display: 'flex', 'flex-direction': 'column', gap: '7px', margin: '0 0 10px' },
  statRow: { display: 'flex', 'flex-wrap': 'wrap', 'align-items': 'baseline', gap: '4px 14px' },
  statLabel: { 'min-width': '64px', color: 'var(--text-ink-2, #5c5448)', 'font-size': '11.5px', 'letter-spacing': '0.22em' },
  statValue: { color: 'var(--text-ink, #1d1a16)', 'font-size': '13.5px', 'letter-spacing': '0.04em' },
  exploratory: { margin: '0', color: 'var(--text-ink-2, #5c5448)', 'font-size': '11.5px', 'line-height': '1.9', 'letter-spacing': '0.04em' },
  list: { margin: '0', padding: '0 0 0 1.1em', color: 'var(--text-ink, #1d1a16)', 'font-size': '12.5px', 'line-height': '2' },
  listItem: { margin: '0 0 2px' },
  trendLine: { margin: '0', color: 'var(--text-ink, #1d1a16)', 'font-size': '13px', 'line-height': '1.9' },
  emotionFlow: { display: 'flex', 'flex-wrap': 'wrap', 'align-items': 'baseline', gap: '6px 12px', margin: '0 0 8px', color: 'var(--text-ink, #1d1a16)', 'font-size': 'clamp(15px, 1.7vw, 18px)', 'letter-spacing': '0.08em' },
  emotionStep: { color: 'var(--text-ink, #1d1a16)' },
  emotionArrow: { color: 'var(--seal, #9e3b2e)' },
  emotionSummary: { margin: '0 0 6px', color: 'var(--text-ink, #1d1a16)', 'font-size': '13px', 'line-height': '1.95' },
  emotionNote: { margin: '0', color: 'var(--text-ink-2, #5c5448)', 'font-size': '11.5px', 'letter-spacing': '0.04em' },
  safety: {
    margin: '0 0 clamp(18px, 3vh, 28px)',
    padding: 'clamp(14px, 2.4vw, 20px) clamp(16px, 2.8vw, 24px)',
    border: '1px solid var(--seal-dim, rgba(158, 59, 46, 0.55))',
    'border-left': '4px solid var(--seal, #9e3b2e)',
    'border-radius': '2px',
    background: 'var(--seal-wash, rgba(158, 59, 46, 0.12))'
  },
  safetyHeadline: { margin: '0 0 8px', color: 'var(--seal, #9e3b2e)', 'font-size': 'clamp(17px, 1.9vw, 19px)', 'letter-spacing': '0.1em' },
  safetyLine: { margin: '0 0 4px', color: 'var(--text-ink, #1d1a16)', 'font-size': '13.5px', 'line-height': '1.95' },
  safetyNote: { margin: '8px 0 0', color: 'var(--text-ink-2, #5c5448)', 'font-size': '11.5px', 'line-height': '1.8' },
  resources: { display: 'flex', 'flex-wrap': 'wrap', gap: '10px 24px', margin: '12px 0 0' },
  resource: { display: 'inline-flex', 'align-items': 'baseline', gap: '7px', color: 'var(--text-ink, #1d1a16)', 'font-size': '13px', 'letter-spacing': '0.04em' },
  resourceLabel: { color: 'var(--text-ink-2, #5c5448)', 'font-size': '11px', 'letter-spacing': '0.16em' },
  resourceValue: { color: 'var(--seal, #9e3b2e)', 'font-size': '20px', 'letter-spacing': '0.06em', 'text-decoration': 'none' },
  doctorText: { margin: '0 0 10px', color: 'var(--text-ink, #1d1a16)', 'font-size': '12.5px', 'line-height': '1.95' },
  printHint: { margin: '10px 0 0', color: 'var(--text-ink-2, #5c5448)', 'font-size': '11px', 'letter-spacing': '0.04em' },
  boundary: { margin: '0 0 10px', color: 'var(--text-ink, #1d1a16)', 'font-size': '12.5px', 'line-height': '1.9' },
  disclaimer: { margin: '10px 0 0', color: 'var(--text-ink-2, #5c5448)', 'font-size': '11px', 'line-height': '1.8' },
  version: { margin: '8px 0 0', color: 'var(--text-ink-3, #6f6759)', 'font-size': '10.5px', 'letter-spacing': '0.08em' },
  actions: {
    display: 'flex',
    'flex-wrap': 'wrap',
    'align-items': 'center',
    gap: '10px clamp(10px, 2.4vw, 22px)',
    margin: 'clamp(20px, 3.4vh, 32px) 0 0',
    'padding-top': 'clamp(14px, 2.4vh, 22px)',
    border: '0',
    'border-top': '1px solid var(--line-ink, rgba(29, 26, 22, 0.14))'
  },
  button: {
    color: 'var(--text-ink, #1d1a16)',
    border: '1px solid var(--line-ink-strong, rgba(29, 26, 22, 0.3))',
    background: 'var(--surface-paper, #f7f2e7)'
  },
  buttonPrimary: {
    color: 'var(--seal, #9e3b2e)',
    border: '1px solid var(--seal-dim, rgba(158, 59, 46, 0.55))',
    background: 'var(--seal-wash, rgba(158, 59, 46, 0.12))'
  }
};

const repPad2 = (value) => (value < 10 ? '0' + value : String(value));

function repFormatTime(iso) {
  const ms = typeof iso === 'string' ? Date.parse(iso) : NaN;
  if (!Number.isFinite(ms)) return iso || '';
  const date = new Date(ms);
  const template = REPORT.dateFormat || 'YYYY-MM-DD HH:mm';
  return template
    .replace('YYYY', String(date.getFullYear()))
    .replace('MM', repPad2(date.getMonth() + 1))
    .replace('M', String(date.getMonth() + 1))
    .replace('DD', repPad2(date.getDate()))
    .replace('D', String(date.getDate()))
    .replace('HH', repPad2(date.getHours()))
    .replace('mm', repPad2(date.getMinutes()));
}

function repNotify(ctx, text) {
  if (!text) return;
  if (ctx && typeof ctx.toast === 'function') {
    ctx.toast(text);
    return;
  }
  toast(text);
}

// 兜底：core 若忘了在 index.html 引入 css/print.css，报告打开时补一条链接（file:// 由 standalone 内联，不再补）。
function repEnsurePrintCss() {
  if (typeof document === 'undefined') return;
  try {
    if (document.querySelector('link[href$="print.css"]')) return;
    if (window.location && window.location.protocol === 'file:') return;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'css/print.css';
    link.setAttribute('data-report-print-css', '1');
    document.head.appendChild(link);
  } catch (err) {
    /* 打印样式缺失不影响阅读，静默 */
  }
}

function repSection(title, children, extraClass) {
  const section = el('section', { class: 'report-section' + (extraClass ? ' ' + extraClass : ''), style: REP_STYLES.section });
  if (title) section.appendChild(el('h3', { class: 'report-section-title', text: title, style: REP_STYLES.sectionTitle }));
  const list = Array.isArray(children) ? children : [children];
  for (let i = 0; i < list.length; i += 1) {
    if (list[i]) section.appendChild(list[i]);
  }
  return section;
}

function repRow(label, value) {
  return el('div', { class: 'report-stat-row', style: REP_STYLES.statRow }, [
    el('span', { class: 'report-stat-label', text: label, style: REP_STYLES.statLabel }),
    el('span', { class: 'report-stat-value', text: value, style: REP_STYLES.statValue })
  ]);
}

function repList(lines) {
  const list = el('ul', { class: 'report-list', style: REP_STYLES.list });
  for (let i = 0; i < lines.length; i += 1) {
    if (!lines[i]) continue;
    list.appendChild(el('li', { class: 'report-list-item', text: lines[i], style: REP_STYLES.listItem }));
  }
  return list;
}

function repLookupLabel(list, key) {
  if (!Array.isArray(list) || !key) return '';
  for (let i = 0; i < list.length; i += 1) {
    const item = list[i];
    if (item && item.key === key) return item.label || '';
  }
  return '';
}

function repFindLine(lines, marker) {
  if (!Array.isArray(lines)) return '';
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (typeof line === 'string' && line.indexOf(marker) >= 0) return line;
  }
  return '';
}

function repPaperStyle(node, style) {
  if (!node || !style || !node.style) return;
  const keys = Object.keys(style);
  for (let i = 0; i < keys.length; i += 1) node.style.setProperty(keys[i], style[keys[i]]);
}

function repPaperButton(node, primary) {
  repPaperStyle(node, REP_STYLES.button);
  if (primary) repPaperStyle(node, REP_STYLES.buttonPrimary);
}

function repBuildHead(report) {
  const titles = el('div', { class: 'overlay-titles report-titles' }, [
    el('h2', { class: 'overlay-title report-title', text: report.title || REPORT.screeningTitle, style: REP_STYLES.title }),
    el('p', { class: 'overlay-sub report-sub', text: report.subtitle || REPORT.subtitle, style: REP_STYLES.sub })
  ]);
  const sideChildren = [el('p', { class: 'report-badge', text: SAFETY.boundary.short, style: REP_STYLES.badge })];
  if (report.generatedAt) {
    sideChildren.push(
      el('p', {
        class: 'report-head-time',
        text: REPORT.generatedAt + '：' + repFormatTime(report.generatedAt),
        style: REP_STYLES.headTime
      })
    );
  }
  const closeNode = button(CONTENT.ui.close, { class: 'overlay-close report-close', ariaLabel: CONTENT.ui.close });
  repPaperStyle(closeNode, REP_STYLES.close);
  sideChildren.push(closeNode);
  return el('header', { class: 'overlay-head report-head', style: REP_STYLES.head }, [
    titles,
    el('div', { class: 'report-head-side', style: REP_STYLES.side }, sideChildren)
  ]);
}

function repBuildSummary(report) {
  const narrative = report.narrative || {};
  if (!narrative.summary) return null;
  return repSection(REPORT.sections.summary, [el('p', { class: 'report-lead', text: narrative.summary, style: REP_STYLES.lead })]);
}

function repBuildEmotion(report) {
  const block = report.emotion;
  if (!block || (!block.pre && !block.post)) return null;
  const pre = block.pre || null;
  const post = block.post || pre;
  const flow = el('p', { class: 'report-emotion-flow', style: REP_STYLES.emotionFlow });
  if (pre && post && pre.id !== post.id) {
    flow.appendChild(el('span', { class: 'report-emotion-step', text: REPORT.labels.pre + '「' + pre.name + '」', style: REP_STYLES.emotionStep }));
    flow.appendChild(el('span', { class: 'report-emotion-arrow', text: '→', style: REP_STYLES.emotionArrow }));
    flow.appendChild(el('span', { class: 'report-emotion-step', text: REPORT.labels.post + '「' + post.name + '」', style: REP_STYLES.emotionStep }));
  } else if (pre || post) {
    const one = post || pre;
    flow.appendChild(el('span', { class: 'report-emotion-step', text: one.name, style: REP_STYLES.emotionStep }));
  }
  const nodes = [flow];
  const summary = (post && post.summary) || (pre && pre.summary) || '';
  if (summary) nodes.push(el('p', { class: 'report-emotion-summary', text: summary, style: REP_STYLES.emotionSummary }));
  nodes.push(el('p', { class: 'report-emotion-note', text: REPORT.emotion.note, style: REP_STYLES.emotionNote }));
  return repSection(REPORT.sections.emotion, nodes);
}

function repScaleCard(scale, title, sentence) {
  const band = scale.band && scale.band.label ? scale.band.label : '';
  const nodes = [
    el('p', { class: 'report-scale-title', text: title, style: REP_STYLES.scaleTitle }),
    el('p', { class: 'report-scale-total', style: REP_STYLES.scaleTotal }, [
      el('strong', { class: 'report-scale-number', text: String(scale.total), style: REP_STYLES.scaleNumber }),
      el('span', { class: 'report-scale-unit', text: REPORT.labels.total, style: REP_STYLES.scaleUnit })
    ])
  ];
  if (band) {
    nodes.push(el('p', { class: 'report-scale-band', text: REPORT.labels.band + '：' + band, style: REP_STYLES.scaleBand }));
  }
  if (sentence) nodes.push(el('p', { class: 'report-scale-sentence', text: sentence, style: REP_STYLES.scaleSentence }));
  return el('article', { class: 'report-scale-card', style: REP_STYLES.scaleCard }, nodes);
}

function repBuildScreening(report) {
  const scales = report.scales;
  if (!scales || !scales.phq9 || !scales.gad7) return null;
  const paragraphs = report.narrative && Array.isArray(report.narrative.paragraphs) ? report.narrative.paragraphs : [];
  const cards = el('div', { class: 'report-scales', style: REP_STYLES.scales }, [
    repScaleCard(scales.phq9, REPORT.labels.phq9, repFindLine(paragraphs, 'PHQ-9')),
    repScaleCard(scales.gad7, REPORT.labels.gad7, repFindLine(paragraphs, 'GAD-7'))
  ]);
  const nodes = [cards];
  if (scales.sleep) {
    const sleepLine = paragraphs.length > 2 && typeof paragraphs[2] === 'string' ? paragraphs[2] : '';
    const sleepNodes = [
      el('p', { class: 'report-sleep-title', text: REPORT.labels.sleep + '：' + (scales.sleep.label || ''), style: REP_STYLES.sleepTitle })
    ];
    if (sleepLine) sleepNodes.push(el('p', { class: 'report-sleep-line', text: sleepLine, style: REP_STYLES.sleepLine }));
    nodes.push(el('div', { class: 'report-sleep', style: REP_STYLES.sleep }, sleepNodes));
  }
  return repSection(REPORT.sections.screening, nodes);
}

function repDurationText(journey) {
  const ink = (journey && journey.ink) || {};
  const ms = Number(ink.ms) || 0;
  const minutes = Number(journey && journey.minutes) || 0;
  if (ms <= 0 && minutes <= 0) return REPORT.labels.durationNone;
  if (ms > 0 && ms < 60000) return REPORT.labels.durationUnderMinute;
  if (minutes <= 0) return REPORT.labels.durationUnderMinute;
  return String(minutes) + ' ' + REPORT.labels.minutesUnit;
}

function repBuildJourney(report) {
  const journey = report.journey;
  if (!journey) return null;
  const rows = [];
  if (journey.sceneName) {
    const work = journey.work || null;
    const sceneText = work && work.title
      ? journey.sceneName + ' · ' + work.title + (work.artist ? ' · ' + work.artist : '')
      : journey.sceneName;
    rows.push(repRow(REPORT.labels.scene, sceneText));
  }
  const ink = journey.ink || {};
  rows.push(repRow(REPORT.labels.strokes, String(Math.max(0, Number(ink.strokes) || 0)) + ' ' + REPORT.labels.times));
  rows.push(repRow(REPORT.labels.stamps, String(Math.max(0, Number(ink.stamps) || 0)) + ' ' + REPORT.labels.times));
  rows.push(repRow(REPORT.labels.minutes, repDurationText(journey)));
  const lineLabel = repLookupLabel(CONTENT.line && CONTENT.line.replies, journey.lineAnswer);
  if (lineLabel) rows.push(repRow((CONTENT.line && CONTENT.line.sign) || '', lineLabel));
  const moodLabel = repLookupLabel(CONTENT.post && CONTENT.post.moods, journey.mood);
  if (moodLabel) rows.push(repRow((CONTENT.post && CONTENT.post.sign) || '', moodLabel));
  const nodes = [el('div', { class: 'report-stats', style: REP_STYLES.stats }, rows)];
  if (journey.behaviorNote) {
    nodes.push(el('p', { class: 'report-exploratory', text: journey.behaviorNote, style: REP_STYLES.exploratory }));
  }
  return repSection(REPORT.sections.journey, nodes);
}

function repBuildQuality(report) {
  const lines = report.quality && Array.isArray(report.quality.lines) ? report.quality.lines : [];
  if (!lines.length) return null;
  return repSection(REPORT.sections.quality, [repList(lines)]);
}

function repBuildTrend(report) {
  const trend = report.trend;
  if (!trend || !trend.n || !trend.line) return null;
  return repSection(REPORT.sections.trend, [el('p', { class: 'report-trend-line', text: trend.line, style: REP_STYLES.trendLine })]);
}

function repBuildAdvice(report) {
  const advice = report.narrative && Array.isArray(report.narrative.advice) ? report.narrative.advice : [];
  if (!advice.length) return null;
  return repSection(REPORT.sections.advice, [repList(advice)]);
}

function repResourceLink(item) {
  const label = item && item.label ? item.label : '';
  const value = item && item.value ? String(item.value) : '';
  const anchor = /^\d+$/.test(value)
    ? el('a', { class: 'report-resource-value', href: 'tel:' + value, text: value, style: REP_STYLES.resourceValue })
    : el('span', { class: 'report-resource-value', text: value, style: REP_STYLES.resourceValue });
  return el('span', { class: 'report-resource', style: REP_STYLES.resource }, [
    el('span', { class: 'report-resource-label', text: label, style: REP_STYLES.resourceLabel }),
    anchor
  ]);
}

function repBuildSafety(report) {
  if (!report.safety || !report.safety.flag) return null;
  const nodes = [el('p', { class: 'report-safety-headline', text: SAFETY.crisis.headline, style: REP_STYLES.safetyHeadline })];
  const body = Array.isArray(SAFETY.crisis.body) ? SAFETY.crisis.body : [];
  for (let i = 0; i < body.length; i += 1) {
    nodes.push(el('p', { class: 'report-safety-line', text: body[i], style: REP_STYLES.safetyLine }));
  }
  const resources = Array.isArray(report.resources) && report.resources.length ? report.resources : SAFETY.resources;
  const resourceList = el('div', { class: 'report-resources', style: REP_STYLES.resources });
  for (let i = 0; i < resources.length; i += 1) resourceList.appendChild(repResourceLink(resources[i]));
  nodes.push(resourceList);
  if (SAFETY.crisis.note) nodes.push(el('p', { class: 'report-safety-note', text: SAFETY.crisis.note, style: REP_STYLES.safetyNote }));
  return repSection(REPORT.sections.safety, nodes, 'report-section--safety');
}

function repBuildDoctor(report) {
  const narrative = report.narrative || {};
  const doctor = narrative.doctor;
  if (!doctor) return null;
  const hasScales = Boolean(report.scales && report.scales.phq9 && report.scales.gad7);
  const nodes = [];
  if (hasScales && doctor.text) {
    nodes.push(el('p', { class: 'report-doctor-text', text: doctor.text, style: REP_STYLES.doctorText }));
  }
  const rows = [];
  if (report.id) rows.push(repRow(REPORT.labels.reportId, report.id));
  if (report.generatedAt) rows.push(repRow(REPORT.generatedAt, repFormatTime(report.generatedAt)));
  if (hasScales) {
    rows.push(repRow(REPORT.labels.phq9, String(report.scales.phq9.total) + '（' + report.scales.phq9.band.label + '）'));
    rows.push(repRow(REPORT.labels.gad7, String(report.scales.gad7.total) + '（' + report.scales.gad7.band.label + '）'));
    if (report.scales.sleep) rows.push(repRow(REPORT.labels.sleep, report.scales.sleep.label || ''));
  }
  rows.push(repRow(REPORT.labels.note, report.note ? report.note : REPORT.labels.noNote));
  nodes.push(el('div', { class: 'report-stats', style: REP_STYLES.stats }, rows));
  if (hasScales) {
    if (Array.isArray(doctor.items) && doctor.items.length) nodes.push(repList(doctor.items));
  } else {
    const journeyRows = [];
    if (report.emotion && (report.emotion.pre || report.emotion.post)) {
      const pre = report.emotion.pre;
      const post = report.emotion.post || pre;
      let emotionText = '';
      if (pre && post && pre.id !== post.id) {
        emotionText = REPORT.labels.pre + '「' + pre.name + '」→ ' + REPORT.labels.post + '「' + post.name + '」';
      } else {
        const one = post || pre;
        emotionText = one && one.name ? one.name : '';
      }
      if (emotionText) journeyRows.push(repRow(REPORT.sections.emotion, emotionText));
    }
    if (report.journey) journeyRows.push(repRow(REPORT.labels.minutes, repDurationText(report.journey)));
    if (journeyRows.length) nodes.push(el('div', { class: 'report-stats', style: REP_STYLES.stats }, journeyRows));
    const journeyItems = Array.isArray(REPORT.doctor.journeyItems) ? REPORT.doctor.journeyItems : (Array.isArray(doctor.journeyItems) ? doctor.journeyItems : []);
    if (journeyItems.length) nodes.push(repList(journeyItems));
    const journeyHint = REPORT.doctor.journeyHint || doctor.journeyHint || '';
    if (journeyHint) nodes.push(el('p', { class: 'report-doctor-text', text: journeyHint, style: REP_STYLES.doctorText }));
  }
  nodes.push(el('p', { class: 'report-print-hint', text: SCREENING_UI.printHint, style: REP_STYLES.printHint }));
  return repSection(REPORT.sections.doctor, nodes);
}

function repBuildSources(report) {
  const nodes = [el('p', { class: 'report-boundary', text: SAFETY.boundary.line, style: REP_STYLES.boundary })];
  const sources = Array.isArray(report.sources) ? report.sources : [];
  if (sources.length) nodes.push(repList(sources));
  if (report.disclaimer) nodes.push(el('p', { class: 'report-disclaimer', text: report.disclaimer, style: REP_STYLES.disclaimer }));
  const parts = [];
  if (report.reportVersion) parts.push('v' + report.reportVersion);
  if (report.contentVersion) parts.push('content ' + report.contentVersion);
  if (parts.length) nodes.push(el('p', { class: 'report-version', text: parts.join(' · '), style: REP_STYLES.version }));
  return repSection(REPORT.sections.sources, nodes);
}

function repPrint() {
  try {
    window.print();
  } catch (err) {
    /* 某些嵌入式浏览器不支持打印；静默 */
  }
}

function repExportJson(ctx, report) {
  try {
    const text = JSON.stringify(report, null, 2);
    const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'ink-museum-' + (report.kind || 'report') + '-' + (report.id || Date.now()) + '.json';
    anchor.rel = 'noopener';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    window.setTimeout(() => {
      try {
        URL.revokeObjectURL(url);
      } catch (err) {
        /* ignore */
      }
    }, 2000);
    repNotify(ctx, SCREENING_UI.exported);
  } catch (err) {
    repNotify(ctx, SCREENING_UI.exportFail);
  }
}

function repCopyFallback(text) {
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    area.style.top = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch (err) {
    return false;
  }
}

function repCopySummary(ctx, report) {
  const text = reportToText(report);
  if (!text) {
    repNotify(ctx, SCREENING_UI.copyFail);
    return;
  }
  const finish = (ok) => repNotify(ctx, ok ? SCREENING_UI.copied : SCREENING_UI.copyFail);
  try {
    if (navigator && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).then(
        () => finish(true),
        () => finish(repCopyFallback(text))
      );
      return;
    }
  } catch (err) {
    /* fall through */
  }
  finish(repCopyFallback(text));
}

function repUploadPayload(report) {
  if (report.uploadPayload && typeof report.uploadPayload === 'object') return report.uploadPayload;
  if (report.kind === 'journey' || (!report.scales && report.journey)) {
    const journey = report.journey || {};
    const emotionPre = report.emotion && report.emotion.pre ? report.emotion.pre.id : null;
    const emotionPost = report.emotion && report.emotion.post ? report.emotion.post.id : null;
    return {
      sceneId: journey.sceneId || null,
      pre: null,
      post: null,
      emotionPre: emotionPre,
      emotionPost: emotionPost,
      valence: null,
      sleep: null,
      ink: journey.ink || { strokes: 0, stamps: 0, ms: 0 },
      lineAnswer: journey.lineAnswer || null,
      mood: journey.mood || null
    };
  }
  const scales = report.scales || {};
  const phq9 = scales.phq9 && Array.isArray(scales.phq9.items) ? scales.phq9.items.map((item) => item.answer) : [];
  const gad7 = scales.gad7 && Array.isArray(scales.gad7.items) ? scales.gad7.items.map((item) => item.answer) : [];
  return {
    phq9: phq9,
    gad7: gad7,
    sleep: scales.sleep ? scales.sleep.value : 0,
    startedAt: null,
    finishedAt: report.generatedAt || null,
    durationMs: 60000,
    note: report.note || ''
  };
}

function repBuildSaveBlock(ctx, report, enabled) {
  const block = el('div', {
    class: 'report-save',
    style: { display: 'flex', 'flex-wrap': 'wrap', 'align-items': 'center', gap: '8px 16px', 'flex-basis': '100%', width: '100%', margin: '4px 0 0' }
  });
  const saveButton = button(REP_TEXT.saveCloud, { class: 'btn report-action-save' });
  repPaperStyle(saveButton, REP_STYLES.button);
  const status = el('p', {
    class: 'report-save-status',
    style: { margin: '0', color: 'var(--text-ink-2, #5c5448)', 'font-size': '11.5px', 'line-height': '1.9', 'letter-spacing': '0.04em' }
  });
  if (!enabled) {
    saveButton.disabled = true;
    saveButton.setAttribute('aria-disabled', 'true');
    status.textContent = REP_TEXT.localNote;
    block.appendChild(saveButton);
    block.appendChild(status);
    return block;
  }
  let busy = false;
  let doneId = report.cloudReportId || null;
  if (doneId) {
    saveButton.disabled = true;
    saveButton.textContent = REP_TEXT.saved;
    status.textContent = REP_TEXT.cloudIdLabel + '：' + doneId;
  }
  const finish = (ok, id, error) => {
    busy = false;
    if (ok && id) {
      doneId = id;
      report.cloudReportId = id;
      try {
        saveLocalReport(ctx && ctx.storage ? ctx.storage : null, report);
      } catch (err) {
        /* 本机配额失败不影响云端结果 */
      }
      saveButton.disabled = true;
      saveButton.textContent = REP_TEXT.saved;
      status.textContent = REP_TEXT.cloudIdLabel + '：' + id;
      repNotify(ctx, SCREENING_UI.savedCloud);
      return;
    }
    saveButton.disabled = false;
    saveButton.textContent = REP_TEXT.saveCloud;
    status.textContent = '';
    const mapped = error ? mapHttpError(
      error.status,
      error,
      error.rid,
      error.retryAfterSec
    ) : null;
    repNotify(ctx, mapped || SCREENING_UI.saveFailed);
  };
  saveButton.addEventListener('click', () => {
    if (busy) return;
    if (doneId) return;
    if (report.cloudReportId) {
      doneId = report.cloudReportId;
      saveButton.disabled = true;
      saveButton.textContent = REP_TEXT.saved;
      status.textContent = REP_TEXT.cloudIdLabel + '：' + report.cloudReportId;
      return;
    }
    busy = true;
    saveButton.disabled = true;
    saveButton.textContent = REP_TEXT.saving;
    const payload = repUploadPayload(report);
    const consent = { store: true, research: false };
    const input = {
      kind: report.kind || 'screening',
      payload: payload,
      consent: consent,
      generatedAt: report.generatedAt || undefined,
      note: report.note || undefined
    };
    let task = null;
    try {
      if (typeof ctx.saveReportRemote === 'function') task = ctx.saveReportRemote(input);
      else if (typeof ctx.saveReport === 'function') task = ctx.saveReport(report, payload, consent);
    } catch (err) {
      task = null;
    }
    if (!task || typeof task.then !== 'function') {
      finish(false, null);
      return;
    }
    task.then(
      (result) => {
        const id = result && result.id ? result.id : null;
        finish(Boolean(id), id, result && result.error ? result.error : null);
      },
      (error) => finish(false, null, error && error.error ? error.error : null)
    );
  });
  block.appendChild(saveButton);
  block.appendChild(status);
  return block;
}

function repBuildActions(ctx, report, wrapper) {
  const actions = el('div', { class: 'report-actions', style: REP_STYLES.actions });
  const printButton = button(SCREENING_UI.print, { class: 'btn btn--primary report-action-print' });
  printButton.addEventListener('click', repPrint);
  actions.appendChild(printButton);

  const exportButton = button(SCREENING_UI.exportJson, { class: 'btn report-action-export' });
  exportButton.addEventListener('click', () => repExportJson(ctx, report));
  actions.appendChild(exportButton);

  const copyButton = button(SCREENING_UI.copy, { class: 'btn report-action-copy' });
  copyButton.addEventListener('click', () => repCopySummary(ctx, report));
  actions.appendChild(copyButton);

  const serverMode = (() => {
    try {
      return typeof ctx.mode === 'function' && ctx.mode() === 'server';
    } catch (err) {
      return false;
    }
  })();
  const canSave = serverMode && (typeof ctx.saveReportRemote === 'function' || typeof ctx.saveReport === 'function');
  actions.appendChild(repBuildSaveBlock(ctx, report, canSave));

  if (ctx && typeof ctx.openScreening === 'function') {
    const screeningButton = button(CONTENT.scroll.screeningOffer, { class: 'btn report-action-screening' });
    screeningButton.addEventListener('click', () => {
      if (typeof ctx.closeOverlay === 'function') ctx.closeOverlay();
      ctx.openScreening();
    });
    actions.appendChild(screeningButton);
  }

  if (ctx && typeof ctx.openAgent === 'function') {
    const agentButton = button(AGENT.ui.open, { class: 'btn report-action-agent' });
    agentButton.addEventListener('click', () => ctx.openAgent({ step: 'report', reportId: report.id || null }));
    actions.appendChild(agentButton);
  }

  const closeButton = button(CONTENT.ui.close, { class: 'btn report-action-close' });
  closeButton.addEventListener('click', () => closeOverlay(wrapper));
  actions.appendChild(closeButton);
  for (let i = 0; i < actions.children.length; i += 1) {
    const child = actions.children[i];
    if (child.tagName === 'BUTTON') repPaperButton(child, i === 0);
  }
  return actions;
}

export function openReport(ctx, report, opts) {
  if (typeof document === 'undefined' || !report || typeof report !== 'object') return null;
  const options = opts || {};
  repEnsurePrintCss();
  const panel = el('div', { class: 'overlay-panel report-panel', style: REP_STYLES.panel });
  panel.appendChild(repBuildHead(report));
  const body = el('div', { class: 'overlay-body report-body' });
  const blocks = [
    repBuildSummary(report),
    repBuildEmotion(report),
    repBuildScreening(report),
    repBuildJourney(report),
    repBuildQuality(report),
    repBuildTrend(report),
    repBuildAdvice(report),
    repBuildSafety(report),
    repBuildDoctor(report),
    repBuildSources(report)
  ];
  for (let i = 0; i < blocks.length; i += 1) {
    if (blocks[i]) body.appendChild(blocks[i]);
  }
  panel.appendChild(body);
  const wrapper = openOverlay(panel, {
    label: report.title || REPORT.screeningTitle,
    onClose: options.onClose || null
  });
  if (!wrapper) return null;
  wrapper.classList.add('report-overlay');
  try {
    wrapper.style.setProperty('background', 'var(--overlay-scrim-strong, rgba(247, 242, 231, 0.94))');
  } catch (err) {
    /* 遮罩样式失败不影响阅读 */
  }
  wrapper.setAttribute('data-report-kind', report.kind || 'screening');
  if (report.safety && report.safety.flag) wrapper.classList.add('report-overlay--safety');
  const closeNode = wrapper.querySelector('.report-close');
  if (closeNode) closeNode.addEventListener('click', () => closeOverlay(wrapper));
  body.appendChild(repBuildActions(ctx, report, wrapper));
  return wrapper;
}