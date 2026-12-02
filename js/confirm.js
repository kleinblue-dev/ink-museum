// confirm.js — 删除确认浮层（R-06）
// 可叠在设置/记录浮层之上；Esc 与遮罩点击沿用 ui.js 的顶层浮层规则。
import { CONTENT } from '../content/content.js';
import { button, closeOverlay, el, openOverlay } from './ui.js';
import { dexCountsLine } from './data-export.js';

/** 轻量主题：沿用调用方传入的主题函数，保证纸色/朱砂一致 */
export function confirmTheme(wrapper) {
  if (!wrapper || wrapper.dataset.cfmThemed === '1') return;
  wrapper.dataset.cfmThemed = '1';
  wrapper.style.setProperty('--surface-paper', 'var(--surface-paper, #f7f2e7)');
}

/**
 * 打开删除确认浮层。
 * @param {{title?:string, lead?:string, counts?:object|null, body?:string,
 *          confirmLabel?:string, cancelLabel?:string, retryLabel?:string,
 *          onConfirm?:Function, failedTemplate?:string, onDone?:Function, theme?:Function}} options
 */
export function openConfirmDialog(options = {}) {
  if (typeof document === 'undefined') return null;
  const settings = CONTENT.settings || {};
  const ui = CONTENT.ui || {};
  const opts = options || {};
  const onConfirm = typeof opts.onConfirm === 'function' ? opts.onConfirm : async () => ({ ok: false });
  const onDone = typeof opts.onDone === 'function' ? opts.onDone : () => {};
  const failedTemplate = opts.failedTemplate || settings.cloudDeleteFailed || '';

  const panel = el('div', { class: 'overlay-panel confirm-panel' }, [
    el('h2', { class: 'confirm-title', text: opts.title || settings.confirmCloudTitle || '' }),
    el('p', { class: 'confirm-lead', text: opts.lead || settings.confirmCloudLead || '' })
  ]);
  if (opts.counts) panel.appendChild(el('p', { class: 'confirm-counts', 'data-counts': 'true', text: dexCountsLine(opts.counts) }));
  panel.appendChild(el('p', { class: 'confirm-body', text: opts.body || settings.confirmCloudBody || '' }));
  const errorNode = el('p', { class: 'confirm-error', role: 'alert' });
  errorNode.hidden = true;
  panel.appendChild(errorNode);

  const cancelButton = button(opts.cancelLabel || ui.cancel || '取消', { class: 'btn confirm-cancel' });
  const okButton = button(opts.confirmLabel || settings.confirmDelete || '', { class: 'btn btn--primary confirm-ok' });
  const actions = el('div', { class: 'confirm-actions' }, [cancelButton, okButton]);
  panel.appendChild(actions);

  const wrapper = openOverlay(panel, { label: opts.title || settings.confirmCloudTitle || '' });
  if (!wrapper) return null;
  if (typeof opts.theme === 'function') opts.theme(wrapper);
  else confirmTheme(wrapper);

  const cancel = () => closeOverlay(wrapper);
  cancelButton.addEventListener('click', cancel);
  wrapper.addEventListener('click', (event) => {
    if (event.target === wrapper) cancel();
  });

  let busy = false;
  okButton.addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    okButton.disabled = true;
    okButton.setAttribute('aria-busy', 'true');
    errorNode.hidden = true;
    let result = null;
    try {
      result = await onConfirm();
    } catch (err) {
      result = { ok: false, error: { status: 0, code: 'network', rid: null } };
    }
    busy = false;
    if (result && result.ok === true) {
      closeOverlay(wrapper);
      onDone(result);
      return;
    }
    const error = result && result.error ? result.error : {};
    const rid = error.rid || '';
    errorNode.textContent = failedTemplate.replace('{rid}', String(rid));
    errorNode.hidden = false;
    okButton.textContent = opts.retryLabel || ui.retry || '';
    okButton.disabled = false;
    okButton.removeAttribute('aria-busy');
  });

  return wrapper;
}
