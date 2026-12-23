'use strict';

document.addEventListener('DOMContentLoaded', async () => {
  // Wait for the selected language dictionary (I18N.ready) before building UI.
  try { if (typeof window !== 'undefined' && window.I18N && window.I18N.ready) await window.I18N.ready; } catch (_) {}

  // ==================== 0. 工具函数 ====================
  const $ = (id) => document.getElementById(id);
  const DEFAULT_SITES = [
    { name: 'Bilibili', url: 'https://www.bilibili.com', icon: '' },
    { name: 'GitHub', url: 'https://github.com', icon: '' },
    { name: 'V2EX', url: 'https://v2ex.com', icon: '' }
  ];
  const DEFAULT_SETTINGS = {
    theme: 'auto', blur: 12, overlay: 0, radius: 14,
    width: 1080, blinkoCols: 3, shortcutCols: 6,
    iconMode: 'letter', openTarget: '_blank', showName: true, showAdd: true, shortcutsLocked: false,
    showBlinko: true, dataScope: 'all', autoRefresh: 0,
    timeFormat: 'relative', quickPost: true, lang: 'auto'
  };
  const DEFAULT_CONFIG = { url: '', token: '', user: '', pass: '', limit: 6 };

  function readJSON(key, fallback, isArray) {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) return isArray ? fallback.slice() : { ...fallback };
      const val = JSON.parse(raw);
      if (isArray) return Array.isArray(val) ? val : fallback.slice();
      return (val && typeof val === 'object' && !Array.isArray(val)) ? { ...fallback, ...val } : { ...fallback };
    } catch (_) {
      return isArray ? fallback.slice() : { ...fallback };
    }
  }
  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch (e) { console.error('存储写入失败:', e); return false; }
  }
  function clampInt(v, min, max, dflt) {
    const n = parseInt(v, 10);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt;
  }
  function escapeHTML(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  // i18n: use the browser's chrome.i18n (auto locale + default_locale "en" fallback).
  // `fallback` is the original source text, returned only when chrome.i18n is
  // unavailable (e.g. the jsdom test harness), so existing behavior is preserved.
  function msg(key, substitutions, fallback) {
    try {
      if (typeof window !== 'undefined' && window.I18N && typeof window.I18N.get === 'function') {
        const v = window.I18N.get(key, substitutions);
        if (v) return v;
      } else if (typeof chrome !== 'undefined' && chrome.i18n && typeof chrome.i18n.getMessage === 'function') {
        const v = chrome.i18n.getMessage(key, substitutions);
        if (v) return v;
      }
    } catch (_) { /* fall back to source text */ }
    return typeof fallback === 'string' ? fallback : key;
  }

  const MORANDI = [
    '#8FA6A0', '#A8A29A', '#9AA5B1', '#B0A8B9', '#A3B1A1',
    '#C2A9A0', '#94A7B0', '#B5ADA0', '#A09BB0', '#8FA39F'
  ];
  function hashString(str) {
    let h = 0;
    for (let i = 0; i < str.length; i++) h = ((h << 5) - h + str.charCodeAt(i)) | 0;
    return Math.abs(h);
  }
  function domainOf(url) {
    try { return new URL(url).hostname; } catch (_) { return ''; }
  }
  function colorFor(domain) {
    return MORANDI[hashString(domain || '?') % MORANDI.length];
  }

  const objectUrls = new Set();
  function createObjectUrl(blob) {
    const u = URL.createObjectURL(blob);
    objectUrls.add(u);
    return u;
  }
  function revokeAllObjectUrls() {
    objectUrls.forEach((u) => URL.revokeObjectURL(u));
    objectUrls.clear();
  }

  function fetchWithTimeout(url, options = {}, ms = 8000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    return fetch(url, { ...options, signal: controller.signal })
      .finally(() => clearTimeout(timer));
  }

  async function ensureHostPermission(url) {
    try {
      const origin = new URL(url).origin + '/*';
      if (await chrome.permissions.contains({ origins: [origin] })) return true;
      return await chrome.permissions.request({ origins: [origin] });
    } catch (_) {
      return false;
    }
  }

  // ==================== 1. 状态 ====================
  let sites = readJSON('custom_shortcuts', DEFAULT_SITES, true);
  let settings = readJSON('newtab_settings', DEFAULT_SETTINGS, false);
  let config = readJSON('blinko_config', DEFAULT_CONFIG, false);
  config.limit = clampInt(config.limit, 1, 30, 6);
  if (config.pass) { config.pass = ''; writeJSON('blinko_config', config); }
  // 快捷入口图标解析结果缓存：{ [siteUrl]: { src } | { letter: true } }。
  // 避免每次打开新标签页都重新走 favicon 多级请求链（工单 #3）。
  let faviconCache = readJSON('favicon_cache', {}, false);
  function saveFaviconCache() { writeJSON('favicon_cache', faviconCache); }

  let notes = [];
  let allTags = [];
  let tagNamesFromApi = []; // 官方 tags/list 返回的标签名（后端全部标签）
  let tagNameToId = {}; // 标签名 -> Blinko 标签 id，用于把筛选下推到 note/list 的 tagId
  let loadSeq = 0;
  let refreshTimer = null;
  let topOnly = false;
  // 类型筛选：0=闪念 1=笔记 2=待办；可多选，至少保留一个
  let selectedTypes = new Set(readJSON('note_type_filter', [0, 1, 2], true));
  if (selectedTypes.size === 0) selectedTypes = new Set([0, 1, 2]);

  const container = $('gridContainer');
  const siteModal = $('siteModal');
  const blinkoModal = $('blinkoModal');
  const siteNameInput = $('siteName');
  const siteUrlInput = $('siteUrl');

  // ==================== 2. 外观 ====================
  function applyAppearance() {
    document.body.dataset.theme = settings.theme || 'auto';
    const root = document.documentElement.style;
    root.setProperty('--page-width', clampInt(settings.width, 800, 1280, 1080) + 'px');
    root.setProperty('--card-radius', clampInt(settings.radius, 4, 24, 14) + 'px');
    root.setProperty('--blur', clampInt(settings.blur, 0, 24, 12) + 'px');
    root.setProperty('--shortcut-cols', clampInt(settings.shortcutCols, 4, 8, 6));
    root.setProperty('--blinko-cols', clampInt(settings.blinkoCols, 2, 4, 3));
    document.body.style.filter = settings.overlay > 0
      ? `brightness(${1 - clampInt(settings.overlay, 0, 60, 0) / 200})` : '';
    const wrap = $('quickInputWrap');
    if (wrap && !settings.quickPost) wrap.classList.remove('open');
  }

  // ==================== 3. 时钟（无搜索框） ====================
  function tickClock() {
    const now = new Date();
    const pad = (n) => (n < 10 ? '0' + n : '' + n);
    const weekKeys = ['weekSun', 'weekMon', 'weekTue', 'weekWed', 'weekThu', 'weekFri', 'weekSat'];
    const weekFallback = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    const wi = now.getDay();
    const week = msg(weekKeys[wi], undefined, weekFallback[wi]);
    const dateEl = $('infoDate');
    const clockEl = $('infoClock');
    if (dateEl) dateEl.textContent = msg('dateFormat', [String(now.getFullYear()), String(now.getMonth() + 1), String(now.getDate()), week], `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 ${week}`);
    if (clockEl) clockEl.innerHTML = `${pad(now.getHours())}:${pad(now.getMinutes())}<span class="sec">:${pad(now.getSeconds())}</span>`;
  }
  tickClock();
  // 用递归 setTimeout 而非 setInterval：便于测试环境清理，页面隐藏时暂停
  let clockTimer = null;
  function scheduleClock() {
    clearTimeout(clockTimer);
    clockTimer = setTimeout(() => {
      if (!document.hidden) tickClock();
      scheduleClock();
    }, 1000);
  }
  scheduleClock();

  // ==================== 4. 快捷卡片 ====================
  // 用 <img> 直接加载 favicon：img 跨域请求不受 CORS 限制，避免 fetch 触发
  // "No Access-Control-Allow-Origin header" 报错。
  // 多级回退（适配中国大陆网络）：优先站点自身 favicon → DuckDuckGo → Google → 首字母。
  // 这样大陆用户主要靠前两级，不依赖被墙的 Google。
  function faviconUrls(url) {
    const domain = domainOf(url);
    if (!domain) return [];
    // 纯 IP（含 0.0.0.1）与 localhost 一般没有可用 favicon，直接回退首字母，避免无谓请求
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(domain) || domain === 'localhost') return [];
    let origin = '';
    try { origin = new URL(url).origin; } catch (_) { /* ignore */ }
    const candidates = [];
    // 1) 站点自身 favicon（大陆可访问该站点时通常也能取到图标，首选）
    if (origin) candidates.push(`${origin}/favicon.ico`);
    // 2) DuckDuckGo 图标服务（大陆相对可达）
    candidates.push(`https://icons.duckduckgo.com/ip3/${encodeURIComponent(domain)}.ico`);
    // 3) Google 兜底（海外可用；大陆被墙时 onerror 自动跳过）
    candidates.push(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`);
    return candidates;
  }

  function makeLetterIcon(site) {
    const letter = document.createElement('div');
    letter.className = 'letter-icon';
    letter.style.background = colorFor(domainOf(site.url) || site.name);
    letter.textContent = (site.name || '?').charAt(0).toUpperCase();
    letter.title = site.name || '';
    return letter;
  }

  function renderSites() {
    if (!container) return;
    container.innerHTML = '';
    // 锁定时隐藏删除叉叉、禁用拖拽、隐藏"添加"框，防止误删误拖（工单 #4）
    const locked = settings.shortcutsLocked === true;
    const lockBtn = $('lockShortcutsBtn');
    if (lockBtn) {
      lockBtn.textContent = locked ? msg('lockedLabel', undefined, '🔒 已锁定') : msg('unlockedLabel', undefined, '🔓 解锁');
      lockBtn.title = locked ? msg('clickUnlockHint', undefined, '点击解锁快捷入口') : msg('clickLockHint', undefined, '点击锁定快捷入口（防误删/误拖）');
      lockBtn.classList.toggle('active', locked);
    }

    sites.forEach((site, index) => {
      if (!site || typeof site !== 'object') return;
      const name = (typeof site.name === 'string' && site.name) ? site.name : msg('unnamed', undefined, '未命名');
      let url = typeof site.url === 'string' ? site.url : '';
      try { new URL(url); } catch (_) { url = '#'; }

      const card = document.createElement('a');
      card.className = 'shortcut-card';
      card.href = url;
      card.target = settings.openTarget === '_self' ? '_self' : '_blank';
      card.rel = 'noopener noreferrer';
      card.title = name;
      card.draggable = !locked;
      card.dataset.index = index;

      if (settings.iconMode === 'favicon') {
        // 自定义图标 URL 优先（不走缓存，用户可随时改）；否则按缓存 → 多级候选加载。
        // 缓存命中：成功过的 src 直接复用，已确认失败的站点直接首字母——避免每次打开标签页重发请求。
        const custom = (typeof site.icon === 'string' && site.icon) ? site.icon : '';
        const cached = custom ? null : faviconCache[url];
        if (cached && cached.letter) {
          card.appendChild(makeLetterIcon(site));
        } else if (cached && cached.src) {
          const img = document.createElement('img');
          img.alt = '';
          img.onerror = () => {
            // 缓存的 src 失效（站点换了图标）→ 回退首字母并更新缓存
            faviconCache[url] = { letter: true }; saveFaviconCache();
            img.replaceWith(makeLetterIcon(site));
          };
          img.src = cached.src;
          card.appendChild(img);
        } else {
          // 用 img.src 直接加载（no-cors），避免 fetch 触发 CORS 报错；onerror 逐级回退，全部失败才用首字母。
          const candidates = custom ? [custom] : faviconUrls(url);
          if (candidates.length) {
            const img = document.createElement('img');
            img.alt = '';
            let idx = 0;
            const useCandidate = (i) => { img.src = candidates[i]; };
            const markLetter = () => {
              if (!custom) { faviconCache[url] = { letter: true }; saveFaviconCache(); }
              img.replaceWith(makeLetterIcon(site));
            };
            img.onload = () => {
              if (!custom) { faviconCache[url] = { src: img.src }; saveFaviconCache(); }
            };
            img.onerror = () => {
              idx++;
              if (idx < candidates.length) useCandidate(idx);
              else markLetter();
            };
            useCandidate(0);
            card.appendChild(img);
          } else {
            if (!custom) { faviconCache[url] = { letter: true }; saveFaviconCache(); }
            card.appendChild(makeLetterIcon(site));
          }
        }
      } else {
        card.appendChild(makeLetterIcon(site));
      }

      if (settings.showName !== false) {
        const span = document.createElement('span');
        span.className = 'card-name';
        span.textContent = name;
        card.appendChild(span);
      }

      const handle = document.createElement('span');
      handle.className = 'drag-handle';
      handle.textContent = '⠿';
      handle.title = msg('dragToSort', undefined, '拖拽排序');
      card.appendChild(handle);

      // 锁定布局或关闭"添加"虚线框时：不显示删除叉叉，避免误删
      if (!locked && settings.showAdd !== false) {
        const delBtn = document.createElement('button');
        delBtn.className = 'delete-btn';
        delBtn.type = 'button';
        delBtn.textContent = '×';
        delBtn.title = msg('del', undefined, '删除');
        delBtn.onclick = (e) => {
          e.preventDefault();
          e.stopPropagation();
          sites.splice(index, 1);
          writeJSON('custom_shortcuts', sites);
          renderSites();
          renderSiteList();
        };
        card.appendChild(delBtn);
      }

      card.addEventListener('dragstart', () => card.classList.add('dragging'));
      card.addEventListener('dragend', () => {
        card.classList.remove('dragging');
        const order = [...container.querySelectorAll('.shortcut-card:not(.add-btn)')];
        sites = order.map((el) => sites[Number(el.dataset.index)]).filter(Boolean);
        writeJSON('custom_shortcuts', sites);
        renderSites();
        renderSiteList();
      });
      container.appendChild(card);
    });

    container.ondragover = (e) => {
      e.preventDefault();
      const dragging = container.querySelector('.dragging');
      if (!dragging) return;
      const after = [...container.querySelectorAll('.shortcut-card:not(.add-btn)')]
        .find((el) => !el.classList.contains('dragging') &&
          e.clientX < el.getBoundingClientRect().left + el.getBoundingClientRect().width / 2);
      if (after) container.insertBefore(dragging, after);
      else container.appendChild(dragging);
    };

    if (!locked && settings.showAdd !== false) {
      const addBtn = document.createElement('div');
      addBtn.className = 'shortcut-card add-btn';
      addBtn.innerHTML = '<div class="add-icon">+</div><span>' + escapeHTML(msg('addShortcut', undefined, '添加快捷方式')) + '</span>';
      addBtn.onclick = () => {
        siteNameInput.value = '';
        siteUrlInput.value = '';
        siteModal.style.display = 'flex';
        siteNameInput.focus();
      };
      container.appendChild(addBtn);
    }
  }

  const saveSiteBtn = $('saveSiteBtn');
  if (saveSiteBtn) {
    saveSiteBtn.onclick = async () => {
      const name = siteNameInput.value.trim();
      let url = siteUrlInput.value.trim();
      if (!name || !url) { alert(msg('errEnterNameUrl', undefined, '请输入名称和网址！')); return; }
      if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
      try { new URL(url); } catch (_) { alert(msg('errUrlFormat', undefined, '网址格式不正确！')); return; }

      // 图标由 renderSites 通过 <img> 直接加载，无需 fetch/CORS，同步保存即可
      sites.push({ name, url, icon: '' });
      writeJSON('custom_shortcuts', sites);
      saveSiteBtn.textContent = msg('save', undefined, '保存');
      saveSiteBtn.disabled = false;
      renderSites();
      renderSiteList();
      siteModal.style.display = 'none';
    };
  }
  if ($('cancelSiteBtn')) $('cancelSiteBtn').onclick = () => { siteModal.style.display = 'none'; };

  // ==================== 5. IndexedDB ====================
  const DB_NAME = 'BlinkoNewTabDB';
  const STORE = 'imageCache';
  let dbPromise = null;
  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => { dbPromise = null; reject(req.error); };
      req.onblocked = () => { dbPromise = null; reject(new Error('DB blocked')); };
    });
    return dbPromise;
  }
  async function getCachedImage(url) {
    try {
      const db = await openDB();
      return await new Promise((resolve) => {
        const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(url);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
    } catch (_) { return null; }
  }
  async function cacheImage(url, blob) {
    try {
      const db = await openDB();
      db.transaction(STORE, 'readwrite').objectStore(STORE).put(blob, url);
    } catch (e) { console.error('缓存图片失败:', e); }
  }

  // ==================== 6. Blinko API ====================
  function baseUrl() { return (config.url || '').replace(/\/$/, ''); }

  async function fetchTokenWith(user, pass) {
    if (!user || !pass || !config.url) return null;
    const candidates = [
      `${baseUrl()}/api/auth/login`,
      `${baseUrl()}/api/v1/auth/login`
    ];
    for (const url of candidates) {
      try {
        const res = await fetchWithTimeout(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: user, password: pass })
        });
        if (!res.ok) continue;
        const data = await res.json();
        const token = data.token || data.access_token || (data.data && data.data.token);
        if (token) return token;
      } catch (e) { /* 尝试下一个 */ }
    }
    return null;
  }

  async function getToken() {
    if (config.token) return config.token;
    return await fetchTokenWith(config.user, config.pass);
  }

  function authHeaders(token, json = true) {
    const h = {};
    if (json) h['Content-Type'] = 'application/json';
    if (token) h.Authorization = `Bearer ${token}`;
    return h;
  }

  function unwrapList(payload) {
    if (Array.isArray(payload)) return payload;
    if (!payload || typeof payload !== 'object') return [];
    for (const key of ['data', 'list', 'result', 'items']) {
      if (Array.isArray(payload[key])) return payload[key];
      if (payload[key] && typeof payload[key] === 'object') {
        const inner = unwrapList(payload[key]);
        if (inner.length) return inner;
      }
    }
    if (payload.result && payload.result.data && Array.isArray(payload.result.data.json)) return payload.result.data.json;
    return [];
  }

  const noteContent = (n) => n.content || n.text || n.note || '';
  // Blinko 没有独立 title 字段：标题取自 content 第一行 markdown "# xxx"
  const noteTitle = (n) => {
    if (n.title) return String(n.title);
    const first = String(noteContent(n)).split('\n').find((l) => l.trim()) || '';
    // Blinko 标题允许 # 后无空格（如 "#Welcome/Attachment"）
    const m = first.match(/^#{1,6}\s*(.+?)\s*#*\s*$/);
    return m ? m[1].trim() : '';
  };
  // 渲染正文时去掉首行标题，避免重复
  const noteBody = (n) => {
    const c = String(noteContent(n));
    return c.replace(/^\s*#{1,6}\s*.+?\s*#*\s*(\n|$)/, '');
  };
  const noteId = (n) => n.id;
  const noteTags = (n) => {
    const tags = n.tags || [];
    return tags.map((t) => (typeof t === 'string' ? t : (t.name || (t.tag && t.tag.name) || ''))).filter(Boolean);
  };
  const noteAttachments = (n) => {
    const a = n.attachments || n.images || n.files || [];
    return Array.isArray(a) ? a : [];
  };
  const noteIsTop = (n) => !!(n.isTop || n.isPinned || n.pinned);
  // Blinko NoteType 枚举（shared/lib/types.ts）：0=BLINKO(闪念) 1=NOTE(笔记) 2=TODO(待办)。
  // 未标明类型的笔记按闪念处理。
  const noteType = (n) => (typeof n.type === 'number' ? n.type : -1);
  const normalizedType = (n) => { const t = noteType(n); return t === -1 ? 0 : t; };
  // 卡片类型徽标（与 Blinko 官方卡片图标/配色一致）：闪念⚡黄 / 笔记文档蓝 / 待办文件夹勾绿
  const TYPE_META = {
    0: { cls: 'blinko', label: msg('typeFlash', undefined, '闪念'), icon: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2 4 14h6l-1 8 9-12h-6l1-8z"/></svg>' },
    1: { cls: 'note', label: msg('typeNote', undefined, '笔记'), icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h9l4 4v14H6z"/><path d="M9 12h7M9 16h7"/></svg>' },
    2: { cls: 'todo', label: msg('typeTodo', undefined, '待办'), icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="m9 13 2 2 4-4"/></svg>' }
  };

  function fixImageUrl(path, base) {
    if (!path) return '';
    if (/^https?:\/\//i.test(path) || path.startsWith('data:image')) return path;
    const clean = String(base).replace(/\/$/, '');
    return clean + (path.startsWith('/') ? path : '/' + path);
  }

  function relativeTime(dateStr) {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return '';
    const diff = (Date.now() - d.getTime()) / 1000;
    if (diff < 60) return msg('justNow', undefined, '刚刚');
    if (diff < 3600) return msg('minutesAgo', String(Math.floor(diff / 60)), `${Math.floor(diff / 60)}分钟前`);
    if (diff < 86400) return msg('hoursAgo', String(Math.floor(diff / 3600)), `${Math.floor(diff / 3600)}小时前`);
    if (diff < 172800) return msg('yesterday', undefined, '昨天');
    if (diff < 2592000) return msg('daysAgo', String(Math.floor(diff / 86400)), `${Math.floor(diff / 86400)}天前`);
    if (diff < 31536000) return msg('monthsAgo', String(Math.floor(diff / 2592000)), `${Math.floor(diff / 2592000)}个月前`);
    return msg('yearsAgo', String(Math.floor(diff / 31536000)), `${Math.floor(diff / 31536000)}年前`);
  }
  function absoluteTime(dateStr) {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return '';
    const pad = (n) => (n < 10 ? '0' + n : '' + n);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  function displayTime(dateStr) {
    return settings.timeFormat === 'absolute' ? absoluteTime(dateStr) : relativeTime(dateStr);
  }

  function renderMarkdown(text, box) {
    String(text || '').split('\n').forEach((line) => {
      if (!line.trim()) return;
      const todo = line.match(/^\s*[-*]\s+\[([ xX])\]\s*(.*)$/);
      if (todo) {
        const row = document.createElement('div');
        row.className = 'todo-line' + (todo[1].toLowerCase() === 'x' ? ' done' : '');
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = todo[1].toLowerCase() === 'x';
        cb.dataset.line = line;
        const span = document.createElement('span');
        span.textContent = todo[2];
        cb.onchange = () => toggleTodo(box.closest('.blinko-card'), line, cb.checked);
        row.append(cb, span);
        box.appendChild(row);
        return;
      }
      const div = document.createElement('div');
      const re = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g;
      let last = 0, m;
      while ((m = re.exec(line)) !== null) {
        if (m.index > last) div.appendChild(document.createTextNode(line.slice(last, m.index)));
        const a = document.createElement('a');
        a.href = m[2];
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = m[1];
        div.appendChild(a);
        last = m.index + m[0].length;
      }
      if (last < line.length) div.appendChild(document.createTextNode(line.slice(last)));
      box.appendChild(div);
    });
  }

  async function apiRequest(path, body, token, method = 'POST') {
    const res = await fetchWithTimeout(`${baseUrl()}${path}`, {
      method,
      headers: authHeaders(token),
      body: method === 'POST' ? JSON.stringify(body || {}) : undefined
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    try { return JSON.parse(text); } catch (_) { return {}; }
  }

  // 按设置（2/3/4 列）动态生成闪念列容器：
  // 修复"设 4 列第 4 列空 / 设 2 列第 3 个容器换行"的问题（原 HTML 只有 3 个固定列容器）。
  function ensureBlinkoColumns() {
    const wrap = document.querySelector('.blinko-columns');
    if (!wrap) return [];
    const want = clampInt(settings.blinkoCols, 2, 4, 3);
    while (wrap.children.length > want) wrap.removeChild(wrap.lastElementChild);
    while (wrap.children.length < want) {
      const div = document.createElement('div');
      div.className = 'blinko-column';
      div.id = 'blinkoCol' + (wrap.children.length + 1);
      wrap.appendChild(div);
    }
    [...wrap.children].forEach((c, i) => { if (!c.id) c.id = 'blinkoCol' + (i + 1); });
    return [...wrap.children];
  }

  async function loadNotes() {
    const cols = ensureBlinkoColumns();
    if (!cols.length) return;
    const seq = ++loadSeq;

    if (!settings.showBlinko) {
      cols.forEach((c) => { c.innerHTML = ''; });
      return;
    }
    if (!config.url) {
      cols[0].innerHTML = '<div class="placeholder">' + escapeHTML(msg('notConfigured', undefined, '未配置 Blinko 服务，点击右上角 ⚙️ 按钮进行配置')) + '</div>';
      cols.slice(1).forEach((c) => { c.innerHTML = ''; });
      return;
    }
    cols[0].innerHTML = '<div class="placeholder">' + escapeHTML(msg('loadingFlashes', undefined, '加载闪念中…')) + '</div>';
    cols.slice(1).forEach((c) => { c.innerHTML = ''; });

    try {
      const token = await getToken();
      // 先刷新标签下拉与「名称->id」映射，确保本次请求能把选中标签下推为 tagId。
      await loadAllTags(token);
      if (seq !== loadSeq) return;
      // Blinko note/list 的 type 只支持单值 0(闪念)/1(笔记)/2(待办) 或 -1(全部)：
      // - 单选：直接下推服务端 type；
      // - 多选：按每个选中类型分别请求，再按类型轮流交错合并。不能只发一次 type:-1 取前 N 条——
      //   那样某一类型（如待办）会被其它类型的较新笔记挤出窗口，导致"待办无法和其他一起显示"。
      // - 数据范围"仅待办"对应 Blinko 的 TODO 类型(type=2)，而非 hasTodo(内容含 - [ ] 的过滤)。
      const tagFilter = $('tagFilter') ? $('tagFilter').value : '';
      // Blinko note/list 的 tagId 由服务端按标签关联精确过滤（官方 server/routerTrpc/note.ts）。
      // 选中的标签名先经 tags/list 映射为 id 下推；映射不到时回退为客户端按名称过滤。
      const selectedTagId = tagFilter && tagNameToId[tagFilter] ? tagNameToId[tagFilter] : null;
      const selected = [...selectedTypes].sort((a, b) => a - b);
      const needMore = topOnly || settings.dataScope === 'top' || !!tagFilter;
      const reqSize = needMore ? Math.min(config.limit * 4, 200) : config.limit;
      const listReq = (type) => apiRequest('/api/v1/note/list', {
        page: 1, size: reqSize, type,
        isArchived: false, isRecycle: false, tagId: selectedTagId
      }, token);

      let groups;
      if (settings.dataScope === 'todo') {
        // "仅待办"数据范围：只取 TODO 类型，再按选中类型过滤
        const payload = await listReq(2);
        if (seq !== loadSeq) return;
        groups = [unwrapList(payload).filter((n) => selectedTypes.has(normalizedType(n)))];
      } else if (selected.length === 1) {
        const payload = await listReq(selected[0]);
        if (seq !== loadSeq) return;
        groups = [unwrapList(payload).filter((n) => selectedTypes.has(normalizedType(n)))];
      } else {
        // 多选：每个类型单独请求，保证每种类型都能拿到足量笔记
        const payloads = await Promise.all(selected.map((t) => listReq(t)));
        if (seq !== loadSeq) return;
        groups = payloads.map((p, i) => unwrapList(p).filter((n) => normalizedType(n) === selected[i]));
      }

      // 本地过滤：置顶 / 标签
      groups = groups.map((list) => {
        let out = list;
        if (settings.dataScope === 'top' || topOnly) out = out.filter(noteIsTop);
        // tagId 已下推服务端时以其结果为权威，不再按名称二次过滤（避免层级标签名格式差异误杀）；
        // 映射不到 id（如旧版 Blinko 无 tags/list）时回退为客户端按名称过滤。
        if (tagFilter && !selectedTagId) out = out.filter((n) => noteTags(n).includes(tagFilter));
        return out;
      });

      // 交错合并：每种选中的类型轮流取一条（闪念1, 待办1, 笔记1, 闪念2...），
      // 保证每种选中的类型都能出现；按 id 去重。渲染时再截取 limit 条。
      const merged = [];
      const seenIds = new Set();
      const maxLen = groups.reduce((m, g) => Math.max(m, g.length), 0);
      for (let i = 0; i < maxLen; i++) {
        for (const g of groups) {
          const item = g[i];
          if (!item) continue;
          const id = noteId(item);
          if (id != null) { if (seenIds.has(id)) continue; seenIds.add(id); }
          merged.push(item);
        }
      }
      notes = merged;
      updateTagFilter();

      if (!notes.length) {
        cols[0].innerHTML = '<div class="placeholder">' + escapeHTML(msg('noFlashes', undefined, '暂无闪念动态')) + '</div>';
        cols.slice(1).forEach((c) => { c.innerHTML = ''; });
        return;
      }

      revokeAllObjectUrls();
      cols.forEach((c) => { c.innerHTML = ''; });
      notes.slice(0, config.limit).forEach((item, index) => {
        cols[index % cols.length].appendChild(buildNoteCard(item, token));
      });
    } catch (err) {
      console.error('Blinko 接口异常:', err);
      if (seq === loadSeq) {
        cols[0].innerHTML = '<div class="placeholder" style="color:#e53e3e;">' + escapeHTML(msg('cannotConnect', undefined, '无法连接到 Blinko，请检查配置或 CORS 设置。')) + '</div>';
        cols.slice(1).forEach((c) => { c.innerHTML = ''; });
      }
    }
  }

  // 从官方 tags/list（返回用户全部标签，含 id）建立「名称->id」映射，供筛选下推 tagId 与下拉填充使用。
  // 接口不可用/为空时 tagNameToId 为空，下拉回退为从已加载笔记提取标签名（兼容旧版 Blinko 与隐私模式）。
  async function loadAllTags(token) {
    tagNamesFromApi = [];
    tagNameToId = {};
    try {
      const payload = await apiRequest('/api/v1/tags/list', undefined, token, 'GET');
      const list = unwrapList(payload);
      list.forEach((t) => {
        const name = typeof t === 'string' ? t : (t && (t.name || (t.tag && t.tag.name)));
        if (!name) return;
        tagNamesFromApi.push(name);
        if (t && typeof t === 'object' && t.id != null) tagNameToId[name] = t.id;
      });
    } catch (_) {
      tagNamesFromApi = [];
      tagNameToId = {};
    }
  }

  // 渲染标签下拉：优先用后端 tags/list 的全部标签；为空时回退从已加载笔记提取。
  function updateTagFilter() {
    const sel = $('tagFilter');
    if (!sel) return;
    const current = sel.value;
    let names = tagNamesFromApi.slice();
    if (!names.length) {
      const set = new Set();
      notes.forEach((n) => noteTags(n).forEach((t) => set.add(t)));
      names = [...set];
    }
    allTags = [...new Set(names)].sort();
    sel.innerHTML = '<option value="">' + escapeHTML(msg('allTags', undefined, '全部标签')) + '</option>' +
      allTags.map((t) => `<option value="${escapeHTML(t)}">${escapeHTML(t)}</option>`).join('');
    sel.value = allTags.includes(current) ? current : '';
  }

  function buildNoteCard(item, token) {
    const card = document.createElement('div');
    card.className = 'blinko-card';
    const type = normalizedType(item);
    if (type === 1) card.classList.add('note');
    if (type === 2) card.classList.add('todo');
    if (noteIsTop(item)) card.classList.add('pinned');
    card.dataset.id = noteId(item);

    const topDiv = document.createElement('div');
    topDiv.className = 'blinko-card-top';
    // 类型徽标 + 时间
    const meta = TYPE_META[type] || TYPE_META[0];
    const badge = document.createElement('span');
    badge.className = 'type-badge ' + meta.cls;
    badge.title = msg('typePrefix', meta.label, '类型：' + meta.label);
    badge.innerHTML = meta.icon + `<span>${meta.label}</span>`;
    const leftMeta = document.createElement('div');
    leftMeta.className = 'blinko-card-meta';
    const timeEl = document.createElement('span');
    timeEl.className = 'blinko-time';
    const raw = item.createdAt || item.updatedAt;
    timeEl.textContent = displayTime(raw);
    timeEl.title = absoluteTime(raw);
    leftMeta.append(badge, timeEl);
    topDiv.appendChild(leftMeta);

    const tools = document.createElement('div');
    tools.className = 'card-tools';
    tools.append(
      makeToolBtn('📥', msg('archive', undefined, '归档'), async () => {
        if (await mutateNote('/api/v1/note/batch-update',
          { ids: [noteId(item)], type: -1, isArchived: true, isRecycle: null }, token)) loadNotes();
      }),
      makeToolBtn('🗑', msg('moveToTrash', undefined, '删除（移至回收站）'), async () => {
        if (!confirm(msg('confirmDeleteNote', undefined, '确定删除这条闪念？'))) return;
        if (await mutateNote('/api/v1/note/batch-trash', { ids: [noteId(item)] }, token)) loadNotes();
      })
    );
    topDiv.appendChild(tools);

    const atts = noteAttachments(item);
    if (atts.length) {
      const group = document.createElement('div');
      group.className = 'blinko-images';
      atts.forEach((att) => {
        const imgUrl = typeof att === 'string' ? att : (att.url || att.path || att.fileUrl);
        if (!imgUrl) return;
        // 只渲染图片附件；跳过 txt/pdf 等非图片（真实容器里有 story.txt）
        const mime = (typeof att === 'object' && att && att.type) ? String(att.type).toLowerCase() : '';
        const ext = (imgUrl.split('?')[0].match(/\.[a-z0-9]+$/i) || [''])[0].toLowerCase();
        const isImage = mime.startsWith('image/') || /^\.(png|jpe?g|gif|webp|bmp|svg|avif)$/.test(ext) || (!mime && !ext);
        if (!isImage) return;
        const img = document.createElement('img');
        img.className = 'blinko-img';
        img.dataset.src = imgUrl;
        img.alt = msg('flashImage', undefined, '闪念图片');
        img.onclick = async () => {
          const full = fixImageUrl(imgUrl, baseUrl());
          let blob = await getCachedImage(full);
          if (!blob && img.src) blob = await fetch(img.src).then((r) => r.blob()).catch(() => null);
          if (!blob) return;
          openLightbox(createObjectUrl(blob));
        };
        group.appendChild(img);
      });
      const expand = makeToolBtn('▾', msg('expandImages', undefined, '展开图片'), () => {
        const open = group.style.display === 'flex';
        group.style.display = open ? 'none' : 'flex';
        expand.textContent = open ? '▾' : '▴';
        if (!open) {
          group.querySelectorAll('img').forEach((img) => {
            if (!img.src && img.dataset.src) loadImage(img, img.dataset.src, token);
          });
        }
      });
      topDiv.insertBefore(expand, tools);
      // 图片组挂载到卡片（默认 display:none，点击箭头展开）
      card.appendChild(group);
    }
    card.appendChild(topDiv);

    const title = noteTitle(item);
    if (title) {
      const titleEl = document.createElement('div');
      titleEl.className = 'blinko-title';
      titleEl.textContent = title;
      card.appendChild(titleEl);
    }

    const content = noteBody(item);
    if (content.trim()) {
      const box = document.createElement('div');
      box.className = 'blinko-text';
      renderMarkdown(content, box);
      card.appendChild(box);
    }

    const tags = noteTags(item);
    if (tags.length) {
      const tagBox = document.createElement('div');
      tagBox.className = 'note-tags';
      tags.forEach((t) => {
        const tag = document.createElement('span');
        tag.className = 'note-tag';
        tag.textContent = '#' + t;
        tag.onclick = () => {
          const sel = $('tagFilter');
          if (sel && allTags.includes(t)) { sel.value = t; loadNotes(); }
        };
        tagBox.appendChild(tag);
      });
      card.appendChild(tagBox);
    }

    const comments = item.comments || item.replies || [];
    if (Array.isArray(comments) && comments.length) {
      const cBox = document.createElement('div');
      cBox.className = 'blinko-comments';
      comments.forEach((c) => {
        if (!c || typeof c !== 'object') return;
        const row = document.createElement('div');
        row.className = 'blinko-comment';
        const author = document.createElement('span');
        author.className = 'blinko-comment-author';
        author.textContent = (c.author || c.user || msg('anonymous', undefined, '匿名')) + ':';
        row.append(author, document.createTextNode(String(c.content || c.text || '')));
        cBox.appendChild(row);
      });
      card.appendChild(cBox);
    }
    return card;
  }

  function makeToolBtn(text, title, onClick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tool-btn';
    btn.textContent = text;
    btn.title = title;
    btn.onclick = onClick;
    return btn;
  }

  async function loadImage(img, imgUrl, token) {
    if (img.dataset.loaded === 'true') return;
    try {
      const full = fixImageUrl(imgUrl, baseUrl());
      let blob = await getCachedImage(full);
      if (!blob) {
        const res = await fetchWithTimeout(full, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
        if (!res.ok) throw new Error('image failed');
        blob = await res.blob();
        cacheImage(full, blob);
      }
      img.src = createObjectUrl(blob);
      img.dataset.loaded = 'true';
    } catch (e) {
      console.error('加载图片失败:', e);
      img.alt = msg('errImageFailed', undefined, '[图片加载失败]');
    }
  }

  // 图片灯箱：点击遮罩 / × 按钮 / Esc 均可关闭（替代原来无法关闭的 window.open 空白页）
  function openLightbox(src) {
    const box = $('imgLightbox');
    const big = $('imgLightboxImg');
    if (!box || !big) return;
    big.src = src;
    box.classList.add('open');
  }
  function closeLightbox() {
    const box = $('imgLightbox');
    const big = $('imgLightboxImg');
    if (!box) return;
    box.classList.remove('open');
    if (big) big.removeAttribute('src');
  }
  if ($('imgLightbox')) {
    $('imgLightbox').onclick = (e) => {
      // 点击图片本身不关闭；点击遮罩空白处或 × 按钮关闭
      if (e.target === $('imgLightbox') || e.target === $('imgLightboxClose')) closeLightbox();
    };
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && $('imgLightbox') && $('imgLightbox').classList.contains('open')) closeLightbox();
  });

  async function mutateNote(path, body, token) {
    try {
      await apiRequest(path, body, token);
      return true;
    } catch (e) {
      console.error('操作失败:', e);
      alert(msg('errOpFailed', undefined, '操作失败，请检查 Token 权限或网络连接。'));
      return false;
    }
  }

  async function toggleTodo(card, originalLine, checked) {
    if (!card) return;
    const item = notes.find((n) => String(noteId(n)) === String(card.dataset.id));
    if (!item) return;
    const next = String(noteContent(item)).split('\n').map((line) => {
      const m = line.match(/^(\s*[-*]\s+\[)([ xX])(\]\s*.*)$/);
      if (m && line === originalLine) return m[1] + (checked ? 'x' : ' ') + m[3];
      return line;
    }).join('\n');
    try {
      const token = await getToken();
      const res = await fetchWithTimeout(`${baseUrl()}/api/v1/note/upsert`, {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({ id: noteId(item), content: next, attachments: [] })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      item.content = next;
      loadNotes();
    } catch (e) {
      console.error('待办同步失败:', e);
      alert(msg('errTodoSyncFailed', undefined, '待办同步失败，请检查网络连接。'));
    }
  }

  async function quickPost() {
    const input = $('quickInput');
    const content = input.value.trim();
    if (!content) { alert(msg('errNoContent', undefined, '请输入内容！')); return; }
    if (!config.url) { alert(msg('errConfigureFirst', undefined, '请先在设置中配置 Blinko 服务。')); return; }
    const btn = $('quickSubmitBtn');
    btn.disabled = true;
    btn.textContent = msg('publishing', undefined, '发布中…');
    try {
      const token = await getToken();
      const res = await fetchWithTimeout(`${baseUrl()}/api/v1/note/upsert`, {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({ content, type: 0, attachments: [] })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      input.value = '';
      $('quickInputWrap').classList.remove('open');
      loadNotes();
    } catch (e) {
      console.error('发布失败:', e);
      alert(msg('errPublishFailed', undefined, '发布失败，请检查 Token 权限或网络连接。'));
    } finally {
      btn.disabled = false;
      btn.textContent = msg('publish', undefined, '发布');
    }
  }

  // ==================== 7. 设置面板 ====================
  function fillSettingsForm() {
    $('cfgTheme').value = settings.theme || 'auto';
    $('cfgBlur').value = settings.blur;
    $('cfgOverlay').value = settings.overlay;
    $('cfgRadius').value = settings.radius;
    $('cfgWidth').value = String(settings.width);
    $('cfgBlinkoCols').value = String(settings.blinkoCols);
    $('cfgShortcutCols').value = String(settings.shortcutCols);
    $('cfgIconMode').value = settings.iconMode;
    $('cfgOpenTarget').value = settings.openTarget;
    $('cfgShowName').value = settings.showName ? '1' : '0';
    $('cfgShowAdd').value = settings.showAdd ? '1' : '0';
    $('cfgShowBlinko').value = settings.showBlinko ? '1' : '0';
    $('cfgDataScope').value = settings.dataScope;
    $('cfgAutoRefresh').value = String(settings.autoRefresh);
    $('cfgTimeFormat').value = settings.timeFormat;
    $('cfgQuickPost').value = settings.quickPost ? '1' : '0';
    if ($('cfgLang')) $('cfgLang').value = settings.lang || 'auto';
    $('blinkoUrl').value = config.url || '';
    $('blinkoToken').value = config.token || '';
    $('blinkoUser').value = config.user || '';
    $('blinkoPass').value = '';
    $('blinkoLimit').value = String(config.limit);
    renderSiteList();
  }

  function readSettingsForm() {
    settings = {
      theme: $('cfgTheme').value,
      blur: clampInt($('cfgBlur').value, 0, 24, 12),
      overlay: clampInt($('cfgOverlay').value, 0, 60, 0),
      radius: clampInt($('cfgRadius').value, 4, 24, 14),
      width: clampInt($('cfgWidth').value, 800, 1280, 1080),
      blinkoCols: clampInt($('cfgBlinkoCols').value, 2, 4, 3),
      shortcutCols: clampInt($('cfgShortcutCols').value, 4, 8, 6),
      iconMode: $('cfgIconMode').value,
      openTarget: $('cfgOpenTarget').value,
      showName: $('cfgShowName').value === '1',
      showAdd: $('cfgShowAdd').value === '1',
      showBlinko: $('cfgShowBlinko').value === '1',
      dataScope: $('cfgDataScope').value,
      autoRefresh: clampInt($('cfgAutoRefresh').value, 0, 30, 0),
      timeFormat: $('cfgTimeFormat').value,
      quickPost: $('cfgQuickPost').value === '1',
      shortcutsLocked: settings.shortcutsLocked === true,
      lang: ($('cfgLang') && $('cfgLang').value) || settings.lang || 'auto'
    };
    const url = $('blinkoUrl').value.trim().replace(/\/$/, '');
    if (url) { try { new URL(url); } catch (_) { alert(msg('errBlinkoUrlFormat', undefined, 'Blinko 地址格式不正确！')); return false; } }
    config = {
      url,
      token: $('blinkoToken').value.trim(),
      user: $('blinkoUser').value.trim(),
      pass: '',
      limit: clampInt($('blinkoLimit').value, 1, 30, 6)
    };
    return true;
  }

  function scheduleAutoRefresh() {
    if (refreshTimer) { clearInterval(refreshTimer); refreshTimer = null; }
    if (settings.autoRefresh > 0) {
      refreshTimer = setInterval(() => loadNotes(), settings.autoRefresh * 60 * 1000);
    }
  }

  function renderSiteList() {
    const list = $('sitesList');
    if (!list) return;
    list.innerHTML = '';
    sites.forEach((s, i) => {
      const row = document.createElement('div');
      row.className = 'site-row';
      const drag = document.createElement('span');
      drag.className = 'drag';
      drag.textContent = '⠿';
      const info = document.createElement('div');
      info.className = 'info';
      const b = document.createElement('b');
      b.textContent = s.name || msg('unnamed', undefined, '未命名');
      const small = document.createElement('small');
      small.textContent = s.url || '';
      info.append(b, small);
      const del = document.createElement('button');
      del.textContent = '×';
      del.title = msg('del', undefined, '删除');
      del.onclick = () => { sites.splice(i, 1); writeJSON('custom_shortcuts', sites); renderSites(); renderSiteList(); };
      row.append(drag, info, del);
      list.appendChild(row);
    });
  }

  document.querySelectorAll('.settings-tab').forEach((tab) => {
    tab.onclick = () => {
      document.querySelectorAll('.settings-tab').forEach((t) => t.classList.remove('active'));
      document.querySelectorAll('.settings-section').forEach((s) => s.classList.remove('active'));
      tab.classList.add('active');
      $('sec-' + tab.dataset.tab).classList.add('active');
    };
  });

  if ($('openSettingsBtn')) $('openSettingsBtn').onclick = () => {
    fillSettingsForm();
    $('testStatus').textContent = '';
    blinkoModal.style.display = 'flex';
  };
  if ($('cancelBlinkoBtn')) $('cancelBlinkoBtn').onclick = () => { blinkoModal.style.display = 'none'; };
  if ($('saveBlinkoBtn')) $('saveBlinkoBtn').onclick = async () => {
    const btn = $('saveBlinkoBtn');
    const langBefore = settings.lang || 'auto';
    btn.disabled = true;
    btn.textContent = msg('saving', undefined, '保存中…');
    try {
      const urlBefore = config.url;
      const inputPass = $('blinkoPass').value.trim();
      if (!readSettingsForm()) return;
      // 账密仅用于本次换取令牌，不写入磁盘；换取失败则提示
      if (!config.token && config.url && config.user && inputPass) {
        const token = await fetchTokenWith(config.user, inputPass);
        if (token) config.token = token;
        else {
          alert(msg('errLoginFailed', undefined, '登录失败，请检查账号密码，或改用 API Token。'));
          return;
        }
      }
      writeJSON('newtab_settings', settings);
      writeJSON('blinko_config', config);
      // Language changed -> persist done above; reload so the shared engine re-renders
      // all static + dynamic UI in the newly chosen language (chrome.i18n can't switch live).
      if ((settings.lang || 'auto') !== langBefore) {
        location.reload();
        return;
      }
      if (config.url && config.url !== urlBefore) await ensureHostPermission(config.url);
      applyAppearance();
      renderSites();
      scheduleAutoRefresh();
      blinkoModal.style.display = 'none';
      loadNotes();
    } finally {
      btn.disabled = false;
      btn.textContent = msg('saveSettings', undefined, '保存设置');
    }
  };

  if ($('testConnBtn')) $('testConnBtn').onclick = async () => {
    const status = $('testStatus');
    status.className = 'status-line';
    status.textContent = msg('testConnecting', undefined, '测试中…');
    const url = $('blinkoUrl').value.trim().replace(/\/$/, '');
    if (!url) { status.className = 'status-line err'; status.textContent = msg('errFillUrlFirst', undefined, '请先填写服务地址'); return; }
    const token = $('blinkoToken').value.trim() || 'probe';
    try {
      const res = await fetchWithTimeout(`${url}/api/v1/tags/list`, { headers: authHeaders(token, false) });
      if (res.ok || res.status === 401) {
        status.className = 'status-line ok';
        status.textContent = res.ok ? msg('testOk', undefined, '✓ 连接成功，Token 有效') : msg('testReachableInvalid', undefined, '✓ 服务可达，但 Token 无效（请检查）');
      } else {
        status.className = 'status-line err';
        status.textContent = msg('testHttpErr', String(res.status), `✗ HTTP ${res.status}，请检查地址或 CORS 设置`);
      }
    } catch (e) {
      status.className = 'status-line err';
      status.textContent = msg('testConnFail', e.message, '✗ 连接失败：' + e.message);
    }
  };

  const BACKUP_VERSION = 2;
  if ($('exportSitesBtn')) $('exportSitesBtn').onclick = () => {
    // 完整备份：快捷方式 + 外观设置 + Blinko 配置 + 类型筛选。
    // 密码按安全设计不落盘，导出时强制清空 pass 字段。
    const configSafe = { ...config, pass: '' };
    const backup = {
      format: 'custom-newtab-backup',
      version: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      shortcuts: sites,
      settings: settings,
      blinkoConfig: configSafe,
      typeFilter: [...selectedTypes].sort()
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = createObjectUrl(blob);
    const d = new Date();
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    a.download = `newtab-backup-${stamp}.json`;
    a.click();
  };
  if ($('importSitesBtn')) $('importSitesBtn').onclick = () => $('importFile').click();
  if ($('importFile')) $('importFile').onchange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const langBeforeImport = settings.lang || 'auto';
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        let restored = 0;
        // 新版完整备份：{ format, version, shortcuts, settings, blinkoConfig, typeFilter }
        if (data && typeof data === 'object' && !Array.isArray(data) && data.format === 'custom-newtab-backup') {
          if (Array.isArray(data.shortcuts)) {
            sites = data.shortcuts.filter((s) => s && typeof s === 'object' && typeof s.url === 'string');
            writeJSON('custom_shortcuts', sites);
            restored++;
          }
          if (data.settings && typeof data.settings === 'object') {
            settings = { ...DEFAULT_SETTINGS, ...data.settings };
            writeJSON('newtab_settings', settings);
            restored++;
          }
          if (data.blinkoConfig && typeof data.blinkoConfig === 'object') {
            const c = { ...DEFAULT_CONFIG, ...data.blinkoConfig, pass: '' };
            config = c;
            writeJSON('blinko_config', c);
            restored++;
          }
          if (Array.isArray(data.typeFilter) && data.typeFilter.length) {
            const valid = data.typeFilter.map(Number).filter((n) => n === 0 || n === 1 || n === 2);
            if (valid.length) {
              selectedTypes = new Set(valid);
              writeJSON('note_type_filter', [...selectedTypes].sort());
              restored++;
            }
          }
        } else if (Array.isArray(data)) {
          // 兼容旧版：纯快捷方式数组
          sites = data.filter((s) => s && typeof s === 'object' && typeof s.url === 'string');
          writeJSON('custom_shortcuts', sites);
          restored++;
        } else {
          throw new Error('unrecognized format');
        }
        if (!restored) throw new Error('nothing to restore');
        applyAppearance();
        fillSettingsForm();
        syncTypeChips();
        scheduleAutoRefresh();
        renderSites();
        renderSiteList();
        loadNotes();
        alert(msg('importSuccess', String(restored), `导入成功！已恢复 ${restored} 类数据。`));
        // If the imported language differs from the current UI, reload so the shared
        // engine re-renders every static + dynamic string in the restored language.
        if ((settings.lang || 'auto') !== langBeforeImport) setTimeout(() => location.reload(), 400);
      } catch (_) { alert(msg('importFailed', undefined, '导入失败：JSON 格式不正确。')); }
    };
    reader.readAsText(file);
  };

  // ==================== 8. 工具栏交互 ====================
  if ($('quickToggleBtn')) $('quickToggleBtn').onclick = () => {
    if (!settings.quickPost) { alert(msg('errEnableQuickPost', undefined, '请先在设置中开启“首页快速发布”。')); return; }
    $('quickInputWrap').classList.toggle('open');
    if ($('quickInputWrap').classList.contains('open')) $('quickInput').focus();
  };
  if ($('quickCancelBtn')) $('quickCancelBtn').onclick = () => {
    $('quickInput').value = '';
    $('quickInputWrap').classList.remove('open');
  };
  if ($('quickSubmitBtn')) $('quickSubmitBtn').onclick = quickPost;
  if ($('quickInput')) $('quickInput').onkeydown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); quickPost(); }
  };
  if ($('refreshBtn')) $('refreshBtn').onclick = () => loadNotes();
  // 「快捷入口」标题锁定按钮：切换锁定状态（隐藏删除/拖拽/添加，防误删），即时生效并持久化
  if ($('lockShortcutsBtn')) $('lockShortcutsBtn').onclick = () => {
    settings.shortcutsLocked = !settings.shortcutsLocked;
    writeJSON('newtab_settings', settings);
    renderSites();
  };
  // 「闪念」标题右侧的主页按钮：打开 Blinko 主页（原每张卡片内的 ↗ 按钮已移除）
  if ($('openBlinkoHomeBtn')) $('openBlinkoHomeBtn').onclick = () => {
    if (!baseUrl()) { alert(msg('errSetUrlFirst', undefined, '请先配置 Blinko 服务地址')); return; }
    window.open(baseUrl(), '_blank', 'noopener,noreferrer');
  };
  if ($('tagFilter')) $('tagFilter').onchange = () => loadNotes();

  // 类型多选 chip：可多选，至少保留一个；最后一个不允许取消，抖动提示
  function syncTypeChips() {
    document.querySelectorAll('.type-chip').forEach((chip) => {
      chip.classList.toggle('active', selectedTypes.has(Number(chip.dataset.type)));
    });
  }
  syncTypeChips();
  document.querySelectorAll('.type-chip').forEach((chip) => {
    chip.onclick = () => {
      const t = Number(chip.dataset.type);
      if (selectedTypes.has(t)) {
        if (selectedTypes.size === 1) {
          // 至少选一个：抖动提示，不执行
          chip.classList.remove('shake');
          void chip.offsetWidth; // 触发重排以重播动画
          chip.classList.add('shake');
          setTimeout(() => chip.classList.remove('shake'), 300);
          return;
        }
        selectedTypes.delete(t);
      } else {
        selectedTypes.add(t);
      }
      writeJSON('note_type_filter', [...selectedTypes].sort());
      syncTypeChips();
      loadNotes();
    };
  });
  if ($('filterTopBtn')) $('filterTopBtn').onclick = () => {
    topOnly = !topOnly;
    $('filterTopBtn').classList.toggle('active', topOnly);
    loadNotes();
  };

  window.addEventListener('click', (e) => {
    if (e.target === siteModal) siteModal.style.display = 'none';
    if (e.target === blinkoModal) blinkoModal.style.display = 'none';
  });

  // ==================== 9. 初始化 ====================
  applyAppearance();
  renderSites();
  loadNotes();
  scheduleAutoRefresh();
});
