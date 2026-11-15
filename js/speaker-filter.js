/*
 * 발언자별 숨기기 (사담 끄기 등)
 *   SpeakerFilter.attach({ castEl, logEl, speakers, defaults })
 *
 * - 참여자 이름표를 누르면 그 사람의 대사를 숨기거나 다시 보여줌
 * - 숨긴 이름은 이 브라우저에 기억되어 다른 세션에도 적용됨
 * - 기억된 값이 없으면 site.config.json의 hiddenSpeakers를 기본값으로 사용
 */
(function (global) {
  'use strict';
  const KEY = 'hiddenSpeakers';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function load(defaults) {
    try {
      const v = localStorage.getItem(KEY);
      if (v) return new Set(JSON.parse(v));
    } catch (e) {}
    return new Set(defaults || []);
  }
  function save(set) {
    try { localStorage.setItem(KEY, JSON.stringify([...set])); } catch (e) {}
  }

  function attach({ castEl, logEl, speakers, defaults, avatar = true }) {
    const hidden = load(defaults);

    castEl.innerHTML = speakers.map((p) => `
      <button type="button" class="who who-toggle" data-name="${esc(p.name)}" title="눌러서 이 사람의 대사 숨기기/보기">
        ${avatar && p.avatar ? `<img src="${esc(p.avatar)}" alt="" referrerpolicy="no-referrer">` : `<span class="noimg">${esc(p.name.slice(0, 1))}</span>`}
        ${esc(p.name)}${p.isGM ? ' (GM)' : ''}<span class="who-count">${p.count}</span>
      </button>`).join('') +
      '<span class="cast-hint" id="castHint"></span>';

    const apply = () => {
      let n = 0;
      logEl.querySelectorAll('[data-speaker]').forEach((el) => {
        const off = hidden.has(el.dataset.speaker);
        el.classList.toggle('lg-muted', off);
        if (off) n++;
      });
      castEl.querySelectorAll('.who-toggle').forEach((b) => {
        const off = hidden.has(b.dataset.name);
        b.classList.toggle('off', off);
        b.setAttribute('aria-pressed', String(!off));
      });
      const hint = castEl.querySelector('#castHint');
      hint.textContent = n ? `${n}개 숨김` : '이름을 누르면 그 사람의 대사를 숨겨요';
    };

    castEl.addEventListener('click', (e) => {
      const b = e.target.closest('.who-toggle');
      if (!b) return;
      const name = b.dataset.name;
      hidden.has(name) ? hidden.delete(name) : hidden.add(name);
      save(hidden);
      apply();
    });
    apply();
    return { apply };
  }

  global.SpeakerFilter = { attach };
})(window);
