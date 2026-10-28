document.addEventListener('DOMContentLoaded', () => {

  // ==================== 1. 快捷卡片邏輯 ====================
  const defaultSites = [
    { name: "Bilibili", url: "https://www.bilibili.com", icon: "" },
    { name: "GitHub", url: "https://github.com", icon: "" },
    { name: "V2EX", url: "https://v2ex.com", icon: "" }
  ];

  let sites = JSON.parse(localStorage.getItem('custom_shortcuts')) || defaultSites;

  const container = document.getElementById('gridContainer');
  const siteModal = document.getElementById('siteModal');
  const siteNameInput = document.getElementById('siteName');
  const siteUrlInput = document.getElementById('siteUrl');

  function saveToStorage() {
    localStorage.setItem('custom_shortcuts', JSON.stringify(sites));
  }

  async function fetchIconAsBase64(url) {
    try {
      const domain = new URL(url).hostname;
      const faviconUrl = `https://www.google.com/s2/favicons?domain=${domain}&sz=64`;
      const response = await fetch(faviconUrl);
      const blob = await response.blob();
      return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result);
        reader.onerror = () => resolve('');
        reader.readAsDataURL(blob);
      });
    } catch (e) {
      return '';
    }
  }

  function renderSites() {
    if (!container) return;
    container.innerHTML = '';
    sites.forEach((site, index) => {
      const card = document.createElement('a');
      card.className = 'shortcut-card';
      card.href = site.url;

      const img = document.createElement('img');
      if (site.icon) {
        img.src = site.icon;
      } else {
        img.style.display = 'none';
        const fallback = document.createElement('div');
        fallback.style.cssText = 'width:32px;height:32px;margin-bottom:8px;background:#cbd5e0;border-radius:6px;display:flex;align-items:center;justify-content:center;font-weight:bold;color:#4a5568;';
        fallback.textContent = site.name.charAt(0).toUpperCase();
        card.insertBefore(fallback, card.firstChild);
      }

      const span = document.createElement('span');
      span.textContent = site.name;

      const delBtn = document.createElement('button');
      delBtn.className = 'delete-btn';
      delBtn.innerHTML = '&times;';
      delBtn.onclick = (e) => {
        e.preventDefault();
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
    addBtn.innerHTML = `<div class="add-icon">+</div><span>添加快捷方式</span>`;
    addBtn.onclick = () => {
      siteNameInput.value = '';
      siteUrlInput.value = '';
      siteModal.style.display = 'flex';
      siteNameInput.focus();
    };
    container.appendChild(addBtn);
  }

  const saveSiteBtn = document.getElementById('saveSiteBtn');
  if (saveSiteBtn) {
    saveSiteBtn.onclick = async () => {
      const name = siteNameInput.value.trim();
      let url = siteUrlInput.value.trim();
      if (!name || !url) { alert('请输入名称和网址！'); return; }
      if (!/^https?:\/\//i.test(url)) { url = 'https://' + url; }

      saveSiteBtn.textContent = '获取图标中...';
      saveSiteBtn.disabled = true;

      const base64Icon = await fetchIconAsBase64(url);
      sites.push({ name, url, icon: base64Icon });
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


  // ==================== 2. IndexedDB 圖片緩存工具 ====================
  const DB_NAME = 'BlinkoNewTabDB';
  const STORE_NAME = 'imageCache';

  function openDB() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = (e) => resolve(e.target.result);
      request.onerror = (e) => reject(e.target.error);
    });
  }

  async function getCachedImage(url) {
    try {
      const db = await openDB();
      return new Promise((resolve) => {
        const transaction = db.transaction(STORE_NAME, 'readonly');
        const store = transaction.objectStore(STORE_NAME);
        const request = store.get(url);
        request.onsuccess = (e) => resolve(e.target.result || null);
        request.onerror = () => resolve(null);
      });
    } catch (e) {
      return null;
    }
  }

  async function cacheImage(url, blob) {
    try {
      const db = await openDB();
      const transaction = db.transaction(STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORE_NAME);
      store.put(blob, url);
    } catch (e) {
      console.error('緩存圖片失敗:', e);
    }
  }


  // ==================== 3. Blinko 閃念邏輯 ====================
  const blinkoModal = document.getElementById('blinkoModal');
  const col1 = document.getElementById('blinkoCol1');
  const col2 = document.getElementById('blinkoCol2');

  let blinkoConfig = JSON.parse(localStorage.getItem('blinko_config')) || {
    url: '',
    token: '',
    user: '',
    pass: '',
    limit: 6
  };

  async function getBlinkoToken() {
    if (blinkoConfig.token) return blinkoConfig.token;
    if (blinkoConfig.user && blinkoConfig.pass) {
      try {
        const res = await fetch(`${blinkoConfig.url.replace(/\/$/, '')}/api/v1/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: blinkoConfig.user, password: blinkoConfig.pass })
        });
        const data = await res.json();
        return data.access_token || data.token || (data.data && data.data.token);
      } catch (e) {
        console.error('Blinko 登录失败:', e);
        return null;
      }
    }
    return null;
  }

  function formatDate(dateStr) {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    const pad = (n) => (n < 10 ? '0' + n : n);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function fixImageUrl(path, baseUrl) {
    if (!path) return '';
    if (/^https?:\/\//i.test(path) || path.startsWith('data:image')) return path;
    const cleanBase = baseUrl.replace(/\/$/, '');
    const cleanPath = path.startsWith('/') ? path : '/' + path;
    return cleanBase + cleanPath;
  }

  async function loadAuthenticatedImage(imgElement, imgUrl, baseUrl, token) {
    if (imgElement.dataset.loaded === 'true') return;

    try {
      const fullUrl = fixImageUrl(imgUrl, baseUrl);
      let blob = await getCachedImage(fullUrl);

      if (!blob) {
        const headers = {};
        if (token) {
          headers['Authorization'] = `Bearer ${token}`;
        }

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 6000);

        const res = await fetch(fullUrl, { headers, signal: controller.signal });
        clearTimeout(timeoutId);

        if (!res.ok) throw new Error('Image fetch failed');
        
        blob = await res.blob();
        cacheImage(fullUrl, blob);
      }

      const objectUrl = URL.createObjectURL(blob);
      imgElement.src = objectUrl;
      imgElement.dataset.loaded = 'true';

    } catch (e) {
      console.error('加载图片失败:', e);
      imgElement.alt = '[图片加载失败]';
    }
  }

  async function loadBlinkoNotes() {
    if (!col1 || !col2) return;
    if (!blinkoConfig.url) {
      col1.innerHTML = `<div style="font-size:13px; color:#a0aec0; padding:20px;">未配置 Blinko 服务，点击右上角 ⚙️ 按钮进行配置</div>`;
      col2.innerHTML = '';
      return;
    }

    col1.innerHTML = `<div style="font-size:13px; color:#a0aec0; padding:20px;">加载闪念中...</div>`;
      col2.innerHTML = '';

    try {
      const token = await getBlinkoToken();
      const headers = { 'Content-Type': 'application/json' };
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const limit = parseInt(blinkoConfig.limit) || 6;
      const baseUrl = blinkoConfig.url.replace(/\/$/, '');

      const res = await fetch(`${baseUrl}/api/v1/note/list`, {
        method: 'POST',
        headers: headers,
        body: JSON.stringify({ page: 1, size: limit, type: 0, isArchived: false, isRecycle: false })
      });

      if (!res.ok) throw new Error(`HTTP Error ${res.status}`);

      const resData = await res.json();
      const notes = resData.data || resData.list || resData;

      if (!Array.isArray(notes) || notes.length === 0) {
        col1.innerHTML = `<div style="font-size:13px; color:#a0aec0; padding:20px;">暂无闪念动态</div>`;
        return;
      }

      col1.innerHTML = '';
      col2.innerHTML = '';

      notes.slice(0, limit).forEach((item, index) => {
        const card = document.createElement('div');
        card.className = 'blinko-card';

        const topDiv = document.createElement('div');
        topDiv.className = 'blinko-card-top';
        const timeStr = formatDate(item.createdAt || item.updatedAt);
        topDiv.innerHTML = `<span class="blinko-time">${timeStr}</span>`;

        const attachments = item.attachments || item.images || item.files || [];
        const hasImages = Array.isArray(attachments) && attachments.length > 0;

        let expandBtn = null;
        if (hasImages) {
          expandBtn = document.createElement('button');
          expandBtn.className = 'expand-icon-btn';
          expandBtn.title = '展开图片';
          expandBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>`;
          topDiv.appendChild(expandBtn);
        }

        card.appendChild(topDiv);

        if (item.title) {
          const titleDiv = document.createElement('div');
          titleDiv.className = 'blinko-title';
          titleDiv.textContent = item.title;
          card.appendChild(titleDiv);
        }

        if (item.content) {
          const textDiv = document.createElement('div');
          textDiv.className = 'blinko-text';
          textDiv.textContent = item.content;
          card.appendChild(textDiv);
        }

        let imgGroup = null;
        if (hasImages) {
          imgGroup = document.createElement('div');
          imgGroup.className = 'blinko-images';

          attachments.forEach(att => {
            const imgUrl = typeof att === 'string' ? att : (att.url || att.path || att.fileUrl);
            if (imgUrl) {
              const img = document.createElement('img');
              img.className = 'blinko-img';
              img.dataset.src = imgUrl; 
              
              // 點擊圖片放大：通過新視窗動態寫入 HTML 繞過擴充功能安全限制
              img.onclick = async () => {
                const fullUrl = fixImageUrl(imgUrl, baseUrl);
                let blob = await getCachedImage(fullUrl);
                if (!blob && img.src) {
                  blob = await fetch(img.src).then(r => r.blob()).catch(() => null);
                }
                if (blob) {
                  const objectUrl = URL.createObjectURL(blob);
                  const newWindow = window.open('', '_blank');
                  if (newWindow) {
                    newWindow.document.write(`
                      <!DOCTYPE html>
                      <html>
                      <head><meta charset="utf-8"><title>查看大图</title></head>
                      <body style="margin:0;background:#121212;display:flex;align-items:center;justify-content:center;height:100vh;">
                        <img src="${objectUrl}" style="max-width:100%;max-height:100%;object-fit:contain;">
                      </body>
                      </html>
                    `);
                    newWindow.document.close();
                  }
                }
              };

              imgGroup.appendChild(img);
            }
          });

          card.appendChild(imgGroup);

          let isExpanded = false;
          expandBtn.onclick = () => {
            isExpanded = !isExpanded;
            if (isExpanded) {
              imgGroup.style.display = 'flex';
              expandBtn.classList.add('expanded');
              expandBtn.title = '收起图片';

              const imgElements = imgGroup.querySelectorAll('img');
              imgElements.forEach(img => {
                if (!img.src && img.dataset.src) {
                  loadAuthenticatedImage(img, img.dataset.src, baseUrl, token);
                }
              });
            } else {
              imgGroup.style.display = 'none';
              expandBtn.classList.remove('expanded');
              expandBtn.title = '展开图片';
            }
          };
        }

        const comments = item.comments || item.replies || [];
        if (Array.isArray(comments) && comments.length > 0) {
          const commentsDiv = document.createElement('div');
          commentsDiv.className = 'blinko-comments';

          comments.forEach(c => {
            const cBox = document.createElement('div');
            cBox.className = 'blinko-comment';
            const author = c.author || c.user || 'syo';
            const cContent = c.content || c.text || '';
            cBox.innerHTML = `<span class="blinko-comment-author">${author}:</span>${cContent.replace(/</g, "&lt;").replace(/>/g, "&gt;")}`;
            commentsDiv.appendChild(cBox);
          });

          card.appendChild(commentsDiv);
        }

        if (index % 2 === 0) {
          col1.appendChild(card);
        } else {
          col2.appendChild(card);
        }
      });

    } catch (err) {
      console.error('Blinko 接口异常:', err);
      col1.innerHTML = `<div style="font-size:13px; color:#e53e3e; padding:20px;">无法连接到 Blinko，请检查配置或 CORS 跨域设置。</div>`;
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
      document.getElementById('blinkoPass').value = blinkoConfig.pass || '';
      document.getElementById('blinkoLimit').value = blinkoConfig.limit || 6;
      blinkoModal.style.display = 'flex';
    };
  }

  if (cancelBlinkoBtn) {
    cancelBlinkoBtn.onclick = () => {
      blinkoModal.style.display = 'none';
    };
  }

  if (saveBlinkoBtn) {
    saveBlinkoBtn.onclick = () => {
      blinkoConfig.url = document.getElementById('blinkoUrl').value.trim();
      blinkoConfig.token = document.getElementById('blinkoToken').value.trim();
      blinkoConfig.user = document.getElementById('blinkoUser').value.trim();
      blinkoConfig.pass = document.getElementById('blinkoPass').value.trim();
      blinkoConfig.limit = parseInt(document.getElementById('blinkoLimit').value.trim()) || 6;

      localStorage.setItem('blinko_config', JSON.stringify(blinkoConfig));
      blinkoModal.style.display = 'none';
      loadBlinkoNotes();
    };
  }

  window.onclick = (e) => {
    if (e.target === siteModal) siteModal.style.display = 'none';
    if (e.target === blinkoModal) blinkoModal.style.display = 'none';
  };

  renderSites();
  loadBlinkoNotes();

});