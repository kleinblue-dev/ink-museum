// js/history.js — 记录：本机报告列表 + 最近 ≤12 次 SVG 趋势（PHQ-9 / GAD-7 两条，无外部库）
// + 打开报告 + 删除本机记录（二次确认）+ server 模式云端列表/云端删除（ctx 提供才显示）。
// 导出：openHistory(ctx) → 浮层元素。

import { CONTENT } from '../content/content.js';
import { REPORT, SCREENING_UI } from '../content/report.js';
import { AGENT } from '../content/agent.js';
import { PHQ9, GAD7 } from '../content/instruments.js';
import { loadReports, deleteReport, resolveStorage } from './state.js';
import { openReport } from './report-ui.js';
import { announce, button, clearNode, closeOverlay, el, openOverlay, toast } from './ui.js';

const HIST_STYLES = {
  body: { display: 'flex', 'flex-direction': 'column', gap: '22px' },
  kicker: { margin: '0', color: 'var(--text-ink-3, #6f6759)', 'font-size': '11px', 'letter-spacing': '0.34em', 'text-indent': '0.17em' },
  section: { display: 'flex', 'flex-direction': 'column', gap: '10px' },
  sectionHead: { display: 'flex', 'flex-wrap': 'wrap', 'align-items': 'baseline', 'justify-content': 'space-between', gap: '8px 14px' },
  sectionTitle: { margin: '0', color: 'var(--text-ink, #1d1a16)', 'font-size': '13px', 'letter-spacing': '0.24em', 'text-indent': '0.12em' },
  list: { display: 'flex', 'flex-direction': 'column', gap: '10px', margin: '0', padding: '0', 'list-style': 'none' },
  item: {
    display: 'flex',
    'flex-wrap': 'wrap',
    'align-items': 'center',
    'justify-content': 'space-between',
    gap: '8px 14px',
    padding: '12px 14px',
    border: '1px solid var(--line-ink, rgba(29, 26, 22, 0.14))',
    'border-radius': '2px',
    background: 'var(--surface-paper-2, #efe8da)'
  },
  itemMain: { display: 'flex', 'flex-direction': 'column', gap: '3px', 'min-width': '0' },
  date: { margin: '0', color: 'var(--text-ink-3, #6f6759)', 'font-size': '11px', 'letter-spacing': '0.08em' },
  title: { margin: '0', color: 'var(--text-ink, #1d1a16)', 'font-size': '13.5px', 'letter-spacing': '0.04em' },
  tag: { display: 'inline-block', margin: '0 0 0 8px', padding: '0 6px', color: 'var(--seal, #9e3b2e)', 'font-size': '10px', 'letter-spacing': '0.14em', border: '1px solid var(--seal-dim)', 'border-radius': '1px', 'vertical-align': 'middle' },
  actions: { display: 'flex', 'align-items': 'center', gap: '12px' },
  action: { 'min-height': '38px', padding: '4px 2px', color: 'var(--text-ink-2, #5c5448)', 'font-size': '12px', 'letter-spacing': '0.18em', 'border-bottom': '1px solid var(--line-ink, rgba(29, 26, 22, 0.14))' },
  deleteAction: { 'min-height': '38px', padding: '4px 2px', color: 'var(--text-ink-3, #6f6759)', 'font-size': '12px', 'letter-spacing': '0.18em', 'border-bottom': '1px solid var(--line-ink, rgba(29, 26, 22, 0.14))' },
  empty: { margin: '0', padding: '18px 0', color: 'var(--text-ink-3, #6f6759)', 'font-size': '12.5px', 'letter-spacing': '0.16em' },
  chartWrap: { padding: '10px 0 0', width: '100%', 'max-width': '720px', overflow: 'hidden' },
  chart: { display: 'block', width: '100%', height: 'auto' },
  note: { margin: '0', color: 'var(--text-ink-3, #6f6759)', 'font-size': '10.5px', 'line-height': '1.8', 'letter-spacing': '0.04em' },
  legend: { display: 'flex', 'flex-wrap': 'wrap', gap: '6px 18px', margin: '2px 0 0' },
  legendItem: { display: 'inline-flex', 'align-items': 'center', gap: '7px', color: 'var(--text-ink-2, #5c5448)', 'font-size': '11px', 'letter-spacing': '0.14em' },
  legendDot: { width: '10px', height: '2px', display: 'inline-block' }
};

const HIST_COLORS = { phq9: '#9e3b2e', gad7: '#6b5f4e' };
const HIST_MAX = { phq9: 27, gad7: 21 };


