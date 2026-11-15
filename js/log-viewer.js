/*
 * 공통 로그(JSON) → 화면 표시
 *   LogViewer.render(containerEl, log, { imageMap })
 * imageMap: 로컬 이미지 이름 → 미리보기 주소 (선택)
 */
(function (global) {
  'use strict';

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // html 필드를 한 번 더 정리해서 넣음 (서버에서 받은 데이터라도 안전하게)
  function safeHtml(html, imageMap) {
    const doc = new DOMParser().parseFromString(`<div>${html || ''}</div>`, 'text/html');
    const box = doc.body.firstChild;
    global.Roll20Parser.sanitize(box, (src) => (/^https?:\/\//i.test(src || '') ? src : null), new Set());
    if (imageMap) {
      box.querySelectorAll('img[data-missing]').forEach((img) => {
        const url = imageMap.get(img.getAttribute('data-missing'));
        if (url) img.setAttribute('src', url);
      });
    }
    return box.innerHTML;
  }

  function fmtTime(m) {
    if (m.time) {
      const d = new Date(m.time);
      return d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
    }
    return m.timeText || '';
  }

  function render(container, log, opts = {}) {
    const imageMap = opts.imageMap;
    const out = [];
    let prevKey = null;
    let inNarration = false;
    for (const m of log.messages) {
      const priv = m.private ? ' lg-private' : '';
      const key = `${m.type === 'roll' ? 'chat' : m.type}|${m.speaker}|${m.private ? 1 : 0}|${m.whisperTo || ''}`;
      const continued = (m.type === 'chat' || m.type === 'roll' || m.type === 'whisper') && key === prevKey;
      prevKey = m.type === 'desc' || m.type === 'system' || m.type === 'emote' ? null : key;

      // 연속된 나레이션(desc)은 하나의 블록으로 묶음
      if (m.type === 'desc') {
        if (!inNarration) { out.push('<div class="lg-narration">'); inNarration = true; }
        out.push(`<div class="lg-desc${priv}">${safeHtml(m.html, imageMap) || esc(m.text)}</div>`);
        continue;
      }
      if (inNarration) { out.push('</div>'); inNarration = false; }
      if (m.type === 'system') {
        out.push(`<div class="lg-system${priv}">${esc(m.text)}</div>`);
        continue;
      }
      if (m.type === 'emote') {
        out.push(`<div class="lg-emote${priv}">${esc(m.speaker)} ${safeHtml(m.html, imageMap) || esc(m.text)}</div>`);
        continue;
      }

      let body;
      if (m.type === 'roll' && m.roll) {
        const dice = m.roll.dice.map((d) => `<span class="lg-die${d.dropped ? ' dropped' : ''}">${esc(d.value)}</span>`).join('');
        body = `<div class="lg-roll"><span class="lg-roll-expr">🎲 ${esc(m.roll.expression || '')}</span>${dice}<span class="lg-roll-total">= ${esc(m.roll.total)}</span></div>`;
      } else {
        body = safeHtml(m.html, imageMap) || esc(m.text);
      }

      const avatar = m.avatar
        ? `<img class="lg-avatar" src="${esc(m.avatar)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
        : `<div class="lg-avatar lg-avatar-empty">${esc((m.speaker || '?').slice(0, 1))}</div>`;

      out.push(`
        <div class="lg-msg${continued ? ' continued' : ''}${priv}" data-type="${esc(m.type)}">
          ${continued ? '<div class="lg-avatar-space"></div>' : avatar}
          <div class="lg-main">
            ${continued ? '' : `<div class="lg-head"><span class="lg-name">${esc(m.speaker)}</span>${m.isGM ? '<span class="lg-gm">GM</span>' : ''}${m.private ? `<span class="lg-badge">${m.whisperTo ? `귓속말 → ${esc(m.whisperTo)}` : m.type === 'roll' ? '비밀 굴림' : '비공개'}</span>` : ''}<span class="lg-time">${esc(fmtTime(m))}</span></div>`}
            <div class="lg-body">${body}</div>
          </div>
        </div>`);
    }
    if (inNarration) out.push('</div>');
    container.innerHTML = out.join('');
  }

  global.LogViewer = { render };
})(window);
