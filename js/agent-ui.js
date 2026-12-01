/**
 * 墨馆 v2 · 墨侍抽屉（js/agent-ui.js）
 * ===========================================================================
 * 契约：docs/V2_SPEC.md §2.7 / §5 / §12 —— **只导出 openAgent(ctx)**，由 core 静态 import。
 *
 * 功能：桌面右侧 360px / 移动底部全宽的抽屉；
 *   消息气泡（用户右、墨侍左）、3 个快捷句、输入 ≤500 字、发送中状态；
 *   危机输入 → 固定安全回复 + 资源卡（12356 / 120 / 110，可点击拨号）；
 *   「清空对话」、隐私提示（对话只留本机）、首次回复含「我是程序不是医生」；
 *   a11y：role=dialog/aria-modal、aria-live 日志、Esc 关闭、焦点进入与归还、Tab 圈定；
 *   prefers-reduced-motion 下无过渡。
 *
 * 存储：js/agent/client.js 管理 localStorage['ink-museum.agent.v1']（≤40 条，可清空）；
 * 本文件不直接碰存储。
 *
 * standalone 约束：本模块会被拼进同一作用域，所有顶层本地名统一 agentUi / AGENT_UI_
 * 前缀，避免和 ui.js 的 el/qs 等冲突；对外只保留 openAgent 一个具名导出。
 */
import { AGENT } from '../content/agent.js';
import { SAFETY } from '../content/safety.js';
import { createAgentClient } from './agent/client.js';

var AGENT_UI_ROOT_ID = 'agent-root';
var AGENT_UI_STYLE_ID = 'agent-ui-styles';
var AGENT_UI_MAX_INPUT = 500;
var agentUiActive = null;

function agentUiHasDom(){
  return typeof document !== 'undefined' && document && document.body;
}