const HIST_THEME = {
  paper: 'var(--surface-paper, #f7f2e7)',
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

function histTheme(wrapper) {
  if (!wrapper || !wrapper.style) return;
  wrapper.style.setProperty('background', HIST_THEME.scrim);
  const panels = wrapper.querySelectorAll('.overlay-panel');
  for (let i = 0; i < panels.length; i += 1) {
    panels[i].style.setProperty('background', HIST_THEME.paper);
    panels[i].style.setProperty('color', HIST_THEME.ink);
    panels[i].style.setProperty('box-shadow', '0 24px 70px -48px rgba(29, 26, 22, 0.45)');
  }
  const buttons = wrapper.querySelectorAll('.btn');
  for (let i = 0; i < buttons.length; i += 1) {
    const node = buttons[i];
    const primary = node.classList.contains('btn--primary');
    node.style.setProperty('color', primary ? HIST_THEME.seal : HIST_THEME.ink);
    node.style.setProperty('border-color', primary ? HIST_THEME.sealDim : HIST_THEME.lineStrong);
    node.style.setProperty('background', primary ? HIST_THEME.sealWash : 'transparent');
  }
  const closes = wrapper.querySelectorAll('.overlay-close');
  for (let i = 0; i < closes.length; i += 1) {
    closes[i].style.setProperty('color', HIST_THEME.ink2);
    closes[i].style.setProperty('border-bottom', '1px solid ' + HIST_THEME.lineStrong);
  }
}

function histPad2(value) {
  return value < 10 ? '0' + value : String(value);
}

function histFormatTime(iso) {
  const ms = typeof iso === 'string' ? Date.parse(iso) : NaN;
  if (!Number.isFinite(ms)) return iso || '';
  const date = new Date(ms);
  const template = REPORT.dateFormat || 'YYYY-MM-DD HH:mm';
  return template
    .replace('YYYY', String(date.getFullYear()))
    .replace('MM', histPad2(date.getMonth() + 1))
    .replace('M', String(date.getMonth() + 1))
    .replace('DD', histPad2(date.getDate()))
    .replace('D', String(date.getDate()))
    .replace('HH', histPad2(date.getHours()))
    .replace('mm', histPad2(date.getMinutes()));
}

function histMode(ctx) {
  try {
    if (ctx && typeof ctx.mode === 'function') return ctx.mode();
  } catch (err) {
    /* ignore */
  }
  return 'local';
}

function histNotify(ctx, text) {
  if (!text) return;
  if (ctx && typeof ctx.toast === 'function') ctx.toast(text);
  else toast(text);
  if (ctx && typeof ctx.announce === 'function') ctx.announce(text);
  else announce(text);
}

function histStorage(ctx) {
  if (ctx && ctx.storage) return ctx.storage;
  return resolveStorage();
}

function histFindReport(storage, id) {
  const items = loadReports(storage);
  for (let i = 0; i < items.length; i += 1) {
    if (items[i].id === id) return items[i];
  }
  return null;
}

function histSummaryLine(report) {
  const parts = [];
  if (report.scales) {
    const phq9 = report.scales.phq9;
    const gad7 = report.scales.gad7;
    if (phq9) parts.push(PHQ9.name + ' ' + phq9.total + '（' + phq9.band.label + '）');
    if (gad7) parts.push(GAD7.name + ' ' + gad7.total + '（' + gad7.band.label + '）');
  } else if (report.emotion) {
    const pre = report.emotion.pre;
    const post = report.emotion.post || pre;
    if (pre && post && pre.id !== post.id) parts.push(REPORT.labels.pre + '「' + pre.name + '」→ ' + REPORT.labels.post + '「' + post.name + '」');
    else if (pre || post) parts.push((post || pre).name);
  } else if (report.journey) {
    parts.push(REPORT.labels.strokes + ' ' + (report.journey.ink ? report.journey.ink.strokes : 0));
  }
  return parts.join(' · ');
}

function histBuildRow(report, storage, ctx, refresh) {
  const item = el('li', { class: 'history-item', style: HIST_STYLES.item, 'data-report-id': report.id || '' });
  const main = el('div', { class: 'history-item-main', style: HIST_STYLES.itemMain });
  main.appendChild(el('p', { class: 'history-item-date', text: histFormatTime(report.generatedAt), style: HIST_STYLES.date }));
  const title = el('p', { class: 'history-item-title', style: HIST_STYLES.title });
  title.appendChild(document.createTextNode((report.title || REPORT.title) + ' · ' + histSummaryLine(report)));
  if (report.safety && report.safety.flag) {
    title.appendChild(el('span', { class: 'history-item-tag', text: AGENT.safetyLabels.watch, style: HIST_STYLES.tag }));
  }
  main.appendChild(title);
  item.appendChild(main);
  const actions = el('div', { class: 'history-item-actions', style: HIST_STYLES.actions });
  const openButton = button(SCREENING_UI.historyOpen, { class: 'history-open' });
  openButton.style.setProperty('min-height', '38px');
  openButton.style.setProperty('padding', '4px 2px');
  openButton.style.setProperty('color', 'var(--text-ink-2, #5c5448)');
  openButton.style.setProperty('font-size', '12px');
  openButton.style.setProperty('letter-spacing', '0.18em');
  openButton.style.setProperty('border-bottom', '1px solid var(--line-ink, rgba(29, 26, 22, 0.14))');
  openButton.addEventListener('click', () => {
    const target = histFindReport(storage, report.id);
    if (target) openReport(ctx, target, {});
  });
  actions.appendChild(openButton);
  const deleteButton = button(SCREENING_UI.historyDelete, { class: 'history-delete' });
  deleteButton.style.setProperty('min-height', '38px');
  deleteButton.style.setProperty('padding', '4px 2px');
  deleteButton.style.setProperty('color', 'var(--text-ink-3, #6f6759)');
  deleteButton.style.setProperty('font-size', '12px');
  deleteButton.style.setProperty('letter-spacing', '0.18em');
  deleteButton.style.setProperty('border-bottom', '1px solid var(--line-ink, rgba(29, 26, 22, 0.14))');
  let armed = false;
  let timer = 0;
  deleteButton.addEventListener('click', () => {
    if (!armed) {
      armed = true;
      deleteButton.textContent = SCREENING_UI.confirmDelete;
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        armed = false;
        deleteButton.textContent = SCREENING_UI.historyDelete;
      }, 3200);
      return;
    }
    clearTimeout(timer);
    deleteReport(storage, report.id);
    histNotify(ctx, SCREENING_UI.deleted);
    refresh();
  });
  actions.appendChild(deleteButton);
  item.appendChild(actions);
  return item;
}

