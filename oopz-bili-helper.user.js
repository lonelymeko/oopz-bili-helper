// ==UserScript==
// @name         OOPZ B站放映室助手 (直链 + 信息 + 弹幕)
// @namespace    https://oopz.lonelymeko.top/
// @version      1.0.0
// @description  一键解析并复制 B 站视频直链、视频信息与弹幕包 (OOPZ_BILI_V1)，无缝粘贴到 OOPZ 放映室同步播放与展示弹幕
// @author       lonelymeko
// @license      MIT
// @homepageURL  https://github.com/lonelymeko/oopz-bili-helper
// @supportURL   https://github.com/lonelymeko/oopz-bili-helper/issues
// @downloadURL  https://raw.githubusercontent.com/lonelymeko/oopz-bili-helper/main/oopz-bili-helper.user.js
// @updateURL    https://raw.githubusercontent.com/lonelymeko/oopz-bili-helper/main/oopz-bili-helper.user.js
// @match        https://www.bilibili.com/video/*
// @match        https://www.bilibili.com/list/*
// @match        https://www.bilibili.com/festival/*
// @match        https://www.bilibili.com/*
// @match        https://search.bilibili.com/*
// @match        https://space.bilibili.com/*
// @match        https://t.bilibili.com/*
// @grant        GM_xmlhttpRequest
// @grant        GM_setClipboard
// @grant        GM_addStyle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @connect      api.bilibili.com
// @connect      comment.bilibili.com
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const PACKAGE_PREFIX = 'OOPZ_BILI_V1:';
  const DEFAULT_OOPZ_URL = 'https://oopz.lonelymeko.top/';
  const MAX_DANMAKU_COUNT = 6000;
  const QUALITY_LABELS = {
    127: '8K',
    125: 'HDR',
    120: '4K',
    116: '1080P60',
    112: '1080P+',
    80: '1080P',
    74: '720P60',
    64: '720P',
    32: '480P',
    16: '360P',
  };

  const STORE_KEYS = {
    oopzUrl: 'oopz_bili_site_url',
    preferredQn: 'oopz_bili_preferred_qn',
    preferUpos: 'oopz_bili_prefer_upos',
    expanded: 'oopz_bili_panel_expanded',
  };

  function getOopzUrl() {
    const val = String(GM_getValue(STORE_KEYS.oopzUrl, DEFAULT_OOPZ_URL) || DEFAULT_OOPZ_URL).trim();
    return val || DEFAULT_OOPZ_URL;
  }

  function getPreferredQn() {
    const qn = Number(GM_getValue(STORE_KEYS.preferredQn, 80));
    return Number.isFinite(qn) && qn > 0 ? qn : 80;
  }

  function getPreferUpos() {
    return Boolean(GM_getValue(STORE_KEYS.preferUpos, true));
  }

  function gmGetText(url, headers = {}) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'GET',
        url,
        withCredentials: true,
        timeout: 20000,
        headers: {
          Referer: 'https://www.bilibili.com/',
          ...headers,
        },
        onload(resp) {
          if (resp.status >= 200 && resp.status < 300) {
            resolve(resp.responseText || '');
          } else {
            reject(new Error(`请求失败 (${resp.status}): ${url}`));
          }
        },
        onerror() {
          reject(new Error(`网络错误: ${url}`));
        },
        ontimeout() {
          reject(new Error(`请求超时: ${url}`));
        },
      });
    });
  }

  async function gmGetJSON(url) {
    const text = await gmGetText(url, { Accept: 'application/json' });
    try {
      return JSON.parse(text);
    } catch {
      throw new Error(`接口返回了非 JSON 内容: ${url}`);
    }
  }

  async function copyText(text) {
    try {
      if (typeof GM_setClipboard === 'function') {
        GM_setClipboard(text, 'text');
        return true;
      }
    } catch {
      // fallback below
    }
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    if (!ok) {
      throw new Error('剪贴板写入失败，请检查浏览器权限');
    }
    return true;
  }

  function parseVideoRefFromUrl(rawUrl) {
    if (!rawUrl) return null;
    let parsed;
    try {
      parsed = new URL(rawUrl, window.location.origin);
    } catch {
      return null;
    }
    const pathMatch = parsed.pathname.match(/\/video\/(BV[0-9A-Za-z]+)/i);
    const paramBvid = parsed.searchParams.get('bvid');
    const bvid = (pathMatch && pathMatch[1]) || (paramBvid && /^BV[0-9A-Za-z]+$/i.test(paramBvid) ? paramBvid : '');
    if (!bvid) return null;

    const pRaw = Number(parsed.searchParams.get('p') || '1');
    const p = Number.isFinite(pRaw) && pRaw >= 1 ? Math.floor(pRaw) : 1;
    return { bvid, p };
  }

  function getCurrentPageVideoRef() {
    const fromUrl = parseVideoRefFromUrl(window.location.href);
    if (fromUrl) return fromUrl;

    try {
      const state = window.__INITIAL_STATE__;
      if (state && typeof state.bvid === 'string' && /^BV[0-9A-Za-z]+$/i.test(state.bvid)) {
        const p = Number(state.p || 1);
        return { bvid: state.bvid, p: Number.isFinite(p) && p >= 1 ? Math.floor(p) : 1 };
      }
    } catch {
      // ignore sandbox access issues
    }
    return null;
  }

  function isUposHost(rawUrl) {
    try {
      const host = new URL(rawUrl).hostname.toLowerCase();
      return host.startsWith('upos-') && (host.endsWith('.bilivideo.com') || host.endsWith('.akamaized.net'));
    } catch {
      return false;
    }
  }

  function isMcdnHost(rawUrl) {
    try {
      const host = new URL(rawUrl).hostname.toLowerCase();
      return host.includes('mcdn.bilivideo.') || host.includes('szbdyd.com');
    } catch {
      return false;
    }
  }

  function pickBestStreamUrl(primaryUrl, backupUrls, preferUpos) {
    const candidates = [primaryUrl, ...(Array.isArray(backupUrls) ? backupUrls : [])]
      .filter((item) => typeof item === 'string' && /^https?:\/\//i.test(item.trim()))
      .map((item) => item.trim());

    if (!candidates.length) {
      return { url: '', backupUrls: [] };
    }

    if (preferUpos) {
      const upos = candidates.filter((u) => isUposHost(u));
      const nonMcdn = candidates.filter((u) => !isUposHost(u) && !isMcdnHost(u));
      const mcdn = candidates.filter((u) => isMcdnHost(u));
      const ordered = [...upos, ...nonMcdn, ...mcdn];
      const unique = Array.from(new Set(ordered));
      return { url: unique[0], backupUrls: unique.slice(1) };
    }

    const unique = Array.from(new Set(candidates));
    return { url: unique[0], backupUrls: unique.slice(1) };
  }

  function parseDanmakuXml(xmlText) {
    if (!xmlText || !xmlText.includes('<d ')) return [];
    const doc = new DOMParser().parseFromString(xmlText, 'text/xml');
    const nodes = doc.querySelectorAll('d[p]');
    const list = [];

    for (const node of nodes) {
      const pAttr = node.getAttribute('p') || '';
      const parts = pAttr.split(',');
      if (parts.length < 4) continue;
      const time = Number(parts[0]);
      const mode = Number(parts[1]);
      const size = Number(parts[2]) || 25;
      const color = Number(parts[3]);
      const text = (node.textContent || '').trim();
      if (!Number.isFinite(time) || time < 0 || !text) continue;
      if (mode < 1 || mode > 5) continue;
      const safeColor = Number.isFinite(color) && color >= 0 && color <= 0xffffff ? Math.floor(color) : 0xffffff;
      list.push([Number(time.toFixed(2)), Math.floor(mode), safeColor, Math.floor(size), text]);
    }

    list.sort((a, b) => a[0] - b[0]);

    if (list.length <= MAX_DANMAKU_COUNT) {
      return list;
    }

    // 超出上限时按均匀步长采样，保证整段视频时间轴都有代表性弹幕
    const sampled = [];
    const step = list.length / MAX_DANMAKU_COUNT;
    for (let i = 0; i < MAX_DANMAKU_COUNT; i += 1) {
      sampled.push(list[Math.floor(i * step)]);
    }
    return sampled;
  }

  async function fetchDanmakuTuples(cid) {
    const endpoints = [
      `https://comment.bilibili.com/${cid}.xml`,
      `https://api.bilibili.com/x/v1/dm/list.so?oid=${cid}`,
    ];
    let lastError = null;
    for (const endpoint of endpoints) {
      try {
        const xmlText = await gmGetText(endpoint, { Accept: 'application/xml, text/xml, */*' });
        const parsed = parseDanmakuXml(xmlText);
        if (parsed.length > 0 || xmlText.includes('<i>')) {
          return parsed;
        }
      } catch (err) {
        lastError = err;
      }
    }
    if (lastError) {
      console.warn('[OOPZ-BiliHelper] 弹幕拉取失败，将仅复制直链与信息:', lastError);
    }
    return [];
  }

  async function extractBiliVideoPackage(bvid, pageNum = 1, options = {}) {
    const { includeDanmaku = true } = options;
    const viewResp = await gmGetJSON(`https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`);
    if (!viewResp || viewResp.code !== 0 || !viewResp.data) {
      throw new Error((viewResp && viewResp.message) || '获取视频信息失败');
    }
    const info = viewResp.data;
    const pages = Array.isArray(info.pages) ? info.pages : [];
    const pageObj = pages.find((item) => Number(item.page) === Number(pageNum)) || pages[0];
    const cid = pageObj ? Number(pageObj.cid) : Number(info.cid);
    const actualP = pageObj ? Number(pageObj.page) || 1 : 1;
    const partTitle = pageObj && typeof pageObj.part === 'string' ? pageObj.part.trim() : '';

    if (!cid || !Number.isFinite(cid)) {
      throw new Error('未能获取到视频 cid');
    }

    const qn = getPreferredQn();
    const playResp = await gmGetJSON(
      `https://api.bilibili.com/x/player/playurl?bvid=${encodeURIComponent(info.bvid || bvid)}&cid=${cid}&qn=${qn}&fnval=1&platform=html5&high_quality=1`,
    );
    if (!playResp || playResp.code !== 0 || !playResp.data) {
      throw new Error((playResp && playResp.message) || '获取视频直链失败');
    }
    const playData = playResp.data;
    const durl = Array.isArray(playData.durl) && playData.durl.length > 0 ? playData.durl[0] : null;
    if (!durl || !durl.url) {
      throw new Error('该视频未返回 HTML5 MP4 直链（可能需要登录或属于受限视频）');
    }

    const picked = pickBestStreamUrl(durl.url, durl.backup_url, getPreferUpos());
    const quality = Number(playData.quality || qn);
    const qualityLabel = QUALITY_LABELS[quality] || `${quality}P`;
    const danmaku = includeDanmaku ? await fetchDanmakuTuples(cid) : [];

    return {
      v: 1,
      source: 'bilibili',
      bvid: info.bvid || bvid,
      cid,
      p: actualP,
      title: String(info.title || '').trim(),
      partTitle: partTitle || undefined,
      author: info.owner && info.owner.name ? String(info.owner.name).trim() : '',
      cover: String(info.pic || '').trim().replace(/^http:\/\//i, 'https://'),
      duration: Number(pageObj ? pageObj.duration : info.duration) || 0,
      quality,
      qualityLabel,
      url: picked.url,
      backupUrls: picked.backupUrls,
      danmakuCount: danmaku.length,
      danmaku,
    };
  }

  function showToast(title, detail = '', type = 'success', duration = 3600) {
    let container = document.getElementById('oopz-bili-toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'oopz-bili-toast-container';
      document.body.appendChild(container);
    }
    const toast = document.createElement('div');
    toast.className = `oopz-bili-toast is-${type}`;
    const strong = document.createElement('strong');
    strong.textContent = title;
    toast.appendChild(strong);
    if (detail) {
      const span = document.createElement('span');
      span.textContent = detail;
      toast.appendChild(span);
    }
    container.appendChild(toast);
    window.setTimeout(() => {
      toast.classList.add('is-leaving');
      window.setTimeout(() => toast.remove(), 220);
    }, duration);
  }

  async function runAction(action, targetRef, btnEl) {
    if (!targetRef || !targetRef.bvid) {
      showToast('未检测到 B 站视频', '请在视频播放页使用，或悬停视频卡片点击 OOPZ 按钮', 'error');
      return;
    }

    const oldLabel = btnEl ? btnEl.textContent : '';
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.textContent = '解析中…';
    }

    try {
      const includeDanmaku = action === 'package' || action === 'danmaku';
      const pkg = await extractBiliVideoPackage(targetRef.bvid, targetRef.p, { includeDanmaku });
      const displayTitle =
        pkg.title && pkg.partTitle && pkg.partTitle !== pkg.title && pkg.p > 1
          ? `${pkg.title} - P${pkg.p} ${pkg.partTitle}`
          : pkg.title || pkg.partTitle || pkg.bvid;

      if (action === 'package') {
        await copyText(PACKAGE_PREFIX + JSON.stringify(pkg));
        showToast(
          '已复制 OOPZ 放映包',
          `${displayTitle} · ${pkg.qualityLabel} · ${pkg.danmakuCount} 条弹幕`,
          'success',
          4200,
        );
      } else if (action === 'url') {
        await copyText(pkg.url);
        showToast('已复制视频直链', `${pkg.qualityLabel} · ${pkg.bvid}`, 'success');
      } else if (action === 'info') {
        const infoObj = {
          bvid: pkg.bvid,
          cid: pkg.cid,
          p: pkg.p,
          title: displayTitle,
          author: pkg.author,
          cover: pkg.cover,
          duration: pkg.duration,
          quality: pkg.qualityLabel,
          url: pkg.url,
        };
        await copyText(JSON.stringify(infoObj, null, 2));
        showToast('已复制视频信息 JSON', `${displayTitle}`, 'success');
      } else if (action === 'danmaku') {
        await copyText(JSON.stringify(pkg.danmaku));
        showToast('已复制弹幕 JSON', `共 ${pkg.danmakuCount} 条`, 'success');
      }
    } catch (err) {
      showToast('解析失败', err instanceof Error ? err.message : String(err), 'error', 4800);
    } finally {
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.textContent = oldLabel;
      }
    }
  }

  GM_addStyle(`
    #oopz-bili-widget {
      position: fixed;
      right: 20px;
      bottom: 84px;
      z-index: 99999;
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 8px;
      font-family: "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
    }
    .oopz-bili-main-row {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 6px;
      border-radius: 999px;
      background: rgba(16, 22, 32, 0.92);
      border: 1px solid rgba(0, 174, 236, 0.45);
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.35);
      backdrop-filter: blur(10px);
    }
    .oopz-bili-primary-btn {
      border: none;
      border-radius: 999px;
      padding: 8px 14px;
      background: linear-gradient(135deg, #00aeec 0%, #26c2ff 100%);
      color: #ffffff;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
      transition: transform 0.15s ease, filter 0.15s ease;
    }
    .oopz-bili-primary-btn:hover:not(:disabled) {
      transform: translateY(-1px);
      filter: brightness(1.06);
    }
    .oopz-bili-primary-btn:disabled {
      opacity: 0.72;
      cursor: wait;
    }
    .oopz-bili-toggle-btn {
      width: 32px;
      height: 32px;
      border: 1px solid rgba(255, 255, 255, 0.18);
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.08);
      color: #e6f4ff;
      font-size: 13px;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .oopz-bili-toggle-btn:hover {
      border-color: rgba(251, 114, 153, 0.6);
      color: #ffb3c9;
    }
    .oopz-bili-menu {
      display: flex;
      flex-direction: column;
      gap: 6px;
      min-width: 170px;
      padding: 10px;
      border-radius: 14px;
      background: rgba(16, 22, 32, 0.94);
      border: 1px solid rgba(255, 255, 255, 0.14);
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.42);
      backdrop-filter: blur(12px);
    }
    .oopz-bili-menu.is-hidden {
      display: none;
    }
    .oopz-bili-menu button,
    .oopz-bili-menu a {
      display: block;
      width: 100%;
      box-sizing: border-box;
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 9px;
      padding: 7px 10px;
      background: rgba(255, 255, 255, 0.05);
      color: #e6eef8;
      font-size: 12px;
      font-weight: 600;
      text-align: left;
      text-decoration: none;
      cursor: pointer;
    }
    .oopz-bili-menu button:hover,
    .oopz-bili-menu a:hover {
      border-color: rgba(0, 174, 236, 0.55);
      background: rgba(0, 174, 236, 0.16);
      color: #ffffff;
    }
    #oopz-bili-card-btn {
      position: fixed;
      z-index: 99998;
      display: none;
      border: 1px solid rgba(0, 174, 236, 0.65);
      border-radius: 999px;
      padding: 4px 10px;
      background: rgba(16, 22, 32, 0.92);
      color: #7de0ff;
      font-size: 11px;
      font-weight: 700;
      cursor: pointer;
      box-shadow: 0 6px 16px rgba(0, 0, 0, 0.35);
    }
    #oopz-bili-card-btn:hover {
      background: #00aeec;
      color: #ffffff;
    }
    #oopz-bili-toast-container {
      position: fixed;
      top: 20px;
      right: 20px;
      z-index: 100000;
      display: flex;
      flex-direction: column;
      gap: 8px;
      pointer-events: none;
    }
    .oopz-bili-toast {
      display: flex;
      flex-direction: column;
      gap: 3px;
      max-width: 340px;
      padding: 10px 14px;
      border-radius: 12px;
      background: rgba(16, 22, 32, 0.95);
      color: #f1f5f9;
      border: 1px solid rgba(0, 174, 236, 0.5);
      box-shadow: 0 10px 26px rgba(0, 0, 0, 0.4);
      font-size: 12px;
      transition: opacity 0.2s ease, transform 0.2s ease;
    }
    .oopz-bili-toast.is-error {
      border-color: rgba(251, 114, 153, 0.72);
    }
    .oopz-bili-toast.is-leaving {
      opacity: 0;
      transform: translateY(-6px);
    }
    .oopz-bili-toast strong {
      font-size: 13px;
      color: #ffffff;
    }
    .oopz-bili-toast span {
      color: #cbd5e1;
      line-height: 1.4;
    }
  `);

  function ensureVideoWidget() {
    const isVideoPage = Boolean(getCurrentPageVideoRef());
    let widget = document.getElementById('oopz-bili-widget');
    if (!isVideoPage) {
      if (widget) widget.style.display = 'none';
      return;
    }
    if (widget) {
      widget.style.display = 'flex';
      const openLink = widget.querySelector('a[data-role="open-oopz"]');
      if (openLink) openLink.href = getOopzUrl();
      return;
    }

    widget = document.createElement('div');
    widget.id = 'oopz-bili-widget';

    const menu = document.createElement('div');
    menu.className = GM_getValue(STORE_KEYS.expanded, false) ? 'oopz-bili-menu' : 'oopz-bili-menu is-hidden';

    const urlBtn = document.createElement('button');
    urlBtn.type = 'button';
    urlBtn.textContent = '仅复制直链';
    urlBtn.addEventListener('click', () => void runAction('url', getCurrentPageVideoRef(), urlBtn));

    const infoBtn = document.createElement('button');
    infoBtn.type = 'button';
    infoBtn.textContent = '复制视频信息 JSON';
    infoBtn.addEventListener('click', () => void runAction('info', getCurrentPageVideoRef(), infoBtn));

    const dmBtn = document.createElement('button');
    dmBtn.type = 'button';
    dmBtn.textContent = '仅复制弹幕 JSON';
    dmBtn.addEventListener('click', () => void runAction('danmaku', getCurrentPageVideoRef(), dmBtn));

    const openLink = document.createElement('a');
    openLink.setAttribute('data-role', 'open-oopz');
    openLink.href = getOopzUrl();
    openLink.target = '_blank';
    openLink.rel = 'noreferrer';
    openLink.textContent = '打开 OOPZ 放映室 ↗';

    menu.append(urlBtn, infoBtn, dmBtn, openLink);

    const mainRow = document.createElement('div');
    mainRow.className = 'oopz-bili-main-row';

    const primaryBtn = document.createElement('button');
    primaryBtn.type = 'button';
    primaryBtn.className = 'oopz-bili-primary-btn';
    primaryBtn.textContent = '一键复制 OOPZ 放映包';
    primaryBtn.addEventListener('click', () => void runAction('package', getCurrentPageVideoRef(), primaryBtn));

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'oopz-bili-toggle-btn';
    toggleBtn.title = '展开/收起更多操作';
    toggleBtn.textContent = '⋯';
    toggleBtn.addEventListener('click', () => {
      const hidden = menu.classList.toggle('is-hidden');
      GM_setValue(STORE_KEYS.expanded, !hidden);
    });

    mainRow.append(primaryBtn, toggleBtn);
    widget.append(menu, mainRow);
    document.body.appendChild(widget);
  }

  function setupCardHoverButton() {
    const hoverBtn = document.createElement('button');
    hoverBtn.id = 'oopz-bili-card-btn';
    hoverBtn.type = 'button';
    hoverBtn.textContent = 'OOPZ';
    hoverBtn.title = '一键复制该视频的 OOPZ 放映包（直链 + 信息 + 弹幕）';
    document.body.appendChild(hoverBtn);

    let activeRef = null;
    let hideTimer = null;

    hoverBtn.addEventListener('mouseenter', () => {
      if (hideTimer) window.clearTimeout(hideTimer);
    });
    hoverBtn.addEventListener('mouseleave', () => {
      hideTimer = window.setTimeout(() => {
        hoverBtn.style.display = 'none';
      }, 180);
    });
    hoverBtn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      void runAction('package', activeRef, hoverBtn);
    });

    document.addEventListener(
      'mouseover',
      (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        if (target.closest('#oopz-bili-widget') || target.closest('#oopz-bili-card-btn')) return;

        const link = target.closest('a[href*="/video/BV"]');
        if (!link) return;
        const ref = parseVideoRefFromUrl(link.getAttribute('href') || '');
        if (!ref) return;

        const rect = link.getBoundingClientRect();
        if (rect.width < 110 || rect.height < 60) return;

        if (hideTimer) window.clearTimeout(hideTimer);
        activeRef = ref;
        hoverBtn.style.left = `${Math.max(8, rect.left + 8)}px`;
        hoverBtn.style.top = `${Math.max(8, rect.top + 8)}px`;
        hoverBtn.style.display = 'block';
      },
      { passive: true },
    );
  }

  function registerMenuCommands() {
    if (typeof GM_registerMenuCommand !== 'function') return;

    GM_registerMenuCommand('一键复制当前视频 OOPZ 放映包', () => {
      void runAction('package', getCurrentPageVideoRef(), null);
    });

    GM_registerMenuCommand(`设置 OOPZ 网站地址 (当前: ${getOopzUrl()})`, () => {
      const next = window.prompt('请输入 OOPZ 网站地址：', getOopzUrl());
      if (next && /^https?:\/\//i.test(next.trim())) {
        GM_setValue(STORE_KEYS.oopzUrl, next.trim());
        ensureVideoWidget();
        showToast('已更新 OOPZ 地址', next.trim(), 'success');
      }
    });

    GM_registerMenuCommand(`切换画质偏好 (当前: ${QUALITY_LABELS[getPreferredQn()] || getPreferredQn()})`, () => {
      const nextQn = getPreferredQn() === 80 ? 64 : 80;
      GM_setValue(STORE_KEYS.preferredQn, nextQn);
      showToast('已切换画质偏好', QUALITY_LABELS[nextQn], 'success');
    });

    GM_registerMenuCommand(`切换 UPOS 镜像优选 (当前: ${getPreferUpos() ? '开' : '关'})`, () => {
      const nextVal = !getPreferUpos();
      GM_setValue(STORE_KEYS.preferUpos, nextVal);
      showToast('已切换节点优选', nextVal ? '优先 UPOS 节点（降低 IP 绑定概率）' : '使用默认返回顺序', 'success');
    });
  }

  function watchRouteChanges() {
    let lastHref = window.location.href;
    const onCheck = () => {
      if (window.location.href !== lastHref) {
        lastHref = window.location.href;
        ensureVideoWidget();
      }
    };
    window.addEventListener('popstate', onCheck);
    const origPush = history.pushState;
    const origReplace = history.replaceState;
    history.pushState = function (...args) {
      const res = origPush.apply(this, args);
      window.setTimeout(onCheck, 60);
      return res;
    };
    history.replaceState = function (...args) {
      const res = origReplace.apply(this, args);
      window.setTimeout(onCheck, 60);
      return res;
    };
    window.setInterval(onCheck, 1200);
  }

  registerMenuCommands();
  ensureVideoWidget();
  setupCardHoverButton();
  watchRouteChanges();
})();
