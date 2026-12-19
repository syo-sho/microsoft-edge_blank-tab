'use strict';

document.addEventListener('DOMContentLoaded', () => {

  // ==================== 通用工具 ====================
  const DEFAULT_SITES = [
    { name: 'Bilibili', url: 'https://www.bilibili.com', icon: '' },
    { name: 'GitHub', url: 'https://github.com', icon: '' },
    { name: 'V2EX', url: 'https://v2ex.com', icon: '' }
  ];
  const DEFAULT_BLINKO = { url: '', token: '', user: '', pass: '', limit: 6 };
  const MAX_LIMIT = 30;

  function clampLimit(v) {
    const n = parseInt(v, 10);
    return Number.isFinite(n) ? Math.min(MAX_LIMIT, Math.max(1, n)) : 6;
  }

  function readArray(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) return fallback.slice();
      const val = JSON.parse(raw);
      return Array.isArray(val) ? val : fallback.slice();
    } catch (_) {
      return fallback.slice();
    }
  }

  function readObject(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) return { ...fallback };
      const val = JSON.parse(raw);
      return (val && typeof val === 'object' && !Array.isArray(val))
        ? { ...fallback, ...val }
        : { ...fallback };
    } catch (_) {
      return { ...fallback };
    }
  }

  function writeStorage(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      console.error('存储写入失败（可能超出配额）:', e);
      return false;
    }
  }

  // 统一管理 blob URL，重渲染时释放，避免内存泄漏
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

  // 按需申请跨域权限（对应 manifest 的 optional_host_permissions）
  async function ensureHostPermission(url) {
    try {
      const origin = new URL(url).origin + '/*';
      if (await chrome.permissions.contains({ origins: [origin] })) return true;
      return await chrome.permissions.request({ origins: [origin] });
    } catch (_) {
      return false; // 无权限 API 时回退到依赖服务端 CORS
    }
  }

  // ==================== 1. 快捷卡片 ====================
  let sites = readArray('custom_shortcuts', DEFAULT_SITES);
  const container = document.getElementById('gridContainer');
  const siteModal = document.getElementById('siteModal');
  const siteNameInput = document.getElementById('siteName');
  const siteUrlInput = document.getElementById('siteUrl');

  function saveToStorage() {
    return writeStorage('custom_shortcuts', sites);
  }

  async function fetchIconAsBase64(url) {
    try {
      const domain = new URL(url).hostname;
      const res = await fetchWithTimeout(
        `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`,
        {}, 6000
      );
      if (!res.ok) return '';
      const blob = await res.blob();
      return await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result || '');
        reader.onerror = () => resolve('');
        reader.readAsDataURL(blob);
      });
    } catch (_) {
      return '';
    }
  }

  function renderSites() {
    if (!container) return;
    container.innerHTML = '';

    sites.forEach((site, index) => {
      if (!site || typeof site !== 'object') return;
      const name = (typeof site.name === 'string' && site.name) ? site.name : '未命名';
      let url = typeof site.url === 'string' ? site.url : '';
      try { new URL(url); } catch (_) { url = '#'; }

      const card = document.createElement('a');
      card.className = 'shortcut-card';
      card.href = url;

      const img = document.createElement('img');
      if (site.icon) {
        img.src = site.icon;
      } else {
        img.style.display = 'none';
        const fallback = document.createElement('div');
        fallback.style.cssText = 'width:32px;height:32px;margin-bottom:8px;background:#cbd5e0;border-radius:6px;display:flex;align-items:center;justify-content:center;font-weight:bold;color:#4a5568;';
        fallback.textContent = name.charAt(0).toUpperCase();
        card.insertBefore(fallback, card.firstChild);
      }

      const span = document.createElement('span');
      span.textContent = name;

      const delBtn = document.createElement('button');
      delBtn.className = 'delete-btn';
      delBtn.type = 'button';
      delBtn.textContent = '×';
      delBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        sites.splice(index, 1);
        saveToStorage();
        renderSites();
      };

      card.appendChild(img);
      card.appendChild(span);
      card.appendChild(delBtn);
      container.appendChild(card);
    });

    const addBtn = document.createElement('div');
    addBtn.className = 'shortcut-card add-btn';
    // 静态字符串，无外部输入，安全
    addBtn.innerHTML = '<div class="add-icon">+</div><span>添加快捷方式</span>';
    addBtn.onclick = () => {
      siteNameInput.value = '';
      siteUrlInput.value = '';
      siteModal.style.display = 'flex';
      siteNameInput.focus();
    };
    container.appendChild(addBtn);
  }

  const saveSiteBtn = document.getElementById('saveSiteBtn');
  if (saveSiteBtn && siteNameInput && siteUrlInput) {
    saveSiteBtn.onclick = async () => {
      const name = siteNameInput.value.trim();
      let url = siteUrlInput.value.trim();
      if (!name || !url) { alert('请输入名称和网址！'); return; }
      if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
      try { new URL(url); } catch (_) { alert('网址格式不正确！'); return; }

      saveSiteBtn.textContent = '获取图标中…';
      saveSiteBtn.disabled = true;
      const icon = await fetchIconAsBase64(url);
      sites.push({ name, url, icon });
      saveToStorage();
      saveSiteBtn.textContent = '保存';
      saveSiteBtn.disabled = false;
      renderSites();
      siteModal.style.display = 'none';
    };
  }

  const cancelSiteBtn = document.getElementById('cancelSiteBtn');
  if (cancelSiteBtn) {
    cancelSiteBtn.onclick = () => { siteModal.style.display = 'none'; };
  }

  // ==================== 2. IndexedDB 图片缓存 ====================
  const DB_NAME = 'BlinkoNewTabDB';
  const STORE_NAME = 'imageCache';
  let dbPromise = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => { dbPromise = null; reject(req.error); };
      req.onblocked = () => { dbPromise = null; reject(new Error('IndexedDB blocked')); };
    });
    return dbPromise;
  }

  async function getCachedImage(url) {
    try {
      const db = await openDB();
      return await new Promise((resolve) => {
        const req = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(url);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
    } catch (_) {
      return null;
    }
  }

  async function cacheImage(url, blob) {
    try {
      const db = await openDB();
      db.transaction(STORE_NAME, 'readwrite').objectStore(STORE_NAME).put(blob, url);
    } catch (e) {
      console.error('缓存图片失败:', e);
    }
  }

  // ==================== 3. Blinko 闪念 ====================
  const blinkoModal = document.getElementById('blinkoModal');
  const col1 = document.getElementById('blinkoCol1');
  const col2 = document.getElementById('blinkoCol2');

  let blinkoConfig = readObject('blinko_config', DEFAULT_BLINKO);
  blinkoConfig.limit = clampLimit(blinkoConfig.limit);
  // 安全加固：不在磁盘保留明文密码，并清理历史遗留
  if (blinkoConfig.pass) {
    blinkoConfig.pass = '';
    writeStorage('blinko_config', blinkoConfig);
  }

  let loadSeq = 0; // 竞态控制：仅接受最后一次请求的结果

  function formatDate(dateStr) {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return ''; // 非法日期不再原样输出
    const pad = (n) => (n < 10 ? '0' + n : '' + n);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function fixImageUrl(path, baseUrl) {
    if (!path) return '';
    if (/^https?:\/\//i.test(path) || path.startsWith('data:image')) return path;
    const cleanBase = String(baseUrl).replace(/\/$/, '');
    const cleanPath = path.startsWith('/') ? path : '/' + path;
    return cleanBase + cleanPath;
  }

  async function fetchBlinkoToken(baseUrl, user, pass) {
    try {
      const res = await fetchWithTimeout(`${baseUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: user, password: pass })
      });
      if (!res.ok) return null;
      const data = await res.json();
      return data.access_token || data.token || (data.data && data.data.token) || null;
    } catch (e) {
      console.error('Blinko 登录失败:', e);
      return null;
    }
  }

  async function loadAuthenticatedImage(imgElement, imgUrl, baseUrl, token) {
    if (imgElement.dataset.loaded === 'true') return;
    try {
      const fullUrl = fixImageUrl(imgUrl, baseUrl);
      let blob = await getCachedImage(fullUrl);
      if (!blob) {
        const headers = token ? { Authorization: `Bearer ${token}` } : {};
        const res = await fetchWithTimeout(fullUrl, { headers });
        if (!res.ok) throw new Error('Image fetch failed');
        blob = await res.blob();
        cacheImage(fullUrl, blob);
      }
      imgElement.src = createObjectUrl(blob);
      imgElement.dataset.loaded = 'true';
    } catch (e) {
      console.error('加载图片失败:', e);
      imgElement.alt = '[图片加载失败]';
    }
  }

  function setPlaceholder(text, color = '#a0aec0') {
    if (col1) col1.innerHTML = '';
    if (col2) col2.innerHTML = '';
    if (!col1) return;
    const div = document.createElement('div');
    div.style.cssText = `font-size:13px;color:${color};padding:20px;`;
    div.textContent = text;
    col1.appendChild(div);
  }

  async function loadBlinkoNotes() {
    if (!col1 || !col2) return;
    const seq = ++loadSeq;
    if (!blinkoConfig.url) {
      setPlaceholder('未配置 Blinko 服务，点击右上角 ⚙️ 按钮进行配置');
      return;
    }
    setPlaceholder('加载闪念中…');

    try {
      const baseUrl = blinkoConfig.url.replace(/\/$/, '');
      const headers = { 'Content-Type': 'application/json' };
      if (blinkoConfig.token) headers.Authorization = `Bearer ${blinkoConfig.token}`;

      const res = await fetchWithTimeout(`${baseUrl}/api/v1/note/list`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          page: 1,
          size: clampLimit(blinkoConfig.limit),
          type: 0,
          isArchived: false,
          isRecycle: false
        })
      });
      if (seq !== loadSeq) return; // 已被更新的请求取代，丢弃过期响应
      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      const resData = await res.json();
      const notes = resData.data || resData.list || resData;
      if (!Array.isArray(notes) || notes.length === 0) {
        setPlaceholder('暂无闪念动态');
        return;
      }

      revokeAllObjectUrls();
      col1.innerHTML = '';
      col2.innerHTML = '';

      notes.slice(0, clampLimit(blinkoConfig.limit)).forEach((item, index) => {
        if (!item || typeof item !== 'object') return;

        const card = document.createElement('div');
        card.className = 'blinko-card';

        const topDiv = document.createElement('div');
        topDiv.className = 'blinko-card-top';
        const timeSpan = document.createElement('span');
        timeSpan.className = 'blinko-time';
        timeSpan.textContent = formatDate(item.createdAt || item.updatedAt);
        topDiv.appendChild(timeSpan);

        const attachments = item.attachments || item.images || item.files || [];
        const hasImages = Array.isArray(attachments) && attachments.length > 0;
        let expandBtn = null;

        if (hasImages) {
          expandBtn = document.createElement('button');
          expandBtn.type = 'button';
          expandBtn.className = 'expand-icon-btn';
          expandBtn.title = '展开图片';
          expandBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>';
          topDiv.appendChild(expandBtn);
        }
        card.appendChild(topDiv);

        if (item.title) {
          const titleDiv = document.createElement('div');
          titleDiv.className = 'blinko-title';
          titleDiv.textContent = typeof item.title === 'string' ? item.title : String(item.title);
          card.appendChild(titleDiv);
        }
        if (item.content) {
          const textDiv = document.createElement('div');
          textDiv.className = 'blinko-text';
          textDiv.textContent = typeof item.content === 'string' ? item.content : JSON.stringify(item.content);
          card.appendChild(textDiv);
        }

        if (hasImages) {
          const imgGroup = document.createElement('div');
          imgGroup.className = 'blinko-images';

          attachments.forEach((att) => {
            const imgUrl = typeof att === 'string' ? att : (att && (att.url || att.path || att.fileUrl));
            if (!imgUrl) return;
            const img = document.createElement('img');
            img.className = 'blinko-img';
            img.dataset.src = imgUrl;

            img.onclick = async () => {
              const fullUrl = fixImageUrl(imgUrl, baseUrl);
              let blob = await getCachedImage(fullUrl);
              if (!blob && img.src) {
                blob = await fetch(img.src).then((r) => r.blob()).catch(() => null);
              }
              if (!blob) return;
              const objectUrl = createObjectUrl(blob);
              const win = window.open('', '_blank');
              if (!win) return;
              win.document.title = '查看大图';
              win.document.body.style.cssText = 'margin:0;background:#121212;display:flex;align-items:center;justify-content:center;height:100vh;';
              const bigImg = win.document.createElement('img');
              bigImg.src = objectUrl;
              bigImg.style.cssText = 'max-width:100%;max-height:100%;object-fit:contain;';
              win.document.body.appendChild(bigImg);
            };

            imgGroup.appendChild(img);
          });
          card.appendChild(imgGroup);

          let isExpanded = false;
          expandBtn.onclick = () => {
            isExpanded = !isExpanded;
            imgGroup.style.display = isExpanded ? 'flex' : 'none';
            expandBtn.classList.toggle('expanded', isExpanded);
            expandBtn.title = isExpanded ? '收起图片' : '展开图片';
            if (isExpanded) {
              imgGroup.querySelectorAll('img').forEach((el) => {
                if (!el.src && el.dataset.src) {
                  loadAuthenticatedImage(el, el.dataset.src, baseUrl, blinkoConfig.token);
                }
              });
            }
          };
        }

        const comments = item.comments || item.replies || [];
        if (Array.isArray(comments) && comments.length > 0) {
          const commentsDiv = document.createElement('div');
          commentsDiv.className = 'blinko-comments';
          comments.forEach((c) => {
            if (!c || typeof c !== 'object') return;
            const cBox = document.createElement('div');
            cBox.className = 'blinko-comment';
            const author = c.author || c.user || 'syo';
            const content = c.content || c.text || '';
            // 全部使用 textContent，杜绝 XSS
            const authorSpan = document.createElement('span');
            authorSpan.className = 'blinko-comment-author';
            authorSpan.textContent = (typeof author === 'string' ? author : String(author)) + ':';
            cBox.appendChild(authorSpan);
            cBox.appendChild(document.createTextNode(typeof content === 'string' ? content : String(content)));
            commentsDiv.appendChild(cBox);
          });
          card.appendChild(commentsDiv);
        }

        (index % 2 === 0 ? col1 : col2).appendChild(card);
      });
    } catch (err) {
      console.error('Blinko 接口异常:', err);
      if (seq === loadSeq) {
        setPlaceholder('无法连接到 Blinko，请检查配置或 CORS 设置。', '#e53e3e');
      }
    }
  }

  const openSettingsBtn = document.getElementById('openSettingsBtn');
  const cancelBlinkoBtn = document.getElementById('cancelBlinkoBtn');
  const saveBlinkoBtn = document.getElementById('saveBlinkoBtn');

  if (openSettingsBtn) {
    openSettingsBtn.onclick = () => {
      document.getElementById('blinkoUrl').value = blinkoConfig.url || '';
      document.getElementById('blinkoToken').value = blinkoConfig.token || '';
      document.getElementById('blinkoUser').value = blinkoConfig.user || '';
      document.getElementById('blinkoPass').value = '';
      document.getElementById('blinkoLimit').value = blinkoConfig.limit || 6;
      blinkoModal.style.display = 'flex';
    };
  }

  if (cancelBlinkoBtn) {
    cancelBlinkoBtn.onclick = () => { blinkoModal.style.display = 'none'; };
  }

  if (saveBlinkoBtn) {
    saveBlinkoBtn.onclick = async () => {
      const url = document.getElementById('blinkoUrl').value.trim().replace(/\/$/, '');
      const tokenInput = document.getElementById('blinkoToken').value.trim();
      const user = document.getElementById('blinkoUser').value.trim();
      const pass = document.getElementById('blinkoPass').value.trim();
      const limit = clampLimit(document.getElementById('blinkoLimit').value.trim());

      if (url) {
        try { new URL(url); } catch (_) { alert('Blinko 地址格式不正确！'); return; }
      }

      let token = tokenInput;
      // 账密仅用于在本次保存时换取 token，不写入磁盘
      if (!token && url && user && pass) {
        saveBlinkoBtn.textContent = '登录中…';
        saveBlinkoBtn.disabled = true;
        token = await fetchBlinkoToken(url, user, pass);
        saveBlinkoBtn.textContent = '保存配置';
        saveBlinkoBtn.disabled = false;
        if (!token) { alert('登录失败，请检查账号密码，或改用 API Token。'); return; }
      }

      blinkoConfig = { url, token, user, pass: '', limit };
      writeStorage('blinko_config', blinkoConfig);
      blinkoModal.style.display = 'none';

      if (url) await ensureHostPermission(url);
      loadBlinkoNotes();
    };
  }

  window.addEventListener('click', (e) => {
    if (e.target === siteModal) siteModal.style.display = 'none';
    if (e.target === blinkoModal) blinkoModal.style.display = 'none';
  });

  renderSites();
  loadBlinkoNotes();
});