function histSvg(tag, attrs) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  if (attrs) {
    const keys = Object.keys(attrs);
    for (let i = 0; i < keys.length; i += 1) node.setAttribute(keys[i], String(attrs[keys[i]]));
  }
  return node;
}

function histBuildChart(reports) {
  const rows = [];
  for (let i = 0; i < reports.length; i += 1) {
    const report = reports[i];
    if (!report || report.kind !== 'screening' || !report.scales || !report.scales.phq9 || !report.scales.gad7) continue;
    const phq9 = report.scales.phq9.total;
    const gad7 = report.scales.gad7.total;
    if (!Number.isFinite(phq9) || !Number.isFinite(gad7)) continue;
    rows.push({ phq9: phq9, gad7: gad7, generatedAt: report.generatedAt });
  }
  if (!rows.length) return null;
  const recent = rows.slice(0, 12).reverse();
  const width = 640;
  const height = 220;
  const pad = { l: 26, r: 12, t: 16, b: 26 };
  const innerW = width - pad.l - pad.r;
  const innerH = height - pad.t - pad.b;
  const count = recent.length;
  const xOf = (index) => (count <= 1 ? pad.l + innerW / 2 : pad.l + (index / (count - 1)) * innerW);
  const yOf = (value, max) => pad.t + (1 - Math.max(0, Math.min(max, value)) / max) * innerH;

  const svg = histSvg('svg', {
    class: 'history-chart',
    viewBox: '0 0 ' + width + ' ' + height,
    role: 'img',
    'aria-label': SCREENING_UI.historyTrend.replace('{n}', String(count)) + '：' + PHQ9.name + ' / ' + GAD7.name
  });
  svg.style.setProperty('display', 'block');
  svg.style.setProperty('width', '100%');
  svg.style.setProperty('height', 'auto');

  const axisColor = 'rgba(29, 26, 22, 0.18)';
  for (let g = 0; g <= 2; g += 1) {
    const y = pad.t + (g / 2) * innerH;
    svg.appendChild(histSvg('line', { x1: pad.l, y1: y, x2: width - pad.r, y2: y, stroke: axisColor, 'stroke-width': '1' }));
  }

  const series = [
    { key: 'phq9', max: HIST_MAX.phq9, color: HIST_COLORS.phq9, label: PHQ9.name },
    { key: 'gad7', max: HIST_MAX.gad7, color: HIST_COLORS.gad7, label: GAD7.name }
  ];
  for (let s = 0; s < series.length; s += 1) {
    const item = series[s];
    const points = [];
    for (let i = 0; i < recent.length; i += 1) {
      points.push(xOf(i) + ',' + yOf(recent[i][item.key], item.max));
    }
    svg.appendChild(
      histSvg('polyline', {
        points: points.join(' '),
        fill: 'none',
        stroke: item.color,
        'stroke-width': '1.6',
        'stroke-linejoin': 'round',
        'stroke-linecap': 'round'
      })
    );
    for (let i = 0; i < recent.length; i += 1) {
      svg.appendChild(
        histSvg('circle', {
          cx: xOf(i),
          cy: yOf(recent[i][item.key], item.max),
          r: '2.6',
          fill: item.color
        })
      );
    }
  }

  const wrap = el('div', { class: 'history-chart-wrap', style: HIST_STYLES.chartWrap });
  wrap.appendChild(svg);
  const legend = el('div', { class: 'history-legend', style: HIST_STYLES.legend });
  for (let s = 0; s < series.length; s += 1) {
    const item = series[s];
    const dot = el('span', { class: 'history-legend-dot', style: HIST_STYLES.legendDot });
    dot.style.setProperty('background', item.color);
    legend.appendChild(el('span', { class: 'history-legend-item', style: HIST_STYLES.legendItem }, [dot, el('span', { text: item.label })]));
  }
  wrap.appendChild(legend);
  wrap.appendChild(el('p', { class: 'history-trend-note', text: SCREENING_UI.trendNote, style: HIST_STYLES.note }));
  return wrap;
}

