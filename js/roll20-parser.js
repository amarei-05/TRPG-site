/*
 * Roll20 채팅 로그 파서
 * ---------------------------------------------
 * Roll20 Chat Archive 페이지를 Ctrl+S로 저장한 HTML을 받아서
 * 사이트 공통 로그 형식(JSON)으로 바꿉니다.
 *
 * 사용법:
 *   const result = Roll20Parser.parse(htmlText);
 *   result.messages  // 메시지 배열
 *
 * 두 가지 정보를 합쳐서 씁니다.
 *   1) 화면에 그려진 메시지 DOM (#textchat .message)  → 표시용 HTML
 *   2) 페이지에 숨어 있는 원본 데이터 (var msgdata = "base64...")
 *      → 정확한 날짜·시간, 발언자, 아바타 원본 주소, 주사위 결과
 */
(function (global) {
  'use strict';

  const ROLL20_ORIGIN = 'https://app.roll20.net';

  // ---------- 원본 데이터(msgdata) 꺼내기 ----------

  function base64ToUtf8(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  }

  function extractRawData(htmlText) {
    const m = htmlText.match(/var\s+msgdata\s*=\s*"([^"]*)"/);
    if (!m) return {};
    try {
      const parsed = JSON.parse(base64ToUtf8(m[1]));
      const chunks = Array.isArray(parsed) ? parsed : [parsed];
      return Object.assign({}, ...chunks);
    } catch (e) {
      console.warn('[Roll20Parser] msgdata 해석 실패', e);
      return {};
    }
  }

  // ---------- 주소 정리 ----------

  function absoluteUrl(url) {
    if (!url) return null;
    if (/^https?:\/\//i.test(url)) return url;
    if (url.startsWith('//')) return 'https:' + url;
    if (url.startsWith('/')) return ROLL20_ORIGIN + url;
    return null; // ./xxx_files/... 같은 로컬 경로
  }

  // 저장된 로컬 파일 이름 → 원본 주소 비교용 키
  // 예) "./Chat Log ..._files/med(1).png" → "med.png"
  function fileKey(url) {
    try {
      let name = decodeURIComponent(url.split(/[?#]/)[0].split('/').pop());
      name = name.replace(/\(\d+\)(?=\.[^.]+$|$)/, ''); // 중복 저장 시 붙는 (1)
      return name.toLowerCase();
    } catch (e) {
      return '';
    }
  }

  function urlsIn(text) {
    return (text || '').match(/https?:\/\/[^\s)"'<>\]]+/g) || [];
  }

  // ---------- HTML 정리 (XSS 방지용 허용 목록) ----------

  const ALLOWED_TAGS = new Set([
    'a', 'b', 'strong', 'i', 'em', 'u', 's', 'br', 'span', 'div', 'p', 'img',
    'table', 'caption', 'thead', 'tbody', 'tr', 'td', 'th', 'code', 'pre',
    'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'hr', 'sup', 'sub', 'small'
  ]);
  const ALLOWED_ATTRS = new Set(['style', 'class', 'title', 'colspan', 'rowspan', 'alt', 'data-missing']);
  const DROP_WITH_CONTENT = new Set(['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'select', 'textarea', 'svg', 'math', 'template', 'link', 'meta']);

  function cleanStyle(style) {
    // url(...)·expression(...)·javascript: 제거, 나머지 스타일은 유지
    return style
      .replace(/url\s*\([^)]*\)/gi, '')
      .replace(/expression\s*\([^)]*\)/gi, '')
      .replace(/javascript:/gi, '');
  }

  function plainFromHtmlString(str) {
    // DOMParser 문서는 스크립트·이미지를 실행/로드하지 않아 안전
    return new DOMParser().parseFromString(String(str), 'text/html').body.textContent;
  }

  /**
   * node 아래를 허용 목록 기준으로 정리합니다.
   * resolveSrc(src) → 바꿀 주소(또는 null)
   */
  function sanitize(root, resolveSrc, missing) {
    const walk = (node) => {
      for (const child of Array.from(node.childNodes)) {
        if (child.nodeType === 3) continue; // 텍스트
        if (child.nodeType !== 1) { child.remove(); continue; }
        const tag = child.tagName.toLowerCase();
        if (DROP_WITH_CONTENT.has(tag)) { child.remove(); continue; }
        if (!ALLOWED_TAGS.has(tag)) {
          // 태그만 벗기고 안의 내용은 살림
          walk(child);
          child.replaceWith(...Array.from(child.childNodes));
          continue;
        }
        // 속성 정리
        for (const attr of Array.from(child.attributes)) {
          const name = attr.name.toLowerCase();
          if (tag === 'img' && name === 'src') continue;
          if (tag === 'a' && name === 'href') continue;
          if (!ALLOWED_ATTRS.has(name)) child.removeAttribute(attr.name);
        }
        if (child.hasAttribute('style')) child.setAttribute('style', cleanStyle(child.getAttribute('style')));
        // 주사위 툴팁: title 안의 HTML을 글자로
        if (child.hasAttribute('title')) child.setAttribute('title', plainFromHtmlString(child.getAttribute('title')));

        if (tag === 'img') {
          const orig = child.getAttribute('src');
          const src = resolveSrc(orig);
          if (src) child.setAttribute('src', src);
          else {
            if (orig) {
              const key = fileKey(orig);
              missing.add(key);
              child.setAttribute('data-missing', key);
            }
            child.removeAttribute('src');
          }
          child.setAttribute('loading', 'lazy');
          child.setAttribute('referrerpolicy', 'no-referrer');
        }
        if (tag === 'a') {
          const href = child.getAttribute('href') || '';
          // Roll20은 스타일 박스를 [텍스트](#" style="...") 형태의 링크로 만드는 경우가 많음
          const resolved = /^https?:\/\//i.test(href) ? href : resolveSrc(href);
          if (resolved && /^https?:\/\//i.test(resolved)) {
            child.setAttribute('href', resolved);
            child.setAttribute('target', '_blank');
            child.setAttribute('rel', 'noopener noreferrer');
          } else {
            child.removeAttribute('href');
          }
        }
        walk(child);
      }
    };
    walk(root);
    return root;
  }

  // ---------- 주사위 ----------

  function summarizeRoll(rollJson, expression) {
    let r;
    try { r = typeof rollJson === 'string' ? JSON.parse(rollJson) : rollJson; } catch (e) { return null; }
    if (!r) return null;
    const dice = [];
    for (const part of r.rolls || []) {
      if (part.type === 'R') {
        for (const res of part.results || []) {
          dice.push({ sides: part.sides, value: res.v, dropped: !!res.d });
        }
      }
    }
    return { expression: expression || null, total: r.total, dice };
  }

  // ---------- 메시지 종류 ----------

  function mapType(rawType, el) {
    const t = rawType || '';
    if (t === 'rollresult' || t === 'gmrollresult') return 'roll';
    if (t === 'desc') return 'desc';
    if (t === 'emote') return 'emote';
    if (t === 'whisper') return 'whisper';
    if (t === 'system' || t === 'api') return 'system';
    if (t === 'general') return 'chat';
    if (el) {
      const c = el.classList;
      if (c.contains('rollresult') || c.contains('gmrollresult')) return 'roll';
      for (const k of ['desc', 'emote', 'whisper', 'system']) if (c.contains(k)) return k;
    }
    return 'chat';
  }

  function splitGM(name) {
    const m = (name || '').match(/^(.*?)\s*\(GM\)\s*$/);
    return m ? { name: m[1], isGM: true } : { name: name || '', isGM: false };
  }

  // ---------- 메인 ----------

  function parse(htmlText) {
    const raw = extractRawData(htmlText);
    const doc = new DOMParser().parseFromString(htmlText, 'text/html');
    const title = (doc.title || '').replace(/^Chat Log for\s*/i, '').trim();

    // 로컬 이미지 파일 이름 → 원본 주소 표
    const urlByFile = new Map();
    for (const v of Object.values(raw)) {
      for (const u of [v.avatar, ...urlsIn(v.content)]) {
        const abs = absoluteUrl(u);
        if (abs) {
          const k = fileKey(abs);
          if (k && !urlByFile.has(k)) urlByFile.set(k, abs);
        }
      }
    }
    const resolveSrc = (src) => {
      if (!src) return null;
      return absoluteUrl(src) || urlByFile.get(fileKey(src)) || null;
    };

    const missing = new Set();
    const messages = [];
    let last = { speaker: '', isGM: false, avatar: null, timeText: null, playerId: null };

    const els = Array.from(doc.querySelectorAll('#textchat .message[data-messageid]'));

    const build = (id, el, r) => {
      const type = mapType(r && r.type, el);

      // 발언자
      let speakerRaw = r ? r.who : null;
      const byEl = el && el.querySelector(':scope > .by');
      if (speakerRaw == null && byEl) speakerRaw = byEl.textContent.replace(/:\s*$/, '').replace(/^\(From\s+|^\(To\s+|\)$/g, '');
      const hasOwnHeader = !!byEl;
      let { name: speaker, isGM } = splitGM(speakerRaw);
      if (speakerRaw == null || (!hasOwnHeader && !speaker && type === 'chat')) {
        speaker = last.speaker; isGM = last.isGM;
      }

      // 시간
      const ms = r && (r.timestamp || r['.priority']);
      const time = ms && ms > 1e12 ? new Date(ms).toISOString() : null;
      const tsEl = el && el.querySelector(':scope > .tstamp');
      const timeText = tsEl ? tsEl.textContent.trim() : (type === 'chat' ? last.timeText : null);

      // 아바타
      let avatar = r && r.avatar ? absoluteUrl(r.avatar) : null;
      if (!avatar && el) {
        const img = el.querySelector(':scope > .avatar img');
        if (img) avatar = resolveSrc(img.getAttribute('src'));
      }
      const playerId = (r && r.playerid) || (el && el.getAttribute('data-playerid')) || null;
      if (!avatar && !hasOwnHeader && (type === 'chat' || type === 'emote') && speaker === last.speaker) avatar = last.avatar;

      const msg = {
        id,
        type,
        speaker: type === 'desc' ? '' : speaker,
        isGM,
        playerId,
        avatar,
        time,
        timeText,
        // 귓속말·비밀 굴림(/gmroll)·비공개 굴림이면 true
        private: type === 'whisper' || !!(r && (r.secret || r.type === 'gmrollresult' || r.target)) ||
          !!(el && (el.classList.contains('whisper') || el.classList.contains('secret') || el.classList.contains('gmrollresult'))),
        whisperTo: (r && r.target_name) || null,
        text: '',
        html: null
      };

      if (type === 'roll') {
        msg.roll = summarizeRoll(r && r.content, r && r.origRoll);
        if (!msg.roll && el) {
          const total = el.querySelector('.rolled');
          const formula = el.querySelector('.formula');
          msg.roll = {
            expression: formula ? formula.textContent.replace(/^rolling\s*/i, '').trim() : null,
            total: total ? Number(total.textContent) : null,
            dice: Array.from(el.querySelectorAll('.didroll')).map((d) => ({ sides: null, value: Number(d.textContent), dropped: false }))
          };
        }
        if (msg.roll) {
          const vals = msg.roll.dice.map((d) => d.value).join(', ');
          msg.text = `${msg.roll.expression || ''} → ${msg.roll.total}${vals ? ` (${vals})` : ''}`.trim();
        }
      } else if (el) {
        const body = el.cloneNode(true);
        body.querySelectorAll(':scope > .spacer, :scope > .avatar, :scope > .tstamp, :scope > .by, .flyout, .secret-text').forEach((n) => n.remove());
        sanitize(body, resolveSrc, missing);
        msg.html = body.innerHTML.trim();
        msg.text = body.textContent.replace(/\s+/g, ' ').trim();
      } else if (r) {
        // 화면 DOM이 없을 때(“HTML만” 저장 등): 원본 마크업을 글자로만
        msg.text = String(r.content || '')
          .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
          .replace(/\{\{([^=}]*)=([^}]*)\}\}/g, '$1: $2 ')
          .replace(/\*\*/g, '')
          .trim();
      }
      if (r && r.rolltemplate) msg.template = r.rolltemplate;

      if (hasOwnHeader || type === 'roll') {
        last = { speaker: msg.speaker, isGM, avatar, timeText, playerId };
      }
      return msg;
    };

    if (els.length) {
      for (const el of els) {
        const id = el.getAttribute('data-messageid');
        messages.push(build(id, el, raw[id]));
      }
    } else {
      // DOM이 비어 있으면 원본 데이터만으로
      Object.entries(raw)
        .sort((a, b) => (a[1]['.priority'] || 0) - (b[1]['.priority'] || 0))
        .forEach(([id, r]) => messages.push(build(id, null, r)));
    }

    // 요약
    const speakers = {};
    for (const m of messages) {
      if (!m.speaker) continue;
      const s = (speakers[m.speaker] = speakers[m.speaker] || { name: m.speaker, isGM: m.isGM, avatar: null, count: 0 });
      s.count++;
      if (!s.avatar && m.avatar) s.avatar = m.avatar;
    }
    const times = messages.map((m) => m.time).filter(Boolean).sort();

    // "[DKBG] 이번 역은…" → 태그 ["DKBG"]
    const tags = [];
    const titleRest = title.replace(/^\s*(?:\[([^\]]+)\]\s*)+/, (all) => {
      all.replace(/\[([^\]]+)\]/g, (_, t) => tags.push(t.trim()));
      return '';
    });

    return {
      format: 'trpg-log/v1',
      source: 'roll20',
      title,
      titleWithoutTags: titleRest.trim() || title,
      tags,
      startedAt: times[0] || null,
      endedAt: times[times.length - 1] || null,
      speakers: Object.values(speakers).sort((a, b) => b.count - a.count),
      messages,
      warnings: {
        usedRawDataOnly: !els.length,
        hadRawData: Object.keys(raw).length > 0,
        missingImages: Array.from(missing).filter(Boolean)
      }
    };
  }

  /** 귓속말·비밀 굴림을 데이터에서 아예 빼기 */
  function removePrivate(log) {
    const messages = log.messages.filter((m) => !m.private);
    return Object.assign({}, log, { messages });
  }

  global.Roll20Parser = { parse, sanitize, removePrivate };
})(typeof window !== 'undefined' ? window : globalThis);
