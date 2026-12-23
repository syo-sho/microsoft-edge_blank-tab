// Shared in-page i18n engine. Loaded BEFORE script.js.
//
// Two modes, driven by settings.lang (localStorage "newtab_settings"):
//   - 'auto' (default): defer entirely to chrome.i18n — the browser picks the UI
//     locale and falls back to manifest default_locale ("en"). No custom detection.
//   - an explicit lang (en/zh_CN/zh_TW/ja/ko) chosen in Settings > System:
//     chrome.i18n cannot switch at runtime, so we load _locales/<lang>/messages.json
//     once and render from that dictionary.
//
// Exposes window.I18N = { get, applyDom, ready, lang }. script.js awaits I18N.ready
// before building dynamic UI and resolves all text through I18N.get.
(function () {
  'use strict';
  if (typeof window === 'undefined') return;

  var DEFAULT = 'en';
  var SUPPORTED = ['en', 'zh_CN', 'zh_TW', 'ja', 'ko'];

  function storedLang() {
    try {
      var raw = localStorage.getItem('newtab_settings');
      var s = raw ? JSON.parse(raw) : null;
      var l = s && s.lang;
      return (l && l !== 'auto' && SUPPORTED.indexOf(l) !== -1) ? l : 'auto';
    } catch (_) { return 'auto'; }
  }

  // Mirror chrome.i18n substitution semantics for the local dictionary:
  //  1) named placeholders ($NAME$) resolved via entry.placeholders, whose content
  //     may itself reference positional args ($1, $2, ...);
  //  2) any remaining positional $1..$n replaced directly from substitutions.
  function positional(str, arr) {
    return String(str).replace(/\$(\d+)/g, function (_, d) {
      var v = arr[Number(d) - 1];
      return v == null ? '' : String(v);
    });
  }
  function fmt(message, placeholders, substitutions) {
    var arr = substitutions == null ? [] : (Array.isArray(substitutions) ? substitutions : [substitutions]);
    var out = String(message);
    if (placeholders) {
      Object.keys(placeholders).forEach(function (name) {
        var content = placeholders[name] && placeholders[name].content;
        if (content == null) return;
        var resolved = positional(content, arr);
        var safe = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        out = out.replace(new RegExp('\\$' + safe + '\\$', 'gi'), resolved);
      });
    }
    return positional(out, arr);
  }

  function chromeMsg(key, substitutions) {
    try {
      if (typeof chrome !== 'undefined' && chrome.i18n && chrome.i18n.getMessage) {
        return chrome.i18n.getMessage(key, substitutions) || '';
      }
    } catch (_) {}
    return '';
  }

  var I18N = {
    lang: 'auto',
    _dict: null,
    get: function (key, substitutions) {
      // 'auto' (or dictionary not yet loaded) -> browser i18n.
      if (I18N.lang === 'auto' || !I18N._dict) {
        var c = chromeMsg(key, substitutions);
        if (c) return c;
      }
      var entry = I18N._dict && I18N._dict[key];
      if (entry && typeof entry.message === 'string') return fmt(entry.message, entry.placeholders, substitutions);
      // last-resort: whatever chrome.i18n can give (may be empty outside an extension).
      return chromeMsg(key, substitutions);
    },
    applyDom: function () {
      if (!document) return;
      document.querySelectorAll('[data-i18n]').forEach(function (el) {
        var key = el.getAttribute('data-i18n');
        // <option data-i18n="colN" value="3"> -> feed value into $1.
        var v = el.value
          ? (I18N.get(key, el.value) || I18N.get(key))
          : I18N.get(key);
        if (v) el.textContent = v;
      });
      document.querySelectorAll('[data-i18n-title]').forEach(function (el) {
        var v = I18N.get(el.getAttribute('data-i18n-title')); if (v) el.setAttribute('title', v);
      });
      document.querySelectorAll('[data-i18n-placeholder]').forEach(function (el) {
        var v = I18N.get(el.getAttribute('data-i18n-placeholder')); if (v) el.setAttribute('placeholder', v);
      });
      document.querySelectorAll('[data-i18n-alt]').forEach(function (el) {
        var v = I18N.get(el.getAttribute('data-i18n-alt')); if (v) el.setAttribute('alt', v);
      });
      document.querySelectorAll('[data-i18n-aria-label]').forEach(function (el) {
        var v = I18N.get(el.getAttribute('data-i18n-aria-label')); if (v) el.setAttribute('aria-label', v);
      });
    },
    ready: Promise.resolve()
  };

  I18N.lang = storedLang();

  if (I18N.lang !== 'auto') {
    // Relative to the extension root (index.html lives there too).
    I18N.ready = fetch('_locales/' + I18N.lang + '/messages.json')
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { if (j && typeof j === 'object') I18N._dict = j; })
      .catch(function () {})
      .then(function () { I18N.applyDom(); });
  } else {
    I18N.ready = Promise.resolve().then(function () { I18N.applyDom(); });
  }

  window.I18N = I18N;
})();