function histBuildSection(title, storage, ctx, reports, refresh, extraNode) {
  const section = el('section', { class: 'history-section', style: HIST_STYLES.section });
  const head = el('div', { class: 'history-section-head', style: HIST_STYLES.sectionHead }, [
    el('h3', { class: 'history-section-title', text: title, style: HIST_STYLES.sectionTitle })
  ]);
  section.appendChild(head);
  if (reports && reports.length) {
    const list = el('ul', { class: 'history-list', style: HIST_STYLES.list });
    for (let i = 0; i < reports.length; i += 1) list.appendChild(histBuildRow(reports[i], storage, ctx, refresh));
    section.appendChild(list);
  } else {
    section.appendChild(el('p', { class: 'history-empty', text: SCREENING_UI.historyEmpty, style: HIST_STYLES.empty }));
  }
  if (extraNode) section.appendChild(extraNode);
  return section;
}

function histCloudRow(item, ctx) {
  const report = item || {};
  const row = el('li', { class: 'history-item history-item--cloud', style: HIST_STYLES.item, 'data-report-id': report.id || '' });
  const main = el('div', { class: 'history-item-main', style: HIST_STYLES.itemMain });
  main.appendChild(el('p', { class: 'history-item-date', text: histFormatTime(report.generatedAt), style: HIST_STYLES.date }));
  const parts = [];
  if (report.title) parts.push(report.title);
  if (Number.isFinite(report.phq9)) parts.push(PHQ9.name + ' ' + report.phq9);
  if (Number.isFinite(report.gad7)) parts.push(GAD7.name + ' ' + report.gad7);
  const title = el('p', { class: 'history-item-title', style: HIST_STYLES.title });
  title.appendChild(document.createTextNode(parts.join(' · ')));
  if (report.safety) title.appendChild(el('span', { class: 'history-item-tag', text: AGENT.safetyLabels.watch, style: HIST_STYLES.tag }));
  main.appendChild(title);
  row.appendChild(main);
  const actions = el('div', { class: 'history-item-actions', style: HIST_STYLES.actions });
  const openButton = button(SCREENING_UI.historyOpen, { class: 'history-open' });
  openButton.style.setProperty('min-height', '38px');
  openButton.style.setProperty('padding', '4px 2px');
  openButton.style.setProperty('color', 'var(--text-ink-2, #5c5448)');
  openButton.style.setProperty('font-size', '12px');
  openButton.style.setProperty('letter-spacing', '0.18em');
  openButton.style.setProperty('border-bottom', '1px solid var(--line-ink, rgba(29, 26, 22, 0.14))');
  openButton.addEventListener('click', () => {
    if (!ctx || typeof ctx.getServerReport !== 'function' || !report.id) return;
    const task = ctx.getServerReport(report.id);
    if (task && typeof task.then === 'function') {
      task.then(
        (loaded) => {
          if (loaded) openReport(ctx, loaded, {});
        },
        () => {}
      );
    }
  });
  actions.appendChild(openButton);
  row.appendChild(actions);
  return row;
}

