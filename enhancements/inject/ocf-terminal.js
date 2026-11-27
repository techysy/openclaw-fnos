/*
 * openclaw-fnos: in-panel terminal drawer.
 *
 * Injected into the official panel UI via a <script> tag in index.html, so
 * no React bundle surgery is needed. Talks to POST /api/terminal/exec,
 * which only accepts `openclaw ...` argv (no shell).
 */
(function () {
  'use strict';

  var API = '/app/openclaw-fnos/api/terminal/exec';

  var style = document.createElement('style');
  style.textContent = [
    '.ocf-fab{position:fixed;right:18px;bottom:18px;z-index:9000;padding:8px 16px;border-radius:999px;',
    'border:1px solid rgba(0,0,0,.14);background:#fff;color:#333;font:13px/1.4 system-ui,sans-serif;cursor:pointer;',
    'box-shadow:0 4px 16px rgba(0,0,0,.18)}',
    '.ocf-fab:hover{filter:brightness(.96)}',
    '@media (prefers-color-scheme:dark){.ocf-fab{background:#232324;color:#e6e6e9;border-color:rgba(255,255,255,.16)}}',
    '.ocf-drawer{position:fixed;top:0;right:0;height:100vh;width:min(520px,100vw);z-index:9100;display:none;',
    'flex-direction:column;background:#fff;border-left:1px solid rgba(0,0,0,.1);box-shadow:-8px 0 32px rgba(0,0,0,.16);',
    'font:13px/1.5 system-ui,sans-serif}',
    '.ocf-drawer.open{display:flex}',
    '@media (prefers-color-scheme:dark){.ocf-drawer{background:#17171a;color:#e6e6e9;border-left-color:rgba(255,255,255,.12)}}',
    '.ocf-dhead{display:flex;align-items:center;gap:8px;padding:12px 16px;border-bottom:1px solid rgba(0,0,0,.08)}',
    '@media (prefers-color-scheme:dark){.ocf-dhead{border-bottom-color:rgba(255,255,255,.1)}}',
    '.ocf-dhead b{flex:1;font-size:14px}',
    '.ocf-dbody{flex:1;overflow-y:auto;padding:12px 16px}',
    '.ocf-cmd{margin:0 0 2px;color:#2563eb;font:12px/1.5 ui-monospace,Menlo,monospace;white-space:pre-wrap}',
    '@media (prefers-color-scheme:dark){.ocf-cmd{color:#7aa7ff}}',
    '.ocf-out{margin:0 0 14px;padding:10px 12px;border-radius:8px;background:#f6f7f9;',
    'font:12px/1.55 ui-monospace,Menlo,monospace;white-space:pre-wrap;word-break:break-all;color:#333}',
    '@media (prefers-color-scheme:dark){.ocf-out{background:#232326;color:#d5d5da}}',
    '.ocf-out.err{color:#dc2626}.ocf-out.ok{color:#16a34a}',
    '.ocf-chips{display:flex;flex-wrap:wrap;gap:6px;padding:8px 16px 0}',
    '.ocf-chip{padding:3px 10px;border-radius:999px;border:1px solid rgba(0,0,0,.15);background:transparent;',
    'font-size:11.5px;cursor:pointer;color:inherit}',
    '.ocf-chip:hover{background:rgba(0,102,255,.08)}',
    '@media (prefers-color-scheme:dark){.ocf-chip{border-color:rgba(255,255,255,.2)}}',
    '.ocf-chip.warn{border-color:#dc2626;color:#dc2626}',
    '.ocf-inputrow{display:flex;gap:8px;padding:10px 16px 14px;border-top:1px solid rgba(0,0,0,.08)}',
    '@media (prefers-color-scheme:dark){.ocf-inputrow{border-top-color:rgba(255,255,255,.1)}}',
    '.ocf-inputrow input{flex:1;padding:8px 10px;border:1px solid rgba(0,0,0,.18);border-radius:8px;',
    'font:12.5px ui-monospace,Menlo,monospace;background:transparent;color:inherit}',
    '@media (prefers-color-scheme:dark){.ocf-inputrow input{border-color:rgba(255,255,255,.2)}}',
    '.ocf-run{padding:8px 18px;border-radius:8px;border:none;background:#0066ff;color:#fff;cursor:pointer;font-weight:600}',
    '.ocf-run:disabled{opacity:.5}',
    '.ocf-close{border:none;background:transparent;font-size:18px;cursor:pointer;color:inherit;padding:2px 8px}',
    '.ocf-qr-mask{position:fixed;inset:0;z-index:9400;background:rgba(0,0,0,.55);display:grid;place-items:center}',
    '.ocf-qr-box{background:#fff;border-radius:16px;padding:20px;display:flex;flex-direction:column;',
    'align-items:center;gap:10px;box-shadow:0 24px 64px rgba(0,0,0,.35);max-width:min(360px,90vw)}',
    '@media (prefers-color-scheme:dark){.ocf-qr-box{background:#1d1d20;color:#e6e6e9}}',
    '.ocf-qr-title{font:600 14px system-ui;color:inherit}',
    '.ocf-qr-box img{width:240px;height:240px;display:block;border-radius:8px}',
    '.ocf-qr-hint{font:12px system-ui;opacity:.6}',
    '.ocf-qr-close{margin-top:4px;padding:6px 22px;border-radius:8px;border:none;background:#0066ff;',
    'color:#fff;cursor:pointer;font:13px system-ui}'
  ].join('');
  document.head.appendChild(style);

  function el(cls, tag) {
    var e = document.createElement(tag || 'div');
    if (cls) e.className = cls;
    return e;
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  var fab = el('ocf-fab', 'button');
  fab.textContent = '⌨ 命令行';
  fab.title = '执行 openclaw 命令';

  var drawer = el('ocf-drawer');
  var head = el('ocf-dhead');
  head.innerHTML = '<b>命令行</b><span style="font-size:11px;opacity:.6">安全执行 openclaw 命令，单条最长 1 分钟</span>';
  var closeBtn = el('ocf-close', 'button');
  closeBtn.textContent = '✕';
  head.appendChild(closeBtn);

  var body = el('ocf-dbody');
  var chips = el('ocf-chips');
  var inputRow = el('ocf-inputrow');
  var input = document.createElement('input');
  input.placeholder = '输入命令，例如 openclaw status';
  input.spellcheck = false;
  var runBtn = el('ocf-run', 'button');
  runBtn.textContent = '执行';

  inputRow.appendChild(input);
  inputRow.appendChild(runBtn);
  drawer.appendChild(head);
  drawer.appendChild(body);
  drawer.appendChild(chips);
  drawer.appendChild(inputRow);
  document.body.appendChild(fab);
  document.body.appendChild(drawer);

  fab.onclick = function () { drawer.classList.add('open'); input.focus(); };
  closeBtn.onclick = function () { drawer.classList.remove('open'); };

  var QUICK = [
    { label: '我的设备', args: ['devices', 'list', '--json'] },
    { label: '运行状态', args: ['status'] },
    { label: '检查渠道', args: ['channels', 'status', '--probe'] },
    { label: '已装插件', args: ['plugins', 'list'] }
  ];
  var PRUNE_LABEL = '清理失效模型';
  QUICK.forEach(function (q) {
    var c = el('ocf-chip', 'button');
    c.textContent = q.label;
    c.onclick = function () { exec(['openclaw'].concat(q.args)); };
    chips.appendChild(c);
  });

  var groupChip = el('ocf-chip', 'button');
  groupChip.textContent = '用户群';
  groupChip.title = '扫码加入 OpenClaw 用户群';
  groupChip.onclick = showGroupQr;
  chips.appendChild(groupChip);

  function showGroupQr() {
    var mask = document.createElement('div');
    mask.className = 'ocf-qr-mask';
    var box = document.createElement('div');
    box.className = 'ocf-qr-box';
    var title = document.createElement('div');
    title.className = 'ocf-qr-title';
    title.textContent = 'OpenClaw 用户群';
    var img = document.createElement('img');
    img.src = '/app/openclaw-fnos/assets/openclaw-qwx-qrcode-BRlAnmiy.png';
    img.alt = 'OpenClaw 用户群二维码';
    var hint = document.createElement('div');
    hint.className = 'ocf-qr-hint';
    hint.textContent = '使用微信扫码加入';
    var close = el('button', 'ocf-qr-close', '关闭');
    box.appendChild(title);
    box.appendChild(img);
    box.appendChild(hint);
    box.appendChild(close);
    mask.appendChild(box);
    document.body.appendChild(mask);
    var dismiss = function () {
      mask.remove();
      document.removeEventListener('keydown', onKey);
    };
    var onKey = function (e) { if (e.key === 'Escape') dismiss(); };
    close.onclick = dismiss;
    mask.onclick = function (e) { if (e.target === mask) dismiss(); };
    document.addEventListener('keydown', onKey);
  }

  var pruneChip = el('ocf-chip', 'button');
  pruneChip.textContent = PRUNE_LABEL;
  pruneChip.title = '拉取上游模型列表，自动移除已不存在的模型';
  pruneChip.onclick = pruneModels;
  chips.appendChild(pruneChip);

  function pruneModels() {
    appendCmd('$ 拉取上游模型并清理失效项…');
    pruneChip.disabled = true;
    fetch('/app/openclaw-fnos/api/models/prune', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}'
    }).then(function (r) { return r.json(); }).then(function (d) {
      pruneChip.disabled = false;
      if (d.error || d.message) { appendOut(d.error || d.message, 'err'); return; }
      if (!d.removedCount) {
        appendOut('检查完毕，所有模型都还在。', 'ok');
        return;
      }
      var lines = d.removed.map(function (x) {
        return '  - ' + x.provider + '/' + x.id + '（上游已不存在）';
      });
      appendOut('已移除 ' + d.removedCount + ' 个模型（上游已下架）：\n' + lines.join('\n'), 'ok');
      appendOut('刷新模型配置页即可看到最新列表。');
    }).catch(function (e) {
      pruneChip.disabled = false;
      appendOut('清理失败：' + e.message, 'err');
    });
  }

  function appendCmd(text) {
    var e = el('ocf-cmd');
    e.textContent = text;
    body.appendChild(e);
    body.scrollTop = body.scrollHeight;
    return e;
  }
  function appendOut(text, cls) {
    var e = el('ocf-out' + (cls ? ' ' + cls : ''));
    e.textContent = text || '(无输出)';
    body.appendChild(e);
    body.scrollTop = body.scrollHeight;
    return e;
  }

  function exec(argv) {
    if (argv[0] !== 'openclaw') argv = ['openclaw'].concat(argv);
    appendCmd('$ ' + argv.join(' '));
    runBtn.disabled = true;
    fetch(API, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ args: argv })
    }).then(function (r) { return r.json(); }).then(function (d) {
      runBtn.disabled = false;
      if (d.error) { appendOut(d.error, 'err'); return; }
      var text = '';
      if (d.stdout) text += d.stdout;
      if (d.stderr) text += (text ? '\n' : '') + '[stderr]\n' + d.stderr;
      if (d.timedOut) text += '\n(超时 60s，已终止)';
      appendOut(text, d.ok ? 'ok' : 'err');
      maybeDeviceApprove(argv, d);
    }).catch(function (e) {
      runBtn.disabled = false;
      appendOut('请求失败：' + e.message, 'err');
    });
  }

  // After `openclaw devices list --json`, surface pending pair requests as
  // one-click approve chips — the flow that otherwise forced SSH.
  function maybeDeviceApprove(argv, d) {
    if (!d.stdout || argv[1] !== 'devices' || argv[2] !== 'list') return;
    var j;
    try { j = JSON.parse(d.stdout); } catch (e) { return; }
    var pending = j.pending || (j.devices && j.devices.pending) || [];
    pending.forEach(function (p) {
      var id = p.id || p.requestId || p.deviceId;
      if (!id) return;
      var chip = el('ocf-chip warn', 'button');
      chip.textContent = '✓ 授权 ' + String(id).slice(0, 8) + '…';
      chip.onclick = function () {
        exec(['openclaw', 'devices', 'approve', String(id)]);
        chip.disabled = true;
        chip.textContent = '已提交授权 ' + String(id).slice(0, 8) + '…';
      };
      chips.appendChild(chip);
    });
  }

  runBtn.onclick = function () {
    var raw = input.value.trim();
    if (!raw) return;
    // Simple tokenization: space-separated, double quotes group, no escapes.
    var tokens = raw.match(/"[^"]*"|\S+/g).map(function (t) {
      return t.replace(/^"|"$/g, '');
    });
    if (tokens[0] === 'openclaw') tokens = tokens.slice();
    exec(tokens);
    input.value = '';
  };
  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') runBtn.onclick();
  });
})();
