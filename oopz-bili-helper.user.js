// ==UserScript==
// @name         OOPZ B站放映室助手 (视频/直播直链 + 信息 + 弹幕)
// @namespace    https://oopz.lonelymeko.top/
// @version      1.4.1
// @description  一键解析并复制 B 站视频/番剧(含 DASH 1080P/4K)或直播直链、信息与弹幕包 (OOPZ_BILI_V1)，并在 OOPZ 放映室提供免服务器流量的直连桥接
// @author       lonelymeko
// @license      MIT
// @homepageURL  https://github.com/lonelymeko/oopz-bili-helper
// @supportURL   https://github.com/lonelymeko/oopz-bili-helper/issues
// @downloadURL  https://raw.githubusercontent.com/lonelymeko/oopz-bili-helper/main/oopz-bili-helper.user.js
// @updateURL    https://raw.githubusercontent.com/lonelymeko/oopz-bili-helper/main/oopz-bili-helper.user.js
// @match        https://www.bilibili.com/video/*
// @match        https://www.bilibili.com/bangumi/play/*
// @match        https://www.bilibili.com/list/*
// @match        https://www.bilibili.com/festival/*
// @match        https://www.bilibili.com/*
// @match        https://live.bilibili.com/*
// @match        https://search.bilibili.com/*
// @match        https://space.bilibili.com/*
// @match        https://t.bilibili.com/*
// @match        https://oopz.lonelymeko.top/*
// @match        http://localhost:*/*
// @match        http://127.0.0.1:*/*
// @grant        GM_xmlhttpRequest
// @grant        GM_setClipboard
// @grant        GM_addStyle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @connect      api.bilibili.com
// @connect      api.live.bilibili.com
// @connect      comment.bilibili.com
// @connect      bilivideo.com
// @connect      bilivideo.cn
// @connect      akamaized.net
// @connect      hdslb.com
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const PACKAGE_PREFIX = 'OOPZ_BILI_V1:';
  const BRIDGE_VERSION = '1.4.1';
  const DEFAULT_OOPZ_URL = 'https://oopz.lonelymeko.top/';

  function isOfficialBiliCdnHost(hostname) {
    const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
    if (host === 'bilivideo.com' || host.endsWith('.bilivideo.com')) return true;
    if (host === 'bilivideo.cn' || host.endsWith('.bilivideo.cn')) return true;
    if (host === 'hdslb.com' || host.endsWith('.hdslb.com')) return true;
    if (host.startsWith('upos-') && host.endsWith('.akamaized.net')) return true;
    return false;
  }

  function isAllowedBiliCdnUrl(rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
      return isOfficialBiliCdnHost(parsed.hostname);
    } catch {
      return false;
    }
  }

  // 在 OOPZ 站点页面上仅启动只读 B 站 CDN 直连桥接（带 Referer: bilibili.com），
  // 让放映室可以直接在用户本机播放 1080P/4K DASH，不消耗服务器带宽，
  // 并支持播放中切换清晰度时按 bvid/cid 实时拉取最新流地址。
  if (!window.location.hostname.toLowerCase().endsWith('bilibili.com')) {
    document.documentElement.dataset.oopzBiliBridge = BRIDGE_VERSION;
    console.info(`[OOPZ-BiliBridge] ready v${BRIDGE_VERSION}`);

    function bridgeGmGetJSON(apiUrl) {
      return new Promise((resolve, reject) => {
        GM_xmlhttpRequest({
          method: 'GET',
          url: apiUrl,
          timeout: 8000,
          headers: { Referer: 'https://www.bilibili.com/', Accept: 'application/json' },
          onload(resp) {
            if (resp.status >= 200 && resp.status < 300) {
              try {
                resolve(JSON.parse(resp.responseText || '{}'));
              } catch (e) {
                reject(e);
              }
            } else {
              reject(new Error(`HTTP ${resp.status}`));
            }
          },
          onerror: () => reject(new Error('network error')),
          ontimeout: () => reject(new Error('timeout')),
        });
      });
    }

    function bridgePickUrl(primary, backups) {
      const list = [primary, ...(Array.isArray(backups) ? backups : [])]
        .filter((u) => typeof u === 'string' && /^https?:\/\//i.test(u.trim()))
        .map((u) => u.trim());
      if (!list.length) return '';
      const isUpos = (u) => {
        try {
          const h = new URL(u).hostname.toLowerCase();
          return h.startsWith('upos-') && (h.endsWith('.bilivideo.com') || h.endsWith('.akamaized.net'));
        } catch {
          return false;
        }
      };
      const isBad = (u) => {
        try {
          const p = new URL(u);
          const h = p.hostname.toLowerCase();
          if (h.includes('mcdn.bilivideo.') || h.includes('szbdyd.com')) return true;
          if (p.searchParams.get('os') === 'mcdn' || p.searchParams.has('mcdnid')) return true;
          return !isOfficialBiliCdnHost(h);
        } catch {
          return true;
        }
      };
      return list.find(isUpos) || list.find((u) => !isBad(u)) || list[0];
    }

    async function bridgeResolveFreshQuality({ bvid, cid, qn, preferDash, isBangumi, label }) {
      const cleanCid = Number(cid);
      const cleanQn = Number(qn);
      if (!Number.isFinite(cleanCid) || cleanCid <= 0 || !Number.isFinite(cleanQn) || cleanQn <= 0) {
        return '';
      }
      const bvidStr = String(bvid || '').trim();
      const epMatch = bvidStr.match(/^ep(\d+)$/i);
      const usePgc = Boolean(isBangumi || epMatch);
      const epId = epMatch ? Number(epMatch[1]) : 0;

      if (preferDash) {
        const apiUrl = usePgc
          ? `https://api.bilibili.com/pgc/player/web/playurl?${epId ? `ep_id=${epId}&` : ''}cid=${cleanCid}&qn=127&fnver=0&fnval=4048&fourk=1`
          : `https://api.bilibili.com/x/player/playurl?bvid=${encodeURIComponent(bvidStr)}&cid=${cleanCid}&qn=127&fnval=4048&fourk=1`;
        const resp = await bridgeGmGetJSON(apiUrl);
        const data = resp && resp.code === 0 ? resp.result || resp.data : null;
        const dash = data && data.dash;
        if (!dash || !Array.isArray(dash.video) || !Array.isArray(dash.audio)) return '';

        const bestAudio = dash.audio
          .map((t) => {
            const url = bridgePickUrl(t.baseUrl || t.base_url, t.backupUrl || t.backup_url);
            const sb = t.SegmentBase || t.segment_base;
            const init = sb && String(sb.Initialization || sb.initialization || '').trim();
            const idx = sb && String(sb.indexRange || sb.index_range || '').trim();
            if (!url || !init || !idx) return null;
            return { t, url, init, idx, bw: Number(t.bandwidth || 0) };
          })
          .filter(Boolean)
          .sort((a, b) => b.bw - a.bw)[0];
        if (!bestAudio) return '';

        const matchedVideos = dash.video
          .filter((t) => Number(t.id) === cleanQn)
          .map((t) => {
            const url = bridgePickUrl(t.baseUrl || t.base_url, t.backupUrl || t.backup_url);
            const sb = t.SegmentBase || t.segment_base;
            const init = sb && String(sb.Initialization || sb.initialization || '').trim();
            const idx = sb && String(sb.indexRange || sb.index_range || '').trim();
            if (!url || !init || !idx) return null;
            const codecs = String(t.codecs || '');
            const isAvc = Number(t.codecid) === 7 || codecs.startsWith('avc1');
            return { t, url, init, idx, score: (isAvc ? 10000000 : 0) + Number(t.bandwidth || 0) };
          })
          .filter(Boolean)
          .sort((a, b) => b.score - a.score);

        const bestVideo = matchedVideos[0];
        if (!bestVideo) return '';
        const qs = new URLSearchParams();
        qs.set('v', bestVideo.url);
        qs.set('a', bestAudio.url);
        qs.set('vc', String(bestVideo.t.codecs || 'avc1.640028'));
        qs.set('ac', String(bestAudio.t.codecs || 'mp4a.40.2'));
        qs.set('vm', String(bestVideo.t.mimeType || bestVideo.t.mime_type || 'video/mp4'));
        qs.set('am', String(bestAudio.t.mimeType || bestAudio.t.mime_type || 'audio/mp4'));
        qs.set('vr', bestVideo.init);
        qs.set('vi', bestVideo.idx);
        qs.set('ar', bestAudio.init);
        qs.set('ai', bestAudio.idx);
        if (Number(dash.duration) > 0) qs.set('d', String(Math.round(Number(dash.duration))));
        qs.set('qn', String(cleanQn));
        if (label) qs.set('ql', String(label));
        return `bili-dash://play?${qs.toString()}`;
      }

      const mp4ApiUrl = usePgc
        ? `https://api.bilibili.com/pgc/player/web/playurl?${epId ? `ep_id=${epId}&` : ''}cid=${cleanCid}&qn=${cleanQn}&fnver=0&fnval=1&platform=html5&high_quality=1`
        : `https://api.bilibili.com/x/player/playurl?bvid=${encodeURIComponent(bvidStr)}&cid=${cleanCid}&qn=${cleanQn}&fnval=1&platform=html5&high_quality=1`;
      const resp = await bridgeGmGetJSON(mp4ApiUrl);
      const data = resp && resp.code === 0 ? resp.result || resp.data : null;
      const durl = data && Array.isArray(data.durl) && data.durl[0];
      if (!durl || !durl.url) return '';
      return bridgePickUrl(durl.url, durl.backup_url);
    }

    window.addEventListener('message', (event) => {
      // Tampermonkey 沙箱下 window 是代理对象，event.source !== window 恒成立，
      // 因此改用同源校验 event.origin === window.location.origin。
      if (event.origin !== window.location.origin) return;
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'OOPZ_BILI_BRIDGE_PING') {
        window.postMessage({ type: 'OOPZ_BILI_BRIDGE_READY', version: BRIDGE_VERSION }, window.location.origin);
        return;
      }
      if (msg.type === 'OOPZ_BILI_RESOLVE_QN_REQ') {
        const { id } = msg;
        if (!id) return;
        bridgeResolveFreshQuality(msg)
          .then((freshUrl) => {
            window.postMessage(
              { type: 'OOPZ_BILI_RESOLVE_QN_RES', id, ok: Boolean(freshUrl), url: freshUrl || '' },
              window.location.origin,
            );
          })
          .catch((err) => {
            window.postMessage(
              { type: 'OOPZ_BILI_RESOLVE_QN_RES', id, ok: false, url: '', error: err instanceof Error ? err.message : String(err) },
              window.location.origin,
            );
          });
        return;
      }
      if (msg.type !== 'OOPZ_BILI_FETCH_REQ') return;
      const { id, url, range } = msg;
      if (!id || typeof url !== 'string' || !isAllowedBiliCdnUrl(url)) {
        window.postMessage(
          { type: 'OOPZ_BILI_FETCH_RES', id, ok: false, status: 400, error: 'blocked non-bilibili url' },
          window.location.origin,
        );
        return;
      }
      const headers = { Referer: 'https://www.bilibili.com/' };
      if (typeof range === 'string' && range.trim()) {
        headers.Range = range.trim();
      }
      GM_xmlhttpRequest({
        method: 'GET',
        url,
        responseType: 'arraybuffer',
        timeout: 25000,
        headers,
        onload(resp) {
          const ok = resp.status >= 200 && resp.status < 300;
          const rawBuf = resp.response && typeof resp.response.byteLength === 'number' ? resp.response : new ArrayBuffer(0);
          window.postMessage(
            { type: 'OOPZ_BILI_FETCH_RES', id, ok, status: resp.status, buffer: rawBuf, error: ok ? '' : `HTTP ${resp.status}` },
            window.location.origin,
          );
        },
        onerror() {
          window.postMessage(
            { type: 'OOPZ_BILI_FETCH_RES', id, ok: false, status: 0, error: 'network error' },
            window.location.origin,
          );
        },
        ontimeout() {
          window.postMessage(
            { type: 'OOPZ_BILI_FETCH_RES', id, ok: false, status: 504, error: 'timeout' },
            window.location.origin,
          );
        },
      });
    });
    window.postMessage({ type: 'OOPZ_BILI_BRIDGE_READY', version: BRIDGE_VERSION }, window.location.origin);
    return;
  }
  const MAX_DANMAKU_COUNT = 6000;
  const QUALITY_LABELS = {
    10000: '原画',
    400: '蓝光',
    250: '超清',
    150: '高清',
    80: '1080P',
    127: '8K',
    125: 'HDR',
    120: '4K',
    116: '1080P60',
    112: '1080P+',
    74: '720P60',
    64: '720P',
    32: '480P',
    16: '360P',
  };

  const WBI_MIXIN_TAB = [
    46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38,
    41, 13, 37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36,
    20, 34, 44, 52,
  ];

  const STORE_KEYS = {
    oopzUrl: 'oopz_bili_site_url',
    preferredQn: 'oopz_bili_preferred_qn',
    preferUpos: 'oopz_bili_prefer_upos',
    expanded: 'oopz_bili_panel_expanded',
  };

  let cachedNavState = null;

  function getOopzUrl() {
    const val = String(GM_getValue(STORE_KEYS.oopzUrl, DEFAULT_OOPZ_URL) || DEFAULT_OOPZ_URL).trim();
    return val || DEFAULT_OOPZ_URL;
  }

  function getPreferredQn() {
    const raw = GM_getValue(STORE_KEYS.preferredQn, 0);
    const qn = Number(raw);
    if (raw === 0 || qn === 0) return 0; // 0 = 自动最高
    return Number.isFinite(qn) && qn > 0 ? qn : 0;
  }

  function formatQnLabel(qn, descMap) {
    if (qn === 0) return '自动最高';
    if (descMap && descMap[qn]) return String(descMap[qn]);
    return QUALITY_LABELS[qn] || `${qn}P`;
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

  async function gmGetJSON(url, headers = {}) {
    const text = await gmGetText(url, { Accept: 'application/json', ...headers });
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

  // 轻量纯 JS MD5，用于给 B 站 live getDanmuInfo 生成 WBI 签名
  function md5(input) {
    function rotateLeft(val, shift) {
      return (val << shift) | (val >>> (32 - shift));
    }
    function addUnsigned(x, y) {
      const lsw = (x & 0xffff) + (y & 0xffff);
      const msw = (x >> 16) + (y >> 16) + (lsw >> 16);
      return (msw << 16) | (lsw & 0xffff);
    }
    function cmn(q, a, b, x, s, t) {
      return addUnsigned(rotateLeft(addUnsigned(addUnsigned(a, q), addUnsigned(x, t)), s), b);
    }
    function ff(a, b, c, d, x, s, t) {
      return cmn((b & c) | (~b & d), a, b, x, s, t);
    }
    function gg(a, b, c, d, x, s, t) {
      return cmn((b & d) | (c & ~d), a, b, x, s, t);
    }
    function hh(a, b, c, d, x, s, t) {
      return cmn(b ^ c ^ d, a, b, x, s, t);
    }
    function ii(a, b, c, d, x, s, t) {
      return cmn(c ^ (b | ~d), a, b, x, s, t);
    }
    function toHex(val) {
      let str = '';
      for (let i = 0; i <= 3; i += 1) {
        const byte = (val >>> (i * 8)) & 255;
        str += byte.toString(16).padStart(2, '0');
      }
      return str;
    }
    const bytes = new TextEncoder().encode(String(input));
    const wordCount = (((bytes.length + 8) >> 6) + 1) * 16;
    const words = new Array(wordCount).fill(0);
    for (let i = 0; i < bytes.length; i += 1) {
      words[i >> 2] |= bytes[i] << ((i % 4) * 8);
    }
    words[bytes.length >> 2] |= 0x80 << ((bytes.length % 4) * 8);
    const bitLen = bytes.length * 8;
    words[wordCount - 2] = bitLen & 0xffffffff;
    words[wordCount - 1] = Math.floor(bitLen / 0x100000000);

    let a = 0x67452301;
    let b = 0xefcdab89;
    let c = 0x98badcfe;
    let d = 0x10325476;

    for (let k = 0; k < wordCount; k += 16) {
      const aa = a;
      const bb = b;
      const cc = c;
      const dd = d;
      a = ff(a, b, c, d, words[k + 0], 7, 0xd76aa478); d = ff(d, a, b, c, words[k + 1], 12, 0xe8c7b756);
      c = ff(c, d, a, b, words[k + 2], 17, 0x242070db); b = ff(b, c, d, a, words[k + 3], 22, 0xc1bdceee);
      a = ff(a, b, c, d, words[k + 4], 7, 0xf57c0faf); d = ff(d, a, b, c, words[k + 5], 12, 0x4787c62a);
      c = ff(c, d, a, b, words[k + 6], 17, 0xa8304613); b = ff(b, c, d, a, words[k + 7], 22, 0xfd469501);
      a = ff(a, b, c, d, words[k + 8], 7, 0x698098d8); d = ff(d, a, b, c, words[k + 9], 12, 0x8b44f7af);
      c = ff(c, d, a, b, words[k + 10], 17, 0xffff5bb1); b = ff(b, c, d, a, words[k + 11], 22, 0x895cd7be);
      a = ff(a, b, c, d, words[k + 12], 7, 0x6b901122); d = ff(d, a, b, c, words[k + 13], 12, 0xfd987193);
      c = ff(c, d, a, b, words[k + 14], 17, 0xa679438e); b = ff(b, c, d, a, words[k + 15], 22, 0x49b40821);
      a = gg(a, b, c, d, words[k + 1], 5, 0xf61e2562); d = gg(d, a, b, c, words[k + 6], 9, 0xc040b340);
      c = gg(c, d, a, b, words[k + 11], 14, 0x265e5a51); b = gg(b, c, d, a, words[k + 0], 20, 0xe9b6c7aa);
      a = gg(a, b, c, d, words[k + 5], 5, 0xd62f105d); d = gg(d, a, b, c, words[k + 10], 9, 0x02441453);
      c = gg(c, d, a, b, words[k + 15], 14, 0xd8a1e681); b = gg(b, c, d, a, words[k + 4], 20, 0xe7d3fbc8);
      a = gg(a, b, c, d, words[k + 9], 5, 0x21e1cde6); d = gg(d, a, b, c, words[k + 14], 9, 0xc33707d6);
      c = gg(c, d, a, b, words[k + 3], 14, 0xf4d50d87); b = gg(b, c, d, a, words[k + 8], 20, 0x455a14ed);
      a = gg(a, b, c, d, words[k + 13], 5, 0xa9e3e905); d = gg(d, a, b, c, words[k + 2], 9, 0xfcefa3f8);
      c = gg(c, d, a, b, words[k + 7], 14, 0x676f02d9); b = gg(b, c, d, a, words[k + 12], 20, 0x8d2a4c8a);
      a = hh(a, b, c, d, words[k + 5], 4, 0xfffa3942); d = hh(d, a, b, c, words[k + 8], 11, 0x8771f681);
      c = hh(c, d, a, b, words[k + 11], 16, 0x6d9d6122); b = hh(b, c, d, a, words[k + 14], 23, 0xfde5380c);
      a = hh(a, b, c, d, words[k + 1], 4, 0xa4beea44); d = hh(d, a, b, c, words[k + 4], 11, 0x4bdecfa9);
      c = hh(c, d, a, b, words[k + 7], 16, 0xf6bb4b60); b = hh(b, c, d, a, words[k + 10], 23, 0xbebfbc70);
      a = hh(a, b, c, d, words[k + 13], 4, 0x289b7ec6); d = hh(d, a, b, c, words[k + 0], 11, 0xeaa127fa);
      c = hh(c, d, a, b, words[k + 3], 16, 0xd4ef3085); b = hh(b, c, d, a, words[k + 6], 23, 0x04881d05);
      a = hh(a, b, c, d, words[k + 9], 4, 0xd9d4d039); d = hh(d, a, b, c, words[k + 12], 11, 0xe6db99e5);
      c = hh(c, d, a, b, words[k + 15], 16, 0x1fa27cf8); b = hh(b, c, d, a, words[k + 2], 23, 0xc4ac5665);
      a = ii(a, b, c, d, words[k + 0], 6, 0xf4292244); d = ii(d, a, b, c, words[k + 7], 10, 0x432aff97);
      c = ii(c, d, a, b, words[k + 14], 15, 0xab9423a7); b = ii(b, c, d, a, words[k + 5], 21, 0xfc93a039);
      a = ii(a, b, c, d, words[k + 12], 6, 0x655b59c3); d = ii(d, a, b, c, words[k + 3], 10, 0x8f0ccc92);
      c = ii(c, d, a, b, words[k + 10], 15, 0xffeff47d); b = ii(b, c, d, a, words[k + 1], 21, 0x85845dd1);
      a = ii(a, b, c, d, words[k + 8], 6, 0x6fa87e4f); d = ii(d, a, b, c, words[k + 15], 10, 0xfe2ce6e0);
      c = ii(c, d, a, b, words[k + 6], 15, 0xa3014314); b = ii(b, c, d, a, words[k + 13], 21, 0x4e0811a1);
      a = ii(a, b, c, d, words[k + 4], 6, 0xf7537e82); d = ii(d, a, b, c, words[k + 11], 10, 0xbd3af235);
      c = ii(c, d, a, b, words[k + 2], 15, 0x2ad7d2bb); b = ii(b, c, d, a, words[k + 9], 21, 0xeb86d391);
      a = addUnsigned(a, aa); b = addUnsigned(b, bb); c = addUnsigned(c, cc); d = addUnsigned(d, dd);
    }
    return toHex(a) + toHex(b) + toHex(c) + toHex(d);
  }

  function readCookieValue(name) {
    try {
      const m = document.cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
      return m ? decodeURIComponent(m[1]) : '';
    } catch {
      return '';
    }
  }

  async function getNavState() {
    if (cachedNavState && Date.now() - cachedNavState.at < 5 * 60 * 1000) {
      return cachedNavState;
    }
    const resp = await gmGetJSON('https://api.bilibili.com/x/web-interface/nav');
    const data = (resp && resp.data) || {};
    const wbi = data.wbi_img || {};
    const imgKey = String(wbi.img_url || '').split('/').pop().split('.')[0] || '';
    const subKey = String(wbi.sub_url || '').split('/').pop().split('.')[0] || '';
    const raw = imgKey + subKey;
    const mixinKey = raw.length >= 64 ? WBI_MIXIN_TAB.map((idx) => raw[idx]).join('').slice(0, 32) : '';
    const mid = Number(data.mid || 0);
    cachedNavState = { at: Date.now(), mixinKey, mid: Number.isFinite(mid) && mid > 0 ? Math.floor(mid) : 0 };
    return cachedNavState;
  }

  function signWbiParams(params, mixinKey) {
    const clean = { ...params, wts: String(Math.floor(Date.now() / 1000)) };
    const keys = Object.keys(clean).sort();
    const qs = keys
      .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(String(clean[k]).replace(/[!'()*]/g, ''))}`)
      .join('&');
    if (!mixinKey) return qs;
    const wRid = md5(qs + mixinKey);
    return `${qs}&w_rid=${wRid}`;
  }

  function parseVideoRefFromUrl(rawUrl) {
    if (!rawUrl) return null;
    let parsed;
    try {
      parsed = new URL(rawUrl, window.location.origin);
    } catch {
      return null;
    }
    if (parsed.hostname.toLowerCase() === 'live.bilibili.com') {
      return null;
    }
    const pathMatch = parsed.pathname.match(/\/video\/(BV[0-9A-Za-z]+)/i);
    const paramBvid = parsed.searchParams.get('bvid');
    const bvid = (pathMatch && pathMatch[1]) || (paramBvid && /^BV[0-9A-Za-z]+$/i.test(paramBvid) ? paramBvid : '');
    if (!bvid) return null;

    const pRaw = Number(parsed.searchParams.get('p') || '1');
    const p = Number.isFinite(pRaw) && pRaw >= 1 ? Math.floor(pRaw) : 1;
    return { kind: 'video', bvid, p };
  }

  function parseLiveRoomFromUrl(rawUrl) {
    if (!rawUrl) return null;
    let parsed;
    try {
      parsed = new URL(rawUrl, window.location.origin);
    } catch {
      return null;
    }
    if (parsed.hostname.toLowerCase() !== 'live.bilibili.com') {
      return null;
    }
    const match = parsed.pathname.match(/^\/(?:blanc\/)?(\d+)/);
    if (!match) return null;
    const roomId = Number(match[1]);
    if (!Number.isFinite(roomId) || roomId <= 0) return null;
    return { kind: 'live', roomId: Math.floor(roomId) };
  }

  function parseBangumiRefFromUrl(rawUrl) {
    if (!rawUrl) return null;
    let parsed;
    try {
      parsed = new URL(rawUrl, window.location.origin);
    } catch {
      return null;
    }
    if (parsed.hostname.toLowerCase() === 'live.bilibili.com') {
      return null;
    }
    const epMatch = parsed.pathname.match(/\/bangumi\/play\/ep(\d+)/i);
    if (epMatch) {
      const epId = Number(epMatch[1]);
      if (Number.isFinite(epId) && epId > 0) {
        return { kind: 'bangumi', epId: Math.floor(epId) };
      }
    }
    const ssMatch = parsed.pathname.match(/\/bangumi\/play\/ss(\d+)/i);
    if (ssMatch) {
      const seasonId = Number(ssMatch[1]);
      if (Number.isFinite(seasonId) && seasonId > 0) {
        return { kind: 'bangumi', seasonId: Math.floor(seasonId) };
      }
    }
    return null;
  }

  function getCurrentPageTargetRef() {
    const liveRef = parseLiveRoomFromUrl(window.location.href);
    if (liveRef) return liveRef;

    const bangumiRef = parseBangumiRefFromUrl(window.location.href);
    if (bangumiRef) return bangumiRef;

    const videoRef = parseVideoRefFromUrl(window.location.href);
    if (videoRef) return videoRef;

    try {
      const state = window.__INITIAL_STATE__;
      if (state && state.epInfo && Number(state.epInfo.id) > 0) {
        return { kind: 'bangumi', epId: Math.floor(Number(state.epInfo.id)) };
      }
      if (state && state.mediaInfo && Number(state.mediaInfo.season_id) > 0) {
        return { kind: 'bangumi', seasonId: Math.floor(Number(state.mediaInfo.season_id)) };
      }
      if (state && typeof state.bvid === 'string' && /^BV[0-9A-Za-z]+$/i.test(state.bvid)) {
        const p = Number(state.p || 1);
        return { kind: 'video', bvid: state.bvid, p: Number.isFinite(p) && p >= 1 ? Math.floor(p) : 1 };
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
      const parsed = new URL(rawUrl);
      const host = parsed.hostname.toLowerCase();
      if (host.includes('mcdn.bilivideo.') || host.includes('szbdyd.com')) return true;
      if (parsed.searchParams.get('os') === 'mcdn' || parsed.searchParams.has('mcdnid')) return true;
      // 第三方 PCDN 域名（如 *.edge.mountaintoys.cn）同样视为 mcdn，优先避开改选 upos 镜像
      if (!isOfficialBiliCdnHost(host)) return true;
      return false;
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
      const unique = Array.from(new Set([...upos, ...nonMcdn, ...mcdn]));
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

  async function fetchVideoPlayUrlForQn(bvid, cid, qn) {
    const playResp = await gmGetJSON(
      `https://api.bilibili.com/x/player/playurl?bvid=${encodeURIComponent(bvid)}&cid=${cid}&qn=${qn}&fnval=1&platform=html5&high_quality=1`,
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
    const acceptQuality = Array.isArray(playData.accept_quality)
      ? playData.accept_quality.map((v) => Number(v)).filter((v) => Number.isFinite(v) && v > 0)
      : [];
    const acceptDescription = Array.isArray(playData.accept_description) ? playData.accept_description : [];
    const descMap = {};
    acceptQuality.forEach((code, idx) => {
      if (acceptDescription[idx]) descMap[code] = String(acceptDescription[idx]);
    });
    return {
      quality,
      label: formatQnLabel(quality, descMap),
      url: picked.url,
      backupUrls: picked.backupUrls,
      acceptQuality,
      descMap,
    };
  }

  function buildBiliDashUrl(params) {
    const qs = new URLSearchParams();
    qs.set('v', params.videoUrl);
    qs.set('a', params.audioUrl);
    qs.set('vc', params.videoCodec || 'avc1.640028');
    qs.set('ac', params.audioCodec || 'mp4a.40.2');
    qs.set('vm', params.videoMime || 'video/mp4');
    qs.set('am', params.audioMime || 'audio/mp4');
    qs.set('vr', params.videoInitRange);
    qs.set('vi', params.videoIndexRange);
    qs.set('ar', params.audioInitRange);
    qs.set('ai', params.audioIndexRange);
    if (params.duration > 0) qs.set('d', String(Math.round(params.duration)));
    if (params.qn > 0) qs.set('qn', String(params.qn));
    if (params.label) qs.set('ql', params.label);
    return `bili-dash://play?${qs.toString()}`;
  }

  function extractSegmentBase(track) {
    const sb = track && (track.SegmentBase || track.segment_base);
    if (!sb) return null;
    const initRange = String(sb.Initialization || sb.initialization || '').trim();
    const indexRange = String(sb.indexRange || sb.index_range || '').trim();
    if (!initRange || !indexRange) return null;
    return { initRange, indexRange };
  }

  function pickDashTrackUrl(track, preferUpos) {
    const primary = track && (track.baseUrl || track.base_url || '');
    const backups = track && (track.backupUrl || track.backup_url || []);
    return pickBestStreamUrl(primary, backups, preferUpos);
  }

  function buildDashQualitiesFromData(data, fallbackDuration) {
    if (!data || !data.dash) return [];
    const dash = data.dash;
    const acceptQuality = Array.isArray(data.accept_quality)
      ? data.accept_quality.map((v) => Number(v)).filter((v) => Number.isFinite(v) && v > 0)
      : [];
    const acceptDescription = Array.isArray(data.accept_description) ? data.accept_description : [];
    const descMap = {};
    acceptQuality.forEach((code, idx) => {
      if (acceptDescription[idx]) descMap[code] = String(acceptDescription[idx]);
    });

    const preferUpos = getPreferUpos();
    const rawAudios = Array.isArray(dash.audio) ? dash.audio : [];
    const audioCandidates = rawAudios
      .map((track) => {
        const picked = pickDashTrackUrl(track, preferUpos);
        const sb = extractSegmentBase(track);
        if (!picked.url || !sb) return null;
        const isMcdn = isMcdnHost(picked.url);
        return {
          track,
          url: picked.url,
          sb,
          score: (isMcdn ? 0 : 1000000) + Number(track.bandwidth || 0),
        };
      })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score);

    const bestAudio = audioCandidates[0];
    if (!bestAudio) return [];

    // 按清晰度分组：优先 AVC (codecId=7 / avc1) 保证所有浏览器 MSE 可解，其次 HEVC/AV1
    const rawVideos = Array.isArray(dash.video) ? dash.video : [];
    const bestByQn = new Map();
    for (const track of rawVideos) {
      const qn = Number(track.id || 0);
      if (!qn) continue;
      const picked = pickDashTrackUrl(track, preferUpos);
      const sb = extractSegmentBase(track);
      if (!picked.url || !sb) continue;
      const codecs = String(track.codecs || '');
      const isAvc = Number(track.codecid) === 7 || codecs.startsWith('avc1');
      const isHevc = Number(track.codecid) === 12 || codecs.startsWith('hev1') || codecs.startsWith('hvc1');
      const isMcdn = isMcdnHost(picked.url);
      const score = (isAvc ? 10000000 : isHevc ? 5000000 : 1000000) + (isMcdn ? 0 : 500000) + Number(track.bandwidth || 0);
      const prev = bestByQn.get(qn);
      if (!prev || score > prev.score) {
        bestByQn.set(qn, { track, url: picked.url, sb, score });
      }
    }

    const duration = Number(dash.duration || fallbackDuration || 0);
    const out = [];
    for (const [qn, entry] of bestByQn.entries()) {
      const baseLabel = formatQnLabel(qn, descMap);
      const label = `${baseLabel} (DASH)`;
      const dashUrl = buildBiliDashUrl({
        videoUrl: entry.url,
        audioUrl: bestAudio.url,
        videoCodec: String(entry.track.codecs || 'avc1.640028'),
        audioCodec: String(bestAudio.track.codecs || 'mp4a.40.2'),
        videoMime: String(entry.track.mimeType || entry.track.mime_type || 'video/mp4'),
        audioMime: String(bestAudio.track.mimeType || bestAudio.track.mime_type || 'audio/mp4'),
        videoInitRange: entry.sb.initRange,
        videoIndexRange: entry.sb.indexRange,
        audioInitRange: bestAudio.sb.initRange,
        audioIndexRange: bestAudio.sb.indexRange,
        duration,
        qn,
        label,
      });
      out.push({ qn, label, url: dashUrl, backupUrls: [] });
    }
    return out.sort((a, b) => b.qn - a.qn);
  }

  async function fetchVideoDashQualities(bvid, cid, fallbackDuration) {
    try {
      const resp = await gmGetJSON(
        `https://api.bilibili.com/x/player/playurl?bvid=${encodeURIComponent(bvid)}&cid=${cid}&qn=127&fnval=4048&fourk=1`,
      );
      if (!resp || resp.code !== 0 || !resp.data || !resp.data.dash) {
        return [];
      }
      return buildDashQualitiesFromData(resp.data, fallbackDuration);
    } catch (err) {
      console.warn('[OOPZ-BiliHelper] DASH 抓取失败，将回退 HTML5 MP4:', err);
      return [];
    }
  }

  async function fetchBangumiPlayUrlMp4(epId, cid, qn) {
    const resp = await gmGetJSON(
      `https://api.bilibili.com/pgc/player/web/playurl?ep_id=${epId}&cid=${cid}&qn=${qn}&fnver=0&fnval=1&platform=html5&high_quality=1`,
    );
    const playData = resp && resp.code === 0 ? resp.result || resp.data : null;
    if (!playData) return null;
    const durl = Array.isArray(playData.durl) && playData.durl.length > 0 ? playData.durl[0] : null;
    if (!durl || !durl.url) return null;
    const picked = pickBestStreamUrl(durl.url, durl.backup_url, getPreferUpos());
    const quality = Number(playData.quality || qn);
    const acceptQuality = Array.isArray(playData.accept_quality)
      ? playData.accept_quality.map((v) => Number(v)).filter((v) => Number.isFinite(v) && v > 0)
      : [];
    const acceptDescription = Array.isArray(playData.accept_description) ? playData.accept_description : [];
    const descMap = {};
    acceptQuality.forEach((code, idx) => {
      if (acceptDescription[idx]) descMap[code] = String(acceptDescription[idx]);
    });
    return {
      quality,
      label: formatQnLabel(quality, descMap),
      url: picked.url,
      backupUrls: picked.backupUrls,
      isPreview: Number(playData.is_preview) === 1,
    };
  }

  async function extractBiliBangumiPackage(ref, options = {}) {
    const { includeDanmaku = true } = options;
    const seasonQuery = ref.epId ? `ep_id=${ref.epId}` : `season_id=${ref.seasonId}`;
    const seasonResp = await gmGetJSON(`https://api.bilibili.com/pgc/view/web/season?${seasonQuery}`);
    if (!seasonResp || seasonResp.code !== 0 || !seasonResp.result) {
      throw new Error((seasonResp && seasonResp.message) || '获取番剧信息失败');
    }
    const season = seasonResp.result;
    const allEpisodes = [];
    if (Array.isArray(season.episodes)) {
      allEpisodes.push(...season.episodes);
    }
    if (Array.isArray(season.section)) {
      for (const sec of season.section) {
        if (sec && Array.isArray(sec.episodes)) {
          allEpisodes.push(...sec.episodes);
        }
      }
    }
    const ep =
      (ref.epId ? allEpisodes.find((item) => Number(item.id) === Number(ref.epId)) : null) ||
      allEpisodes[0];
    if (!ep || !ep.cid) {
      throw new Error('未能获取到番剧当前分集的 cid');
    }

    const epId = Number(ep.id || ref.epId || 0);
    const cid = Number(ep.cid);
    const rawDuration = Number(ep.duration || 0);
    const fallbackDuration = rawDuration > 100000 ? Math.round(rawDuration / 1000) : rawDuration;

    const [dashResp, mp4Result] = await Promise.all([
      gmGetJSON(
        `https://api.bilibili.com/pgc/player/web/playurl?ep_id=${epId}&cid=${cid}&qn=127&fnver=0&fnval=4048&fourk=1`,
      ).catch(() => null),
      fetchBangumiPlayUrlMp4(epId, cid, 80).catch(() => null),
    ]);

    const dashData = dashResp && dashResp.code === 0 ? dashResp.result || dashResp.data : null;
    if (dashData && Number(dashData.drm_type) > 0) {
      throw new Error('该番剧启用了 DRM 版权加密，暂不支持在放映室明文 MSE 播放');
    }

    const isPreview = Boolean((dashData && Number(dashData.is_preview) === 1) || (mp4Result && mp4Result.isPreview));
    const dashQualities = buildDashQualitiesFromData(dashData, fallbackDuration);
    const byQn = new Map();
    for (const item of dashQualities) {
      byQn.set(item.qn, item);
    }
    if (mp4Result && mp4Result.url) {
      byQn.set(mp4Result.quality, {
        qn: mp4Result.quality,
        label: `${mp4Result.label} (MP4直连)`,
        url: mp4Result.url,
        backupUrls: mp4Result.backupUrls,
      });
    }

    const qualities = Array.from(byQn.values()).sort((a, b) => b.qn - a.qn);
    if (!qualities.length) {
      const msg = dashResp && dashResp.message ? dashResp.message : '可能需要登录 B 站账号或该剧集受地区/权限限制';
      throw new Error(`未能解析出番剧播放流（${msg}）`);
    }

    const preferredQn = getPreferredQn();
    const chosen =
      preferredQn > 0
        ? qualities.find((item) => item.qn === preferredQn) || qualities[0]
        : qualities[0];
    const danmaku = includeDanmaku ? await fetchDanmakuTuples(cid) : [];

    const seasonTitle = String(season.season_title || season.title || '').trim();
    const epNumTitle = String(ep.title || '').trim();
    const epLongTitle = String(ep.long_title || '').trim();
    const epLabel = epNumTitle
      ? /^\d+$/.test(epNumTitle)
        ? `第${epNumTitle}话${epLongTitle ? ` ${epLongTitle}` : ''}`
        : `${epNumTitle}${epLongTitle ? ` ${epLongTitle}` : ''}`
      : epLongTitle;
    const fullTitle = [seasonTitle, epLabel].filter(Boolean).join(' ') || String(ep.share_copy || '').trim() || `ep${epId}`;

    return {
      v: 1,
      source: 'bilibili',
      isLive: false,
      isBangumi: true,
      isPreview,
      epId,
      seasonId: Number(season.season_id || ref.seasonId || 0) || undefined,
      bvid: String(ep.bvid || '').trim() || `ep${epId}`,
      cid,
      p: 1,
      title: isPreview ? `[试看] ${fullTitle}` : fullTitle,
      author: seasonTitle || 'B站番剧',
      cover: String(ep.cover || season.cover || '').trim().replace(/^http:\/\//i, 'https://'),
      duration: Number((dashData && dashData.dash && dashData.dash.duration) || fallbackDuration || 0),
      quality: chosen.qn,
      qualityLabel: chosen.label,
      url: chosen.url,
      backupUrls: chosen.backupUrls,
      qualities,
      danmakuCount: danmaku.length,
      danmaku,
    };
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

    const realBvid = info.bvid || bvid;
    const duration = Number(pageObj ? pageObj.duration : info.duration) || 0;

    // 并行抓取 DASH（含 1080P/1080P60/4K）与 HTML5 单轨 MP4（免 Referer 720P/360P）
    const [dashQualities, mp4FirstResult] = await Promise.all([
      fetchVideoDashQualities(realBvid, cid, duration),
      fetchVideoPlayUrlForQn(realBvid, cid, 80).catch(() => null),
    ]);

    const byQn = new Map();
    // 1) 高清 DASH 档位（>=80 必然只有 DASH；<=64 如果 MP4 没给到也可由 DASH 补齐）
    for (const item of dashQualities) {
      byQn.set(item.qn, item);
    }

    // 2) HTML5 单轨 MP4 档位（720P / 360P 免 Referer，优先于同 qn 的 DASH）
    if (mp4FirstResult && mp4FirstResult.url) {
      byQn.set(mp4FirstResult.quality, {
        qn: mp4FirstResult.quality,
        label: `${mp4FirstResult.label} (MP4直连)`,
        url: mp4FirstResult.url,
        backupUrls: mp4FirstResult.backupUrls,
      });
      const extraMp4Qns = Array.from(
        new Set(mp4FirstResult.acceptQuality.filter((code) => code <= 80 && code !== mp4FirstResult.quality)),
      )
        .sort((a, b) => b - a)
        .slice(0, 3);
      if (extraMp4Qns.length > 0) {
        const extraRes = await Promise.allSettled(extraMp4Qns.map((code) => fetchVideoPlayUrlForQn(realBvid, cid, code)));
        for (const res of extraRes) {
          if (res.status !== 'fulfilled' || !res.value || !res.value.url) continue;
          const item = res.value;
          byQn.set(item.quality, {
            qn: item.quality,
            label: `${formatQnLabel(item.quality, mp4FirstResult.descMap)} (MP4直连)`,
            url: item.url,
            backupUrls: item.backupUrls,
          });
        }
      }
    }

    const qualities = Array.from(byQn.values()).sort((a, b) => b.qn - a.qn);
    if (!qualities.length) {
      throw new Error('未能解析出任何可播放的视频直链（可能需要登录或属于受限视频）');
    }

    const preferredQn = getPreferredQn();
    // 普通投稿视频默认优先选最高档 HTML5 MP4 直连（免插件零服务器流量），
    // 同时把全部 DASH 高清档位保留在 qualities 列表中供播放时随时切换。
    const highestDirectMp4 = qualities.find((item) => !String(item.url || '').startsWith('bili-dash://'));
    const chosen =
      preferredQn > 0
        ? qualities.find((item) => item.qn === preferredQn) || highestDirectMp4 || qualities[0]
        : highestDirectMp4 || qualities[0];
    const danmaku = includeDanmaku ? await fetchDanmakuTuples(cid) : [];

    return {
      v: 1,
      source: 'bilibili',
      isLive: false,
      isBangumi: false,
      bvid: realBvid,
      cid,
      p: actualP,
      title: String(info.title || '').trim(),
      partTitle: partTitle || undefined,
      author: info.owner && info.owner.name ? String(info.owner.name).trim() : '',
      cover: String(info.pic || '').trim().replace(/^http:\/\//i, 'https://'),
      duration,
      quality: chosen.qn,
      qualityLabel: chosen.label,
      url: chosen.url,
      backupUrls: chosen.backupUrls,
      qualities,
      danmakuCount: danmaku.length,
      danmaku,
    };
  }

  function pickBestLiveStream(streams) {
    const candidates = [];
    for (const stream of Array.isArray(streams) ? streams : []) {
      const protocol = String(stream.protocol_name || '');
      for (const fmt of Array.isArray(stream.format) ? stream.format : []) {
        const formatName = String(fmt.format_name || '');
        for (const codec of Array.isArray(fmt.codec) ? fmt.codec : []) {
          const codecName = String(codec.codec_name || '');
          const baseUrl = String(codec.base_url || '');
          const currentQn = Number(codec.current_qn || 0);
          const urlInfos = Array.isArray(codec.url_info) ? codec.url_info : [];
          if (!baseUrl || !urlInfos.length) continue;

          let score = 0;
          if (protocol === 'http_hls') score += 100;
          if (formatName === 'ts') score += 30;
          else if (formatName === 'fmp4') score += 20;
          if (codecName === 'avc') score += 15;

          const urls = urlInfos
            .filter((info) => info && info.host)
            .map((info) => `${info.host}${baseUrl}${info.extra || ''}`);

          const acceptQn = Array.isArray(codec.accept_qn)
            ? codec.accept_qn.map((v) => Number(v)).filter((v) => Number.isFinite(v) && v > 0)
            : [];
          candidates.push({ score, currentQn, acceptQn, urls });
        }
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    if (!candidates.length || !candidates[0].urls.length) {
      return null;
    }
    return {
      url: candidates[0].urls[0],
      backupUrls: candidates[0].urls.slice(1),
      quality: candidates[0].currentQn || 10000,
      acceptQn: candidates[0].acceptQn || [],
    };
  }

  async function extractBiliLivePackage(rawRoomId, options = {}) {
    const { includeDanmaku = true } = options;
    const liveHeaders = { Referer: `https://live.bilibili.com/${rawRoomId}` };

    const infoResp = await gmGetJSON(`https://api.live.bilibili.com/room/v1/Room/get_info?room_id=${rawRoomId}`, liveHeaders);
    if (!infoResp || infoResp.code !== 0 || !infoResp.data) {
      throw new Error((infoResp && infoResp.message) || '获取直播间信息失败');
    }
    const info = infoResp.data;
    const roomId = Number(info.room_id || rawRoomId);
    if (Number(info.live_status) !== 1) {
      throw new Error('当前直播间未开播');
    }

    let author = '';
    if (info.uid) {
      try {
        const masterResp = await gmGetJSON(`https://api.live.bilibili.com/live_user/v1/Master/info?uid=${info.uid}`, liveHeaders);
        author = String(masterResp?.data?.info?.uname || '').trim();
      } catch {
        // non-fatal
      }
    }

    const playResp = await gmGetJSON(
      `https://api.live.bilibili.com/xlive/web-room/v2/index/getRoomPlayInfo?room_id=${roomId}&protocol=0,1&format=0,1,2&codec=0,1&qn=10000&platform=web&ptype=8`,
      liveHeaders,
    );
    if (!playResp || playResp.code !== 0) {
      throw new Error((playResp && playResp.message) || '获取直播流地址失败');
    }
    const playurlObj = playResp?.data?.playurl_info?.playurl || {};
    const liveDescMap = {};
    for (const item of Array.isArray(playurlObj.g_qn_desc) ? playurlObj.g_qn_desc : []) {
      const qnCode = Number(item?.qn || 0);
      if (qnCode > 0 && item?.desc) liveDescMap[qnCode] = String(item.desc);
    }
    const streams = playurlObj.stream || [];
    const picked = pickBestLiveStream(streams);
    if (!picked || !picked.url) {
      throw new Error('未找到可用的直播流地址');
    }

    const liveByQn = new Map();
    liveByQn.set(picked.quality, {
      qn: picked.quality,
      label: formatQnLabel(picked.quality, liveDescMap),
      url: picked.url,
      backupUrls: picked.backupUrls,
    });
    const extraLiveQns = Array.from(new Set((picked.acceptQn || []).filter((code) => code !== picked.quality)))
      .sort((a, b) => b - a)
      .slice(0, 3);
    if (extraLiveQns.length > 0) {
      const extraRes = await Promise.allSettled(
        extraLiveQns.map((code) =>
          gmGetJSON(
            `https://api.live.bilibili.com/xlive/web-room/v2/index/getRoomPlayInfo?room_id=${roomId}&protocol=0,1&format=0,1,2&codec=0,1&qn=${code}&platform=web&ptype=8`,
            liveHeaders,
          ),
        ),
      );
      for (const res of extraRes) {
        if (res.status !== 'fulfilled' || !res.value || res.value.code !== 0) continue;
        const alt = pickBestLiveStream(res.value?.data?.playurl_info?.playurl?.stream || []);
        if (alt && alt.url && !liveByQn.has(alt.quality)) {
          liveByQn.set(alt.quality, {
            qn: alt.quality,
            label: formatQnLabel(alt.quality, liveDescMap),
            url: alt.url,
            backupUrls: alt.backupUrls,
          });
        }
      }
    }
    const liveQualities = Array.from(liveByQn.values()).sort((a, b) => b.qn - a.qn);
    const chosenLive = liveQualities[0];

    let danmuAuth;
    let initialDanmaku = [];
    if (includeDanmaku) {
      // 仅提取当前直播间的只读弹幕流 token，绝不读取/外传 SESSDATA
      try {
        const nav = await getNavState();
        const qs = signWbiParams({ id: String(roomId), type: '0' }, nav.mixinKey);
        const dmInfoResp = await gmGetJSON(
          `https://api.live.bilibili.com/xlive/web-room/v1/index/getDanmuInfo?${qs}`,
          { Referer: `https://live.bilibili.com/${roomId}` },
        );
        const token = String(dmInfoResp?.data?.token || '').trim();
        const hostObj = Array.isArray(dmInfoResp?.data?.host_list) ? dmInfoResp.data.host_list[0] : null;
        if (token) {
          let buvid = readCookieValue('buvid3');
          if (!buvid) {
            try {
              const spi = await gmGetJSON('https://api.bilibili.com/x/frontend/finger/spi');
              buvid = String(spi?.data?.b_3 || '').trim();
            } catch {
              // ignore
            }
          }
          danmuAuth = {
            token,
            host: hostObj && hostObj.host ? String(hostObj.host) : 'broadcastlv.chat.bilibili.com',
            port: hostObj && Number(hostObj.wss_port) > 0 ? Number(hostObj.wss_port) : 443,
            buvid: buvid || undefined,
            uid: nav.mid || 0,
          };
        }
      } catch (err) {
        console.warn('[OOPZ-BiliHelper] 获取直播弹幕通道失败，将仅复制直播画面:', err);
      }

      try {
        const histResp = await gmGetJSON(
          `https://api.live.bilibili.com/xlive/web-room/v1/dM/gethistory?roomid=${roomId}&room_type=0`,
          liveHeaders,
        );
        const list = Array.isArray(histResp?.data?.room) ? histResp.data.room : [];
        initialDanmaku = list
          .map((m) => [0, 1, 16777215, 25, String(m?.text || '').trim()])
          .filter((item) => item[4]);
      } catch {
        // non-fatal
      }
    }

    return {
      v: 1,
      source: 'bilibili-live',
      isLive: true,
      roomId,
      title: String(info.title || '').trim() || (author ? `${author} 的直播间` : `B站直播 ${roomId}`),
      author,
      cover: String(info.user_cover || info.keyframe || '').trim().replace(/^http:\/\//i, 'https://'),
      quality: chosenLive.qn,
      qualityLabel: chosenLive.label,
      url: chosenLive.url,
      backupUrls: chosenLive.backupUrls,
      qualities: liveQualities,
      danmuAuth,
      danmakuCount: initialDanmaku.length,
      danmaku: initialDanmaku,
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
    if (!targetRef || (!targetRef.bvid && !targetRef.roomId && !targetRef.epId && !targetRef.seasonId)) {
      showToast('未检测到 B 站视频、番剧或直播', '请在视频/番剧播放页或直播间使用，或悬停卡片点击 OOPZ 按钮', 'error');
      return;
    }

    const oldLabel = btnEl ? btnEl.textContent : '';
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.textContent = '解析中…';
    }

    try {
      const includeDanmaku = action === 'package' || action === 'danmaku';
      const pkg =
        targetRef.kind === 'live'
          ? await extractBiliLivePackage(targetRef.roomId, { includeDanmaku })
          : targetRef.kind === 'bangumi'
            ? await extractBiliBangumiPackage(targetRef, { includeDanmaku })
            : await extractBiliVideoPackage(targetRef.bvid, targetRef.p, { includeDanmaku });

      const displayTitle = pkg.isLive
        ? pkg.title
        : pkg.title && pkg.partTitle && pkg.partTitle !== pkg.title && pkg.p > 1
          ? `${pkg.title} - P${pkg.p} ${pkg.partTitle}`
          : pkg.title || pkg.partTitle || pkg.bvid;

      if (action === 'package') {
        await copyText(PACKAGE_PREFIX + JSON.stringify(pkg));
        const qCountNote = Array.isArray(pkg.qualities) && pkg.qualities.length > 1 ? `（含 ${pkg.qualities.length} 档画质）` : '';
        if (pkg.isLive) {
          showToast(
            '已复制 OOPZ 直播包',
            `${displayTitle} · ${pkg.qualityLabel}${qCountNote} · ${pkg.danmuAuth ? '含实时弹幕' : '仅直播画面'}`,
            'success',
            4200,
          );
        } else if (pkg.isBangumi) {
          showToast(
            pkg.isPreview ? '已复制 OOPZ 番剧包（试看）' : '已复制 OOPZ 番剧包',
            `${displayTitle} · ${pkg.qualityLabel}${qCountNote} · ${pkg.danmakuCount} 条弹幕`,
            'success',
            4200,
          );
        } else {
          showToast(
            '已复制 OOPZ 放映包',
            `${displayTitle} · ${pkg.qualityLabel}${qCountNote} · ${pkg.danmakuCount} 条弹幕`,
            'success',
            4200,
          );
        }
      } else if (action === 'url') {
        await copyText(pkg.url);
        showToast('已复制直链', `${pkg.qualityLabel} · ${pkg.isLive ? `房间 ${pkg.roomId}` : pkg.bvid}`, 'success');
      } else if (action === 'info') {
        const infoObj = pkg.isLive
          ? {
              roomId: pkg.roomId,
              title: displayTitle,
              author: pkg.author,
              cover: pkg.cover,
              quality: pkg.qualityLabel,
              url: pkg.url,
            }
          : {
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
        showToast('已复制信息 JSON', `${displayTitle}`, 'success');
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
    .oopz-bili-primary-btn.is-live {
      background: linear-gradient(135deg, #fb7299 0%, #ff8fb1 100%);
    }
    .oopz-bili-primary-btn.is-bangumi {
      background: linear-gradient(135deg, #7c5cff 0%, #00aeec 100%);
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

  function ensureWidget() {
    const targetRef = getCurrentPageTargetRef();
    let widget = document.getElementById('oopz-bili-widget');
    if (!targetRef) {
      if (widget) widget.style.display = 'none';
      return;
    }
    const isLive = targetRef.kind === 'live';
    const isBangumi = targetRef.kind === 'bangumi';
    const primaryLabel = isLive
      ? '一键复制 OOPZ 直播包'
      : isBangumi
        ? '一键复制 OOPZ 番剧包'
        : '一键复制 OOPZ 放映包';
    if (widget) {
      widget.style.display = 'flex';
      const primaryBtn = widget.querySelector('.oopz-bili-primary-btn');
      if (primaryBtn && !primaryBtn.disabled) {
        primaryBtn.textContent = primaryLabel;
        primaryBtn.classList.toggle('is-live', isLive);
        primaryBtn.classList.toggle('is-bangumi', isBangumi);
      }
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
    urlBtn.addEventListener('click', () => void runAction('url', getCurrentPageTargetRef(), urlBtn));

    const infoBtn = document.createElement('button');
    infoBtn.type = 'button';
    infoBtn.textContent = '复制信息 JSON';
    infoBtn.addEventListener('click', () => void runAction('info', getCurrentPageTargetRef(), infoBtn));

    const dmBtn = document.createElement('button');
    dmBtn.type = 'button';
    dmBtn.textContent = '仅复制弹幕 JSON';
    dmBtn.addEventListener('click', () => void runAction('danmaku', getCurrentPageTargetRef(), dmBtn));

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
    primaryBtn.className = `oopz-bili-primary-btn ${isLive ? 'is-live' : isBangumi ? 'is-bangumi' : ''}`;
    primaryBtn.textContent = primaryLabel;
    primaryBtn.addEventListener('click', () => void runAction('package', getCurrentPageTargetRef(), primaryBtn));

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
    hoverBtn.title = '一键复制该视频/直播的 OOPZ 放映包';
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

        const link = target.closest('a[href*="/video/BV"], a[href*="/bangumi/play/"], a[href*="live.bilibili.com/"]');
        if (!link) return;
        const href = link.getAttribute('href') || '';
        const ref = parseLiveRoomFromUrl(href) || parseBangumiRefFromUrl(href) || parseVideoRefFromUrl(href);
        if (!ref) return;

        const rect = link.getBoundingClientRect();
        if (rect.width < 110 || rect.height < 60) return;

        if (hideTimer) window.clearTimeout(hideTimer);
        activeRef = ref;
        hoverBtn.textContent = ref.kind === 'live' ? 'OOPZ 直播' : ref.kind === 'bangumi' ? 'OOPZ 番剧' : 'OOPZ';
        hoverBtn.style.left = `${Math.max(8, rect.left + 8)}px`;
        hoverBtn.style.top = `${Math.max(8, rect.top + 8)}px`;
        hoverBtn.style.display = 'block';
      },
      { passive: true },
    );
  }

  function registerMenuCommands() {
    if (typeof GM_registerMenuCommand !== 'function') return;

    GM_registerMenuCommand('一键复制当前视频/直播 OOPZ 包', () => {
      void runAction('package', getCurrentPageTargetRef(), null);
    });

    GM_registerMenuCommand(`设置 OOPZ 网站地址 (当前: ${getOopzUrl()})`, () => {
      const next = window.prompt('请输入 OOPZ 网站地址：', getOopzUrl());
      if (next && /^https?:\/\//i.test(next.trim())) {
        GM_setValue(STORE_KEYS.oopzUrl, next.trim());
        ensureWidget();
        showToast('已更新 OOPZ 地址', next.trim(), 'success');
      }
    });

    GM_registerMenuCommand(`切换画质偏好 (当前: ${formatQnLabel(getPreferredQn())})`, () => {
      const cycle = [0, 80, 64, 32];
      const idx = cycle.indexOf(getPreferredQn());
      const nextQn = cycle[(idx + 1) % cycle.length];
      GM_setValue(STORE_KEYS.preferredQn, nextQn);
      showToast('已切换画质偏好', formatQnLabel(nextQn), 'success');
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
        ensureWidget();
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
  ensureWidget();
  setupCardHoverButton();
  watchRouteChanges();
})();