function histBuildCloudSection(ctx, onCleared) {
  const section = el('section', { class: 'history-section history-section--cloud', style: HIST_STYLES.section });
  const head = el('div', { class: 'history-section-head', style: HIST_STYLES.sectionHead }, [
    el('h3', { class: 'history-section-title', text: SCREENING_UI.historyCloud, style: HIST_STYLES.sectionTitle })
  ]);
  section.appendChild(head);
  const list = el('ul', { class: 'history-list history-list--cloud', style: HIST_STYLES.list });
  section.appendChild(list);
  const status = el('p', { class: 'history-cloud-status', text: '', style: HIST_STYLES.note });
  section.appendChild(status);
  const canDelete = typeof ctx.deleteServerData === 'function';
  if (canDelete) {
    const deleteButton = button(SCREENING_UI.historyCloudDelete, { class: 'btn btn--text history-cloud-delete' });
    let armed = false;
    let timer = 0;
    deleteButton.addEventListener('click', () => {
      if (!armed) {
        armed = true;
        deleteButton.textContent = SCREENING_UI.confirmDelete;
        clearTimeout(timer);
        timer = window.setTimeout(() => {
          armed = false;
          deleteButton.textContent = SCREENING_UI.historyCloudDelete;
        }, 3200);
        return;
      }
      clearTimeout(timer);
      armed = false;
      deleteButton.textContent = SCREENING_UI.historyCloudDelete;
      const task = ctx.deleteServerData();
      if (task && typeof task.then === 'function') {
        task.then(
          () => {
            clearNode(list);
            status.textContent = SCREENING_UI.historyCloudDeleted;
            histNotify(ctx, SCREENING_UI.historyCloudDeleted);
            if (typeof onCleared === 'function') onCleared();
          },
          () => {
            status.textContent = SCREENING_UI.historyCloudMissing;
          }
        );
      }
    });
    section.appendChild(deleteButton);
  }
  let task = null;
  if (typeof ctx.listServerReports === 'function') {
    try {
      task = ctx.listServerReports(20);
    } catch (err) {
      task = null;
    }
  }
  if (task && typeof task.then === 'function') {
    task.then(
      (items) => {
        clearNode(list);
        if (Array.isArray(items) && items.length) {
          for (let i = 0; i < items.length; i += 1) list.appendChild(histCloudRow(items[i], ctx));
        } else {
          status.textContent = SCREENING_UI.historyEmpty;
        }
      },
      () => {
        status.textContent = SCREENING_UI.historyCloudMissing;
      }
    );
  } else {
    status.textContent = SCREENING_UI.historyCloudMissing;
  }
  return section;
}

export function openHistory(ctx) {
  if (typeof document === 'undefined') return null;
  const storage = histStorage(ctx);
  const panel = el('div', { class: 'overlay-panel history-panel', style: { background: 'var(--surface-paper, #f7f2e7)', color: 'var(--text-ink, #1d1a16)', 'box-shadow': '0 24px 70px -48px rgba(29, 26, 22, 0.45)' } });
  const head = el('header', { class: 'overlay-head history-head' }, [
    el('div', { class: 'overlay-titles' }, [
      el('h2', { class: 'overlay-title', text: SCREENING_UI.history })
    ])
  ]);
  const closeButton = button(CONTENT.ui.close, { class: 'overlay-close history-close', ariaLabel: CONTENT.ui.close });
  head.appendChild(closeButton);
  panel.appendChild(head);
  const body = el('div', { class: 'overlay-body history-body' });
  panel.appendChild(body);

  const render = () => {
    clearNode(body);
    const localReports = loadReports(storage);
    const chart = histBuildChart(localReports);
    if (chart) {
      const chartSection = el('section', { class: 'history-section history-section--trend', style: HIST_STYLES.section });
      chartSection.appendChild(el('p', { class: 'history-kicker', text: SCREENING_UI.historyTrend.replace('{n}', String(Math.min(12, localReports.filter((item) => item.kind === 'screening').length))), style: HIST_STYLES.kicker }));
      chartSection.appendChild(chart);
      body.appendChild(chartSection);
    }
    body.appendChild(histBuildSection(SCREENING_UI.historyLocal, storage, ctx, localReports, render, null));
    if (histMode(ctx) === 'server') {
      body.appendChild(histBuildCloudSection(ctx, render));
    }
  };
  render();
  const wrapper = openOverlay(panel, { label: SCREENING_UI.history });
  if (!wrapper) return null;
  closeButton.addEventListener('click', () => closeOverlay(wrapper));
  histTheme(wrapper);
  return wrapper;
}