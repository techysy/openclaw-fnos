/*
 * openclaw-fnos: grouped model picker for the model editor.
 *
 * The official editor's model dropdown is a flat list and, for custom
 * providers, is force-cleared. This overlay replaces that experience with a
 * grouped, searchable card grid (same interaction as imgmark's model picker):
 *
 *   combo               9 个
 *   [ Hermes    1000k ] [ DeepSeek-Flash 1000k ]
 *   [ openclaw   960k ] [ Opus-4.6       1000k ]
 *
 * Models are grouped by the id prefix before "/" (the upstream provider
 * namespace), so 96 models stay navigable.
 */
(function () {
  'use strict';

  var API_BASE = '/app/openclaw-fnos/api/models';
  var DISCOVER = API_BASE + '/providers/ollama/discover';

  var CSS = [
    '.ocfm-btn{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;',
    'padding:8px 12px;border:1px solid rgba(0,0,0,.16);border-radius:10px;background:transparent;',
    'color:inherit;font:13px/1.4 system-ui,sans-serif;cursor:pointer;text-align:left}',
    '.ocfm-btn:hover{border-color:#0066ff}',
    '.ocfm-btn .caret{opacity:.5;font-size:11px}',
    '.ocfm-btn.sel{font-weight:600}',
    // Inline block inside the editor card: no floating layer, no horizontal
    // scrollbar, capped height with its own vertical scroll.
    '.ocfm-menu{position:static;display:block;width:100%;box-sizing:border-box;',
    'max-height:400px;overflow-y:auto;overflow-x:hidden;padding:0;margin-top:6px;',
    'font:13px/1.5 system-ui,-apple-system,"PingFang SC",sans-serif}',
    '@media (prefers-color-scheme:dark){.ocfm-btn{border-color:rgba(255,255,255,.2)}}',
    '.ocfm-search{width:100%;padding:8px 12px;border:1px solid rgba(0,0,0,.16);border-radius:10px;',
    'background:transparent;color:inherit;font:13px system-ui;margin-bottom:6px}',
    '.ocfm-search:focus{outline:none;border-color:#0066ff}',
    '@media (prefers-color-scheme:dark){.ocfm-search{border-color:rgba(255,255,255,.2)}}',
    '.ocfm-group{padding:4px 8px 2px;display:flex;justify-content:space-between;',
    'font-size:11px;font-weight:700;color:#8a8f98;text-transform:none;margin-top:6px}',
    '.ocfm-group span{font-weight:400;color:#a8adb5}',
    '.ocfm-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:6px;padding:2px;min-width:0}',
    '.ocfm-card{display:flex;flex-direction:column;gap:2px;padding:7px 10px;border-radius:9px;min-width:0;',
    'border:1px solid rgba(0,0,0,.1);background:transparent;color:inherit;cursor:pointer;text-align:left;',
    'font:inherit;transition:all .12s}',
    '.ocfm-card:hover{background:rgba(0,102,255,.07);border-color:rgba(0,102,255,.4)}',
    '.ocfm-card.on{border-color:#0066ff;background:rgba(0,102,255,.1)}',
    '.ocfm-card .nm{font-size:12.5px;font-weight:650;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%}',
    '.ocfm-card .meta{display:flex;gap:6px;font-size:10.5px;color:#98a0aa}',
    '.ocfm-card .meta .cap{opacity:.85}',
    '.ocfm-empty{padding:18px;text-align:center;color:#98a0aa;font-size:12.5px}',
    '.ocfm-bar{display:flex;gap:8px;align-items:center;padding:6px 8px 0;border-top:1px solid rgba(0,0,0,.08);',
    'margin-top:6px;font-size:11.5px;color:#8a8f98}',
    '@media (prefers-color-scheme:dark){.ocfm-bar{border-top-color:rgba(255,255,255,.12)}}',
    '.ocfm-add{margin-left:auto;padding:4px 12px;border-radius:7px;border:none;background:#0066ff;',
    'color:#fff;font-size:11.5px;cursor:pointer}',
    // Hide the stock model widgets once our picker has taken over that slot.
    '.ocfm-hidden{display:none !important}'
  ].join('');
  var style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtCtx(n) {
    if (!n) return '';
    return Math.round(n / 1000) + 'k';
  }

  var state = { models: [], open: false, selected: null, anchor: null, added: {} };

  function readBaseUrl() {
    // The editor exposes the provider's baseUrl as an input; grab the first
    // input whose value looks like an OpenAI endpoint.
    var inputs = document.querySelectorAll('input');
    for (var i = 0; i < inputs.length; i++) {
      var v = (inputs[i].value || '').trim();
      if (/^https?:\/\/.+\/v\d+\/?$/.test(v)) return v.replace(/\/$/, '');
    }
    return '';
  }

  function buildMenu() {
    var menu = el('div', 'ocfm-menu');
    var search = el('input', 'ocfm-search');
    search.placeholder = '搜索模型名称…';
    search.addEventListener('input', function () { render(menu, search.value); });
    menu.appendChild(search);
    var body = el('div');
    body.setAttribute('data-body', '1');
    menu.appendChild(body);
    var bar = el('div', 'ocfm-bar');
    var info = el('span');
    info.setAttribute('data-info', '1');
    bar.appendChild(info);
    menu.appendChild(bar);
    return menu;
  }

  function render(menu, filter) {
    var q = (filter || '').trim().toLowerCase();
    var body = menu.querySelector('[data-body]');
    var info = menu.querySelector('[data-info]');
    var list = state.models.filter(function (m) {
      return !q || m.modelId.toLowerCase().indexOf(q) >= 0;
    });
    info.textContent = '共 ' + list.length + ' 个模型' +
      (state.selected ? ' · 已选 ' + state.selected : '');

    if (!list.length) {
      body.innerHTML = '<div class="ocfm-empty">没有找到相关模型，换个关键词试试</div>';
      return;
    }

    var groups = new Map();
    list.forEach(function (m) {
      var g = m.group || '其他';
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(m);
    });

    var html = '';
    groups.forEach(function (ms, g) {
      html += '<div class="ocfm-group">' + esc(g) + '<span>' + ms.length + ' 个</span></div>';
      html += '<div class="ocfm-cards">';
      ms.forEach(function (m) {
        var caps = [];
        if (m.contextWindow) caps.push(fmtCtx(m.contextWindow));
        if (m.vision) caps.push('视觉');
        if (m.tools) caps.push('工具');
        if (m.reasoning) caps.push('推理');
        html += '<button type="button" class="ocfm-card' +
          (m.modelId === state.selected ? ' on' : '') +
          '" data-id="' + esc(m.modelId) + '">' +
          '<span class="nm">' + esc(m.shortName || m.modelId) + '</span>' +
          '<span class="meta">' + caps.map(function (c) { return '<span class="cap">' + esc(c) + '</span>'; }).join('') + '</span>' +
          '</button>';
      });
      html += '</div>';
    });
    body.innerHTML = html;

    body.querySelectorAll('.ocfm-card').forEach(function (card) {
      card.onclick = function () {
        var id = card.dataset.id;
        if (state.added[id]) {
          // Already added in this session: treat as toggle-off hint only.
          card.classList.add('on');
          return;
        }
        addModel(id, card, menu, filter);
      };
    });
  }

  function addModel(id, card, menu, filter) {
    var baseUrl = readBaseUrl();
    if (!baseUrl) { alert('请先填写接口地址，例如 http://192.168.1.10:20127/v1'); return; }
    card.style.opacity = '.55';
    fetch(API_BASE + '/providers/add-models', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ baseUrl: baseUrl, models: [id] })
    }).then(function (r) { return r.json(); }).then(function (d) {
      card.style.opacity = '';
      if (d.error || d.message) { alert('添加失败：' + (d.error || d.message)); return; }
      state.added[id] = true;
      card.classList.add('on');
      var nm = card.querySelector('.nm');
      var badge = card.querySelector('.meta');
      if (badge) badge.innerHTML = '<span class="cap" style="color:#0066ff">已添加</span>';
      render(menu, filter);
    }).catch(function (e) {
      card.style.opacity = '';
      alert('添加失败：' + e.message);
    });
  }

  function closeMenu() {
    if (state.menu) state.menu.classList.remove('open');
    state.open = false;
  }

  // Render the picker inline (no floating layer). Called as soon as the
  // editor mounts, so the list is always visible -- no extra click needed.
  async function mountInline(container) {
    if (state.menu && container.contains(state.menu)) return;

    var menu = el('div', 'ocfm-menu');
    var search = el('input', 'ocfm-search');
    search.placeholder = '搜索模型名称…';
    search.addEventListener('input', function () { render(menu, search.value); });
    menu.appendChild(search);
    var body = el('div');
    body.setAttribute('data-body', '1');
    body.innerHTML = '<div class="ocfm-empty">正在获取模型…</div>';
    menu.appendChild(body);
    var bar = el('div', 'ocfm-bar');
    var info = el('span');
    info.setAttribute('data-info', '1');
    bar.appendChild(info);
    menu.appendChild(bar);
    container.appendChild(menu);
    state.menu = menu;

    var baseUrl = readBaseUrl();
    if (!baseUrl) {
      body.innerHTML = '<div class="ocfm-empty">请先填写上方的接口地址，模型列表会自动加载</div>';
      return;
    }
    try {
      var res = await fetch(DISCOVER, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ baseUrl: baseUrl })
      });
      var data = await res.json();
      if (data.error || data.message) {
        body.innerHTML = '<div class="ocfm-empty">获取失败：' + esc(data.error || data.message) + '</div>';
        return;
      }
      state.models = (data.models || []).map(function (m) {
        return typeof m === 'string' ? { modelId: m, shortName: m, group: '其他' } : m;
      });
      render(menu, '');
      search.focus();
    } catch (e) {
      body.innerHTML = '<div class="ocfm-empty">获取失败：' + esc(e.message) + '</div>';
    }
  }

  function closeMenu() {
    if (state.menu && state.menu.parentNode) state.menu.parentNode.removeChild(state.menu);
    state.menu = null;
    state.open = false;
  }

  // Mount the grouped picker inline, replacing the stock model controls.
  // Everything in the section card except the heading is hidden, and our
  // inline picker takes its place -- always visible, no extra click.
  function attach() {
    if (document.querySelector('.ocfm-menu')) return;

    var heading = Array.prototype.find.call(
      document.querySelectorAll('div,label,span,h3,h4'),
      function (n) {
        return (n.textContent || '').trim() === '模型列表' && n.children.length === 0;
      }
    );
    if (!heading) return;

    var card = heading.parentElement;
    for (var i = 0; i < 4 && card; i++) {
      if (card.querySelector('input') || (card.textContent || '').length > 200) break;
      card = card.parentElement;
    }
    if (!card) card = heading.parentElement;

    Array.prototype.forEach.call(card.children, function (child) {
      if (child === heading || child.contains(heading)) return;
      if (child.querySelector && child.querySelector('.ocfm-menu')) return;
      child.classList.add('ocfm-hidden');
    });

    var host = el('div');
    host.style.margin = '10px 0 2px';
    heading.parentNode.insertBefore(host, heading.nextSibling);
    mountInline(host);
  }

  // The editor is a React modal that mounts/unmounts; poll for it.
  var timer = setInterval(function () {
    if (document.querySelector('input[placeholder*="模型名称"]') ||
        Array.prototype.some.call(document.querySelectorAll('label,div,span'), function (n) {
          return (n.textContent || '').trim() === '模型列表';
        })) {
      attach();
    }
  }, 800);
  window.addEventListener('beforeunload', function () { clearInterval(timer); });
})();