function agentUiEl(tag, attrs, children){
  var node = document.createElement(tag);
  var keys = Object.keys(attrs || {});
  for (var i = 0; i < keys.length; i += 1){
    var key = keys[i];
    var value = attrs[key];
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'dataset'){
      var names = Object.keys(value);
      for (var j = 0; j < names.length; j += 1) node.dataset[names[j]] = value[names[j]];
    } else if (key.slice(0, 2) === 'on' && typeof value === 'function'){
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else node.setAttribute(key, value === true ? '' : String(value));
  }
  var list = Array.isArray(children) ? children : (children === null || children === undefined ? [] : [children]);
  for (var k = 0; k < list.length; k += 1){
    var child = list[k];
    if (child === null || child === undefined || child === false) continue;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

function agentUiInjectStyles(){
  if (document.getElementById(AGENT_UI_STYLE_ID)) return;
  var css = [
    '#agent-root{position:fixed;inset:0;z-index:96;pointer-events:auto;color-scheme:light;',
    '--agent-paper:#f7f2e7;--agent-paper-2:#f1e9d9;--agent-card:#fffdf8;',
    '--agent-ink:#24201a;--agent-ink-2:#3f382e;--agent-muted:#5f5748;',
    '--agent-line:rgba(36,32,26,.16);--agent-line-strong:#b9ab93;',
    '--agent-seal:#8f3427;--agent-seal-hover:#7c2c21;--agent-seal-tint:rgba(143,52,39,.10);',
    '--agent-paper-on-seal:#fbf6ea;}',
    '#agent-root .agent-scrim{position:absolute;inset:0;background:rgba(20,17,13,.34);opacity:0;transition:opacity .28s var(--ease-out, ease-out);}',
    '#agent-root.is-open .agent-scrim{opacity:1;}',
    '#agent-root .agent-drawer{position:absolute;top:0;right:0;bottom:0;width:min(360px,100vw);',
    'display:flex;flex-direction:column;gap:10px;padding:18px 18px calc(16px + env(safe-area-inset-bottom,0px));',
    'background:linear-gradient(180deg,var(--agent-card) 0%,var(--agent-paper) 58%,var(--agent-paper-2) 100%);',
    'color:var(--agent-ink);border-left:1px solid var(--agent-line-strong);',
    'box-shadow:-20px 0 60px rgba(20,17,13,.26);font-family:var(--serif,"Songti SC",serif);',
    'transform:translateX(14px);opacity:0;',
    'transition:transform .3s var(--ease-out, ease-out),opacity .3s var(--ease-out, ease-out);outline:none;}',
    '#agent-root.is-open .agent-drawer{transform:none;opacity:1;}',
    '#agent-root .agent-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;}',
    '#agent-root .agent-title{margin:0;font-size:17px;font-weight:500;letter-spacing:.24em;color:var(--agent-ink);}',
    '#agent-root .agent-role{margin:2px 0 0;font-size:11px;letter-spacing:.14em;color:var(--agent-muted);}',
    '#agent-root .agent-boundary{margin:6px 0 0;font-size:12px;line-height:1.6;color:var(--agent-ink-2);}',
    '#agent-root .agent-close{flex:none;background:var(--agent-card);color:var(--agent-ink-2);',
    'border:1px solid var(--agent-line-strong);border-radius:2px;padding:5px 11px;',
    'font:inherit;font-size:12px;letter-spacing:.08em;cursor:pointer;transition:border-color .15s,color .15s,background .15s;}',
    '#agent-root .agent-close:hover{border-color:var(--agent-seal);color:var(--agent-seal);background:var(--agent-seal-tint);}',
    '#agent-root .agent-log{flex:1;min-height:90px;overflow-y:auto;display:flex;flex-direction:column;gap:9px;',
    'padding:8px 2px 2px;scroll-behavior:smooth;}',
    '#agent-root .agent-log::-webkit-scrollbar{width:8px;}',
    '#agent-root .agent-log::-webkit-scrollbar-thumb{background:rgba(36,32,26,.22);border-radius:4px;}',
    '#agent-root .agent-msg{margin:0;max-width:88%;padding:8px 12px;border-radius:3px;font-size:14px;line-height:1.75;',
    'white-space:pre-wrap;word-break:break-word;}',
    '#agent-root .agent-msg.is-bot{align-self:flex-start;background:var(--agent-card);color:var(--agent-ink);',
    'border:1px solid rgba(36,32,26,.10);box-shadow:0 1px 0 rgba(36,32,26,.04);}',
    '#agent-root .agent-msg.is-user{align-self:flex-end;background:var(--agent-seal);color:var(--agent-paper-on-seal);',
    'border:1px solid var(--agent-seal-hover);}',
    '#agent-root .agent-msg.is-thinking{align-self:flex-start;background:transparent;border:0;box-shadow:none;',
    'color:var(--agent-muted);font-size:12px;letter-spacing:.12em;}',
    '#agent-root .agent-note-line{margin:0;align-self:flex-start;font-size:11px;line-height:1.6;',
    'color:var(--agent-muted);letter-spacing:.06em;}',
    '#agent-root .agent-crisis{margin:2px 0 0;padding:10px 12px;border-radius:2px;',
    'background:var(--agent-seal-tint);border:1px solid rgba(143,52,39,.34);border-left:3px solid var(--agent-seal);}',
    '#agent-root .agent-crisis[hidden]{display:none;}',
    '#agent-root .agent-crisis h3{margin:0 0 4px;font-size:13px;letter-spacing:.1em;color:var(--agent-seal);}',
    '#agent-root .agent-crisis p{margin:0 0 5px;font-size:12px;line-height:1.7;color:var(--agent-ink-2);}',
    '#agent-root .agent-crisis ul{margin:6px 0 0;padding:0;list-style:none;display:flex;flex-wrap:wrap;gap:6px;}',
    '#agent-root .agent-crisis a{display:inline-block;padding:5px 10px;border:1px solid var(--agent-seal);border-radius:2px;',
    'background:var(--agent-card);color:var(--agent-seal);text-decoration:none;font-size:12px;font-weight:500;letter-spacing:.06em;}',
    '#agent-root .agent-crisis a:hover{background:var(--agent-seal-tint);}',
    '#agent-root .agent-quick{display:flex;flex-wrap:wrap;gap:6px;}',
    '#agent-root .agent-quick button{flex:1 1 auto;background:var(--agent-card);color:var(--agent-ink-2);',
    'border:1px solid var(--agent-line-strong);border-radius:2px;padding:6px 8px;font:inherit;font-size:12px;',
    'line-height:1.4;cursor:pointer;letter-spacing:.02em;transition:border-color .15s,color .15s,background .15s;}',
    '#agent-root .agent-quick button:hover{border-color:var(--agent-seal);color:var(--agent-seal);background:var(--agent-seal-tint);}',
    '#agent-root .agent-form{display:flex;gap:8px;align-items:flex-end;}',
    '#agent-root .agent-form textarea{flex:1;min-height:38px;max-height:112px;resize:none;padding:8px 10px;border-radius:2px;',
    'border:1px solid var(--agent-line-strong);background:var(--agent-card);color:var(--agent-ink);',
    'font:inherit;font-size:14px;line-height:1.6;}',
    '#agent-root .agent-form textarea::placeholder{color:#6b6357;opacity:1;}',
    '#agent-root .agent-form textarea:focus{outline:2px solid rgba(143,52,39,.35);outline-offset:1px;border-color:var(--agent-seal);}',
    '#agent-root .agent-form button{flex:none;padding:9px 16px;border-radius:2px;border:1px solid var(--agent-seal);',
    'background:var(--agent-seal);color:var(--agent-paper-on-seal);font:inherit;font-size:13px;',
    'letter-spacing:.1em;cursor:pointer;transition:background .15s;}',
    '#agent-root .agent-form button:hover{background:var(--agent-seal-hover);}',
    '#agent-root .agent-form button:disabled{opacity:.5;cursor:default;}',
    '#agent-root .agent-counter{min-height:12px;font-size:11px;line-height:1.4;color:var(--agent-muted);text-align:right;}',
    '#agent-root .agent-foot{display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:11px;line-height:1.6;',
    'color:var(--agent-muted);}',
    '#agent-root .agent-foot button{background:transparent;border:0;color:var(--agent-seal);font:inherit;font-size:11px;',
    'text-decoration:underline;cursor:pointer;padding:2px;}',
    '#agent-root .agent-foot button:hover{color:var(--agent-seal-hover);}',
    '#agent-root .agent-mode{font-size:11px;letter-spacing:.04em;color:var(--agent-muted);}',
    '#agent-root :focus-visible{outline:2px solid var(--agent-seal);outline-offset:2px;}',
    '@media (max-width:720px){#agent-root .agent-drawer{top:auto;left:0;right:0;width:100%;height:min(82vh,640px);',
    'border-left:0;border-top:1px solid var(--agent-line-strong);border-radius:12px 12px 0 0;',
    'box-shadow:0 -18px 50px rgba(20,17,13,.22);transform:translateY(18px);}',
    '#agent-root.is-open .agent-drawer{transform:none;}}',
    '@media (prefers-reduced-motion: reduce){#agent-root .agent-scrim,#agent-root .agent-drawer{transition:none;}}'
  ].join('');
  document.head.appendChild(agentUiEl('style', { id: AGENT_UI_STYLE_ID, text: css }));
}

/* 从 ctx / localStorage 里找 clientId（server 模式给 X-Client-Id 用；拿不到就不带） */
function agentUiClientId(ctx){
  if (ctx && ctx.session && typeof ctx.session.clientId === 'string' && /^im_[a-z0-9]{8,32}$/.test(ctx.session.clientId)){
    return ctx.session.clientId;
  }
  try {
    if (typeof localStorage !== 'undefined'){
      var raw = localStorage.getItem('ink-museum.session.v1');
      if (raw){
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed.clientId === 'string' && /^im_[a-z0-9]{8,32}$/.test(parsed.clientId)) return parsed.clientId;
      }
    }
  } catch (err) { /* ignore */ }
  return '';
}

function agentUiModeOf(ctx){
  try {
    if (ctx && typeof ctx.mode === 'function'){
      var value = ctx.mode();
      return value === 'server' ? 'server' : 'local';
    }
    if (ctx && ctx.mode === 'server') return 'server';
  } catch (err) { /* ignore */ }
  return 'local';
}

function agentUiStorageOf(ctx){
  if (ctx && ctx.storage && typeof ctx.storage.getItem === 'function') return ctx.storage;
  try { if (typeof localStorage !== 'undefined') return localStorage; } catch (err) { /* ignore */ }
  return null;
}

function agentUiContextOf(ctx){
  var out = {};
  try {
    if (typeof document !== 'undefined' && document.body && document.body.dataset && document.body.dataset.step){
      out.step = document.body.dataset.step;
    }
  } catch (err) { /* ignore */ }
  if (ctx && ctx.session && typeof ctx.session === 'object'){
    var session = ctx.session;
    var emo = session.emotionPre || session.emotionPost || null;
    if (emo){
      if (typeof emo === 'string') out.emotion = emo;
      else if (typeof emo.name === 'string') out.emotion = emo.name;
    }
    if (typeof session.reportId === 'string') out.reportId = session.reportId;
  }
  try {
    if (ctx && typeof ctx.getAgentContext === 'function'){
      var extra = ctx.getAgentContext();
      if (extra && typeof extra === 'object'){
        var keys = ['step', 'emotion', 'reportId', 'item9'];
        for (var i = 0; i < keys.length; i += 1){
          if (extra[keys[i]] !== undefined) out[keys[i]] = extra[keys[i]];
        }
      }
    }
  } catch (err) { /* ignore */ }
  return out;
}
function agentUiCrisisCard(){
  var list = agentUiEl('ul');
  for (var i = 0; i < SAFETY.resources.length; i += 1){
    var res = SAFETY.resources[i];
    list.appendChild(agentUiEl('li', {}, [
      agentUiEl('a', { href: 'tel:' + res.value, 'aria-label': res.label + ' ' + res.value },
        [res.label + ' ' + res.value])
    ]));
  }
  var box = agentUiEl('section', { class: 'agent-crisis', 'aria-label': SAFETY.crisis.headline, hidden: true }, [
    agentUiEl('h3', { text: SAFETY.crisis.headline }),
    agentUiEl('p', { text: SAFETY.crisis.body[0] || '' }),
    agentUiEl('p', { text: SAFETY.crisis.body[2] || SAFETY.crisis.body[1] || '' }),
    list,
    agentUiEl('p', { text: SAFETY.crisis.note || '' })
  ]);
  return box;
}

function agentUiBtn(text, attrs){
  var opts = attrs || {};
  opts.type = 'button';
  var node = agentUiEl('button', opts, [text]);
  return node;
}

function agentUiBuild(ctx){
  agentUiInjectStyles();

  var mode = agentUiModeOf(ctx);
  var storage = agentUiStorageOf(ctx);
  var client = createAgentClient({
    mode: mode,
    endpoint: ctx.endpoint || undefined,
    storage: storage,
    clientId: agentUiClientId(ctx) || undefined
  });

  var state = { messages: [], busy: false, closed: false, replied: 0 };

  var log = agentUiEl('div', {
    class: 'agent-log',
    role: 'log',
    'aria-live': 'polite',
    'aria-relevant': 'additions',
    'aria-label': AGENT.name,
    tabindex: '0'
  });
  var crisisCard = agentUiCrisisCard();

  var quickBox = agentUiEl('div', { class: 'agent-quick', role: 'group', 'aria-label': AGENT.ui.title });
  var quickButtons = [];
  for (var q = 0; q < AGENT.quickPrompts.length && q < 3; q += 1){
    (function(promptText){
      var btn = agentUiBtn(promptText, { class: 'agent-quick-btn' });
      btn.addEventListener('click', function(){
        textarea.value = promptText;
        agentUiSyncCounter();
        submit();
      });
      quickButtons.push(btn);
      quickBox.appendChild(btn);
    })(AGENT.quickPrompts[q]);
  }

  var textarea = agentUiEl('textarea', {
    rows: '1',
    maxlength: String(AGENT_UI_MAX_INPUT),
    placeholder: AGENT.ui.placeholder,
    'aria-label': AGENT.ui.placeholder,
    enterkeyhint: 'send'
  });
  var sendBtn = agentUiEl('button', { type: 'submit', text: AGENT.ui.send, 'aria-label': AGENT.ui.send });
  var form = agentUiEl('form', { class: 'agent-form' }, [textarea, sendBtn]);
  var counter = agentUiEl('span', { class: 'agent-counter', 'aria-hidden': 'true' });
  var modeLine = agentUiEl('span', { class: 'agent-mode', text: mode === 'server' ? AGENT.ui.online : AGENT.ui.offline });
  var clearBtn = agentUiBtn(AGENT.ui.clear, { class: 'agent-clear' });
  var foot = agentUiEl('div', { class: 'agent-foot' }, [
    agentUiEl('span', { class: 'agent-privacy', text: AGENT.ui.privacy }),
    clearBtn
  ]);
  var closeBtn = agentUiEl('button', {
    class: 'agent-close',
    type: 'button',
    'aria-label': AGENT.ui.close,
    text: AGENT.ui.close
  });
  var head = agentUiEl('header', { class: 'agent-head' }, [
    agentUiEl('div', {}, [
      agentUiEl('h2', { class: 'agent-title', id: 'agent-dialog-title', text: AGENT.name }),
      agentUiEl('p', { class: 'agent-role', text: AGENT.role }),
      agentUiEl('p', { class: 'agent-boundary', text: AGENT.disclaimer })
    ]),
    closeBtn
  ]);
  var drawer = agentUiEl('aside', {
    class: 'agent-drawer',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-labelledby': 'agent-dialog-title',
    tabindex: '-1'
  }, [head, log, crisisCard, quickBox, form, counter, foot, modeLine]);
  var scrim = agentUiEl('div', { class: 'agent-scrim' });
  var root = agentUiEl('div', { id: AGENT_UI_ROOT_ID, class: 'agent-root' }, [scrim, drawer]);

  function agentUiSyncCounter(){
    var used = Array.from(textarea.value || '').length;
    counter.textContent = used > 400 ? used + ' / ' + AGENT_UI_MAX_INPUT : '';
  }

  function agentUiBubble(role, text, extraClass){
    var node = agentUiEl('p', {
      class: 'agent-msg ' + (role === 'user' ? 'is-user' : 'is-bot') + (extraClass ? ' ' + extraClass : ''),
      text: text
    });
    log.appendChild(node);
    log.scrollTop = log.scrollHeight;
    return node;
  }

  function agentUiNote(text){
    if (!text) return;
    var node = agentUiEl('p', { class: 'agent-note-line', text: text });
    log.appendChild(node);
    log.scrollTop = log.scrollHeight;
  }

  function agentUiSetBusy(busy){
    state.busy = busy;
    sendBtn.disabled = busy;
    for (var i = 0; i < quickButtons.length; i += 1) quickButtons[i].disabled = busy;
    textarea.disabled = busy;
  }

  function agentUiShowCrisis(){
    crisisCard.hidden = false;
    if (crisisCard.scrollIntoView){
      try { crisisCard.scrollIntoView({ block: 'nearest' }); } catch (err) { /* ignore */ }
    }
  }

  function agentUiAppendReply(reply, safety, replyMode){
    agentUiBubble('assistant', reply);
    state.messages.push({ role: 'assistant', content: reply });
    state.replied += 1;
    if (safety && safety.level === 'high'){
      agentUiShowCrisis();
      agentUiNote(AGENT.safetyLabels.high);
    } else if (safety && safety.level === 'watch'){
      agentUiNote(AGENT.safetyLabels.watch);
    }
    if (replyMode === 'llm') modeLine.textContent = AGENT.ui.online;
    else if (replyMode === 'scripted-fallback') modeLine.textContent = AGENT.ui.error;
    else modeLine.textContent = AGENT.ui.offline;
    if (ctx && typeof ctx.announce === 'function'){
      try { ctx.announce(reply); } catch (err) { /* ignore */ }
    }
  }

  function submit(){
    if (state.busy || state.closed) return;
    var text = String(textarea.value || '').trim();
    if (!text) { textarea.focus(); return; }
    if (Array.from(text).length > AGENT_UI_MAX_INPUT){
      text = Array.from(text).slice(0, AGENT_UI_MAX_INPUT).join('');
    }
    textarea.value = '';
    agentUiSyncCounter();
    agentUiBubble('user', text);
    state.messages.push({ role: 'user', content: text });
    var thinking = agentUiBubble('assistant', AGENT.ui.thinking, 'is-thinking');
    agentUiSetBusy(true);
    var context = agentUiContextOf(ctx);
    Promise.resolve()
      .then(function(){ return client.send(state.messages.slice(), context); })
      .then(function(result){
        if (thinking.parentNode) thinking.parentNode.removeChild(thinking);
        if (state.closed || !result) return;
        agentUiAppendReply(result.reply, result.safety, result.mode);
        agentUiSetBusy(false);
        textarea.focus();
      })
      .catch(function(){
        if (thinking.parentNode) thinking.parentNode.removeChild(thinking);
        if (state.closed) return;
        agentUiBubble('assistant', AGENT.ui.error);
        agentUiSetBusy(false);
        textarea.focus();
      });
  }

  function clearConversation(){
    try { client.clear(); } catch (err) { /* ignore */ }
    state.messages = [];
    state.replied = 0;
    while (log.firstChild) log.removeChild(log.firstChild);
    crisisCard.hidden = true;
    agentUiBubble('assistant', client.greeting(false));
    modeLine.textContent = mode === 'server' ? AGENT.ui.online : AGENT.ui.offline;
    textarea.focus();
  }

  function onKeydown(event){
    if (event.key === 'Escape'){
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== 'Tab') return;
    var focusables = drawer.querySelectorAll('button:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])');
    if (!focusables.length) return;
    var first = focusables[0];
    var last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first){ event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last){ event.preventDefault(); first.focus(); }
  }

  var previousFocus = document.activeElement;
  function close(){
    if (state.closed) return;
    state.closed = true;
    document.removeEventListener('keydown', onKeydown, true);
    root.classList.remove('is-open');
    var finish = function(){
      if (root.parentNode) root.parentNode.removeChild(root);
      agentUiActive = null;
      if (previousFocus && previousFocus.focus){
        try { previousFocus.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
      }
      if (ctx && typeof ctx.onClose === 'function'){
        try { ctx.onClose(); } catch (err) { /* ignore */ }
      }
      /* 关闭时顺手清掉 #agent 深链，避免刷新又弹出来（core 的叠层路由约定） */
      try {
        if (typeof location !== 'undefined' && location.hash === '#agent' && window.history && window.history.replaceState){
          window.history.replaceState(null, '', location.pathname + location.search);
        }
      } catch (err) { /* ignore */ }
    };
    var reduce = false;
    try { reduce = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (err) { reduce = false; }
    setTimeout(finish, reduce ? 0 : 240);
  }

  form.addEventListener('submit', function(event){
    event.preventDefault();
    submit();
  });
  textarea.addEventListener('input', agentUiSyncCounter);
  textarea.addEventListener('keydown', function(event){
    if (event.key === 'Enter' && !event.shiftKey){
      event.preventDefault();
      submit();
    }
  });
  clearBtn.addEventListener('click', clearConversation);
  closeBtn.addEventListener('click', close);
  scrim.addEventListener('click', close);
  document.addEventListener('keydown', onKeydown, true);

  /* 初次打开：有本机历史就恢复，没有就显示开场白（含「程序/不是医生」） */
  var history = [];
  try { history = client.history(); } catch (err) { history = []; }
  if (history.length){
    for (var h = 0; h < history.length; h += 1){
      agentUiBubble(history[h].role === 'user' ? 'user' : 'assistant', history[h].content);
      state.messages.push({ role: history[h].role, content: history[h].content });
      if (history[h].role === 'assistant') state.replied += 1;
    }
  } else {
    agentUiBubble('assistant', client.greeting(false));
  }

  var host = document.getElementById('layers') || document.body;
  host.appendChild(root);
  if (root.offsetWidth >= 0){
    requestAnimationFrame(function(){
      root.classList.add('is-open');
      try { textarea.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
    });
  }
  if (ctx && typeof ctx.onOpen === 'function'){
    try { ctx.onOpen(); } catch (err) { /* ignore */ }
  }

  var handle = {
    el: root,
    drawer: drawer,
    client: client,
    close: close,
    clear: clearConversation,
    send: function(text){
      textarea.value = String(text || '');
      submit();
    },
    messages: function(){ return state.messages.slice(); },
    isBusy: function(){ return state.busy; }
  };
  return handle;
}

/**
 * 打开墨侍抽屉。已经打开时只把焦点移回去，不重复创建。
 * @param {{mode?:Function|'server'|'local', endpoint?:string, storage?:any,
 *          session?:object, getAgentContext?:Function,
 *          onOpen?:Function, onClose?:Function, announce?:Function}} [ctx]
 * @returns {null | {el:Element, drawer:Element, client:object, close:Function,
 *                   clear:Function, send:Function, messages:Function, isBusy:Function}}
 */
export function openAgent(ctx){
  if (!agentUiHasDom()) return null;
  if (agentUiActive && agentUiActive.el && agentUiActive.el.parentNode){
    try { agentUiActive.drawer.focus(); } catch (err) { /* ignore */ }
    return agentUiActive;
  }
  agentUiActive = agentUiBuild(ctx || {});
  return agentUiActive;
}