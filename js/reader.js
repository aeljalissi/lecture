/* Moteur de lecture : mise en page paginée / continue, navigation, progression */
const Reader = (() => {
  const $ = id => document.getElementById(id);
  const GAP = 48;               // espace entre colonnes (invisible)
  const el = {};
  let book = null, rec = null;
  let spine = 0, page = 0, pages = 1;
  let settings = null;
  let saveTimer = null, lastTurn = 0;
  let rendering = Promise.resolve();
  let chapterToken = 0;
  let currentLabel = '';

  function init(getSettings) {
    settings = getSettings;
    ['reader', 'page-wrap', 'page-viewport', 'page-content', 'f-left', 'f-right', 'b-percent', 'b-time',
     'progress-slider', 'r-book-title', 'r-chapter-title', 'loading', 'toc-list', 'glass-page'].forEach(k => el[k] = $(k));

    bindGestures();
    el['page-content'].addEventListener('click', onContentClick);
    el['page-viewport'].addEventListener('scroll', () => { if (isScroll()) { updateFooter(); scheduleSave(); } }, { passive: true });

    const slider = el['progress-slider'];
    slider.addEventListener('input', () => {
      setRangeFill(slider);
      el['b-percent'].textContent = Math.round(slider.value / 10) + ' %';
    });
    slider.addEventListener('change', () => jumpToGlobal(slider.value / 1000));

    document.addEventListener('keydown', e => {
      if (!isOpen() || e.target.closest('input, textarea, [contenteditable]') || document.querySelector('.sheet.on')) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown' || (e.key === ' ' && !isScroll())) { e.preventDefault(); next(); }
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); prev(); }
    });

    let rt;
    window.addEventListener('resize', () => {
      if (!isOpen()) return;
      clearTimeout(rt);
      rt = setTimeout(relayout, 180);
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden && isOpen()) saveNow(); });
  }

  const isOpen = () => el.reader.classList.contains('active');
  const isScroll = () => el.reader.classList.contains('scroll');

  /* ---------------- Ouverture ---------------- */
  async function open(record, epub) {
    rec = record; book = epub;
    el['r-book-title'].textContent = rec.title;
    buildToc();
    applyFlowClass();
    const pos = rec.position || { spine: 0, frac: 0 };
    lastTurn = Date.now();
    await goTo(Math.min(pos.spine, book.spine.length - 1), { frac: pos.frac || 0 });
  }

  function close() {
    saveNow();
    if (book) book.destroy();
    book = null; rec = null;
    el['page-content'].innerHTML = '';
  }

  function applyFlowClass() {
    const scroll = settings().flow === 'scroll';
    el.reader.classList.toggle('paged', !scroll);
    el.reader.classList.toggle('scroll', scroll);
  }

  /* ---------------- Rendu d'une section ---------------- */
  function goTo(i, opts = {}) {
    rendering = rendering.then(() => render(i, opts)).catch(err => { console.error(err); App.toast('Impossible d\'afficher cette section'); });
    return rendering;
  }

  async function render(i, { frac = 0, frag = '', atEnd = false, hl = '' } = {}) {
    if (!book) return;
    const token = ++chapterToken;
    const content = el['page-content'];
    const loadTimer = setTimeout(() => el.loading.classList.add('on'), 250);
    const s = settings();
    const fragNode = await book.chapter(i, s.publisher);
    if (token !== chapterToken) return;
    spine = i;

    content.classList.add('no-anim');
    content.style.opacity = '0';
    content.innerHTML = '';
    if (isScroll() && i > 0) content.appendChild(navButton('← Chapitre précédent', () => goTo(spine - 1, { atEnd: true })));
    content.appendChild(fragNode);
    if ((typeof Notes !== 'undefined')) Notes.decorate(content, i);
    if (isScroll() && i < book.spine.length - 1) content.appendChild(navButton('Chapitre suivant →', () => goTo(spine + 1)));

    await waitForMedia(content);
    if (token !== chapterToken) return;
    clearTimeout(loadTimer);
    el.loading.classList.remove('on');

    layout();
    if (hl) showElement(content.querySelector(`mark[data-id="${hl}"]`));
    else if (frag) showFragment(frag);
    else if (atEnd) setFrac(1);
    else setFrac(frac);

    requestAnimationFrame(() => {
      content.style.transition = 'opacity .35s ease';
      content.style.opacity = '1';
      setTimeout(() => { content.style.transition = ''; content.classList.remove('no-anim'); }, 380);
    });
    updateChrome();
    scheduleSave();
  }

  function navButton(label, fn) {
    const wrap = document.createElement('div');
    wrap.className = 'chapter-nav';
    const b = document.createElement('button');
    b.className = 'glass-btn pill';
    b.textContent = label;
    b.addEventListener('click', e => { e.stopPropagation(); fn(); });
    wrap.appendChild(b);
    return wrap;
  }

  function waitForMedia(root) {
    const imgs = Array.from(root.querySelectorAll('img'));
    const all = Promise.all(imgs.map(img => img.complete ? null : new Promise(r => { img.onload = img.onerror = r; })));
    const fonts = document.fonts ? document.fonts.ready : null;
    return Promise.race([Promise.all([all, fonts]), new Promise(r => setTimeout(r, 2500))]);
  }

  /* ---------------- Mise en page ---------------- */
  function layout() {
    const vp = el['page-viewport'], content = el['page-content'];
    if (isScroll()) {
      content.style.width = ''; content.style.height = ''; content.style.columnWidth = ''; content.style.columnGap = ''; content.style.transform = '';
      pages = 1; page = 0;
      return;
    }
    const W = vp.clientWidth, H = vp.clientHeight;
    content.style.setProperty('--page-h', H + 'px');
    content.style.width = W + 'px';
    content.style.height = H + 'px';
    const twoCols = W >= 640 && W > H;   // paysage / iPad : deux colonnes comme un livre ouvert
    content.style.columnWidth = (twoCols ? (W - GAP) / 2 : W) + 'px';
    content.style.columnGap = GAP + 'px';
    // nombre de pages = colonnes générées
    const total = content.scrollWidth;
    pages = Math.max(1, Math.round((total + GAP) / (W + GAP)));
    // vérifie le dernier élément (scrollWidth peut être tronqué par overflow hidden)
    const last = content.lastElementChild;
    if (last) {
      const r = last.getBoundingClientRect(), c = content.getBoundingClientRect();
      const p = Math.floor((r.right - 1 - c.left) / (W + GAP)) + 1;
      if (p > pages) pages = p;
    }
  }

  function stepWidth() { return el['page-viewport'].clientWidth + GAP; }

  function setPage(p, animate = false) {
    page = Math.max(0, Math.min(pages - 1, p));
    const content = el['page-content'];
    if (!animate) content.classList.add('no-anim');
    content.style.transform = `translate3d(${-page * stepWidth()}px,0,0)`;
    if (!animate) { content.offsetWidth; content.classList.remove('no-anim'); }
    updateChrome();
  }

  function getFrac() {
    if (isScroll()) {
      const vp = el['page-viewport'];
      const max = vp.scrollHeight - vp.clientHeight;
      return max > 0 ? vp.scrollTop / max : 0;
    }
    return pages > 1 ? page / (pages - 1) : 0;
  }

  function setFrac(f) {
    f = Math.max(0, Math.min(1, f || 0));
    if (isScroll()) {
      const vp = el['page-viewport'];
      vp.scrollTop = f * (vp.scrollHeight - vp.clientHeight);
      updateChrome();
    } else {
      setPage(Math.round(f * (pages - 1)));
    }
  }

  function showFragment(frag) {
    const content = el['page-content'];
    let target = null;
    try { target = content.querySelector('#' + CSS.escape(frag)) || content.querySelector(`[name="${CSS.escape(frag)}"]`); } catch (e) {}
    if (!target) { setFrac(0); return; }
    if (isScroll()) {
      el['page-viewport'].scrollTop = target.offsetTop - 10;
      updateChrome();
    } else {
      setPage(0);
      const r = target.getBoundingClientRect(), c = content.getBoundingClientRect();
      setPage(Math.floor((r.left - c.left + 2) / stepWidth()));
    }
  }

  function showElement(target) {
    const content = el['page-content'];
    if (!target) { setFrac(0); return; }
    if (isScroll()) {
      const vp = el['page-viewport'];
      vp.scrollTop = target.getBoundingClientRect().top - content.getBoundingClientRect().top - vp.clientHeight / 3;
      updateChrome();
    } else {
      const r = target.getBoundingClientRect(), c = content.getBoundingClientRect();
      setPage(Math.floor((r.left - c.left + 2) / stepWidth()));
    }
  }

  function relayout() {
    if (!book) return;
    const f = getFrac();
    applyFlowClass();
    layout();
    setFrac(f);
  }

  /* Re-rendu complet (changement de mode ou de style éditeur) */
  function rerender() {
    if (!book) return;
    const f = getFrac();
    applyFlowClass();
    return goTo(spine, { frac: f });
  }

  /* ---------------- Navigation ---------------- */
  function next() {
    if (!book) return;
    trackSpeed();
    if (isScroll()) {
      const vp = el['page-viewport'];
      if (vp.scrollTop + vp.clientHeight >= vp.scrollHeight - 4) { if (spine < book.spine.length - 1) goTo(spine + 1); }
      else vp.scrollBy({ top: vp.clientHeight * .85, behavior: 'smooth' });
      return;
    }
    if (page < pages - 1) setPage(page + 1, true);
    else if (spine < book.spine.length - 1) goTo(spine + 1);
    else App.toast('Fin du livre 🎉');
    scheduleSave();
  }

  function prev() {
    if (!book) return;
    lastTurn = Date.now();
    if (isScroll()) {
      const vp = el['page-viewport'];
      if (vp.scrollTop <= 4) { if (spine > 0) goTo(spine - 1, { atEnd: true }); }
      else vp.scrollBy({ top: -vp.clientHeight * .85, behavior: 'smooth' });
      return;
    }
    if (page > 0) setPage(page - 1, true);
    else if (spine > 0) goTo(spine - 1, { atEnd: true });
    scheduleSave();
  }

  function jumpToGlobal(g) {
    const L = rec.lengths || book.spine.map(() => 1);
    const total = L.reduce((a, b) => a + b, 0);
    let target = g * total, acc = 0;
    for (let i = 0; i < L.length; i++) {
      if (acc + L[i] >= target || i === L.length - 1) {
        const f = (target - acc) / L[i];
        if (i === spine) { setFrac(f); scheduleSave(); }
        else goTo(i, { frac: f });
        return;
      }
      acc += L[i];
    }
  }

  function onContentClick(e) {
    const a = e.target.closest('a');
    if (!a) return;
    if (a.target === '_blank') return; // lien externe
    e.preventDefault();
    e.stopPropagation();
    const s = parseInt(a.dataset.spine, 10);
    const frag = a.dataset.frag || '';
    if (isNaN(s) || s < 0) return;
    if (s === spine && frag) showFragment(frag);
    else goTo(s, { frag });
  }

  /* ---------------- Gestes : tap & glisser ---------------- */
  function bindGestures() {
    const wrap = el['page-wrap'];
    let sx = 0, sy = 0, st = 0, dragging = false, decided = false, horizontal = false, moved = false;

    wrap.addEventListener('touchstart', e => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      sx = t.clientX; sy = t.clientY; st = Date.now();
      dragging = true; decided = false; horizontal = false; moved = false;
    }, { passive: true });

    wrap.addEventListener('touchmove', e => {
      if (!dragging || isScroll()) return;
      const t = e.touches[0];
      const dx = t.clientX - sx, dy = t.clientY - sy;
      if (!decided && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
        decided = true; horizontal = Math.abs(dx) > Math.abs(dy);
      }
      if (!decided || !horizontal) return;
      if (hasSelection()) { dragging = false; return; }
      moved = true;
      e.preventDefault();
      const content = el['page-content'];
      content.classList.add('no-anim');
      let off = dx;
      if ((page === 0 && dx > 0 && spine === 0) || (page === pages - 1 && dx < 0 && spine === book.spine.length - 1)) off = dx / 3;
      content.style.transform = `translate3d(${-page * stepWidth() + off}px,0,0)`;
    }, { passive: false });

    wrap.addEventListener('touchend', e => {
      if (!dragging) return;
      dragging = false;
      if (!moved) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - sx;
      const fast = Math.abs(dx) / Math.max(1, Date.now() - st) > .35;
      el['page-content'].classList.remove('no-anim');
      if (dx < -60 || (fast && dx < -20)) {
        if (page < pages - 1) { trackSpeed(); setPage(page + 1, true); scheduleSave(); } else next();
      } else if (dx > 60 || (fast && dx > 20)) {
        if (page > 0) { setPage(page - 1, true); scheduleSave(); } else prev();
      } else setPage(page, true);
      moved = true;
      setTimeout(() => { moved = false; }, 50);
    });

    wrap.addEventListener('click', e => {
      if (moved) return;
      const mark = e.target.closest('mark.hl');
      if (mark && (typeof Notes !== 'undefined') && !hasSelection()) { Notes.openHighlight(mark.dataset.id, mark); return; }
      if (e.target.closest('a, button')) return;
      if ((typeof Notes !== 'undefined') && Notes.menuOpen()) { Notes.hideMenu(); return; }
      if (hasSelection()) return;
      const r = wrap.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      if (isScroll() || (x > .3 && x < .7)) App.toggleUI();
      else if (x <= .3) prev();
      else next();
    });
  }

  function hasSelection() {
    const s = window.getSelection();
    return s && !s.isCollapsed && s.toString().trim().length > 0;
  }

  /* ---------------- Vitesse de lecture & temps restant ---------------- */
  function trackSpeed() {
    const now = Date.now();
    const dt = (now - lastTurn) / 60000;
    lastTurn = now;
    if (isScroll() || !rec || !rec.lengths) return;
    if (dt < 0.05 || dt > 5) return;  // ignore feuilletage et pauses
    const charsPerPage = rec.lengths[spine] / pages;
    const cpm = charsPerPage / dt;
    const prevCpm = parseFloat(localStorage.getItem('lecture.cpm')) || 1100;
    const blended = prevCpm * 0.9 + Math.max(300, Math.min(4000, cpm)) * 0.1;
    localStorage.setItem('lecture.cpm', blended.toFixed(0));
  }

  function formatMinutes(min) {
    min = Math.max(1, Math.round(min));
    if (min < 60) return min + ' min';
    const h = Math.floor(min / 60), m = min % 60;
    return h + ' h' + (m ? ' ' + String(m).padStart(2, '0') : '');
  }

  function globalProgress() {
    const L = (rec && rec.lengths) || (book ? book.spine.map(() => 1) : [1]);
    const total = L.reduce((a, b) => a + b, 0);
    const before = L.slice(0, spine).reduce((a, b) => a + b, 0);
    const within = isScroll() ? getFrac() : (pages > 1 ? page / pages : 0);
    return { g: Math.min(1, (before + within * (L[spine] || 0)) / total), total, before, L, within };
  }

  /* ---------------- Interface ---------------- */
  function currentTocIndex() {
    if (!book) return -1;
    let idx = -1;
    const content = el['page-content'];
    book.toc.forEach((t, i) => {
      if (t.spine < spine || (t.spine === spine && !t.frag)) { idx = i; return; }
      if (t.spine === spine && t.frag) {
        let target = null;
        try { target = content.querySelector('#' + CSS.escape(t.frag)); } catch (e) {}
        if (!target) { idx = i; return; }
        if (isScroll()) {
          if (target.offsetTop <= el['page-viewport'].scrollTop + 40) idx = i;
        } else {
          const r = target.getBoundingClientRect(), c = content.getBoundingClientRect();
          const p = Math.floor((r.left - c.left + 2) / stepWidth());
          if (p <= page) idx = i;
        }
      }
    });
    return idx;
  }

  function updateChrome() { updateFooter(); if ((typeof Notes !== 'undefined')) Notes.onPageChange(); }

  function updateFooter() {
    if (!book) return;
    const ti = currentTocIndex();
    const chapterTitle = ti >= 0 ? book.toc[ti].label : rec.title;
    el['f-left'].textContent = chapterTitle;
    currentLabel = chapterTitle;
    el['r-chapter-title'].textContent = chapterTitle;

    const { g, L, within } = globalProgress();
    const cpm = parseFloat(localStorage.getItem('lecture.cpm')) || 1100;
    const remainingChapter = (1 - within) * (L[spine] || 0) / cpm;
    if (isScroll()) {
      el['f-right'].textContent = formatMinutes(remainingChapter) + ' restantes dans le chapitre';
    } else {
      const left = pages - page - 1;
      el['f-right'].textContent = left === 0 ? 'Dernière page du chapitre' : (left === 1 ? '1 page restante' : left + ' pages restantes') + ' · ' + formatMinutes(remainingChapter);
    }
    const remainingBook = (1 - g) * L.reduce((a, b) => a + b, 0) / cpm;
    el['b-percent'].textContent = Math.round(g * 100) + ' %';
    el['b-time'].textContent = formatMinutes(remainingBook);
    const slider = el['progress-slider'];
    if (document.activeElement !== slider) { slider.value = Math.round(g * 1000); setRangeFill(slider); }

    // surligne le chapitre en cours dans le sommaire
    el['toc-list'].querySelectorAll('a').forEach((a, i) => a.classList.toggle('current', i === ti));
  }

  function setRangeFill(r) {
    const p = (r.value - r.min) / (r.max - r.min) * 100;
    r.style.setProperty('--p', p + '%');
  }

  function buildToc() {
    const list = el['toc-list'];
    list.innerHTML = '';
    book.toc.forEach(t => {
      const a = document.createElement('a');
      a.href = '#';
      a.className = 'd' + t.depth;
      const label = document.createElement('span');
      label.textContent = t.label || '—';
      a.appendChild(label);
      a.addEventListener('click', e => {
        e.preventDefault();
        App.closeSheets();
        goTo(t.spine, { frag: t.frag });
      });
      list.appendChild(a);
    });
  }

  /* ---------------- Sauvegarde de la position ---------------- */
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 600);
  }

  function saveNow() {
    clearTimeout(saveTimer);
    if (!rec || !book) return;
    const { g } = globalProgress();
    rec.position = { spine, frac: getFrac() };
    rec.progress = g;
    rec.lastOpened = Date.now();
    DB.patchBook(rec.id, { position: rec.position, progress: rec.progress, lastOpened: rec.lastOpened }).catch(console.error);
  }

  /* La page courante contient-elle la position (spine, frac) ? */
  function isOnCurrentPage(s, f) {
    if (s !== spine) return false;
    if (isScroll()) return Math.abs(f - getFrac()) < 0.03;
    return Math.round(f * (pages - 1)) === page;
  }

  /* Premier texte visible de la page (extrait pour les signets) */
  function pageExcerpt() {
    const content = el['page-content'], vp = el['page-viewport'].getBoundingClientRect();
    const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    let n, out = '';
    while ((n = walker.nextNode())) {
      if (!n.textContent.trim() || n.parentElement.closest('.chapter-nav')) continue;
      const r = document.createRange(); r.selectNodeContents(n);
      const b = r.getBoundingClientRect();
      if (b.right > vp.left && b.left < vp.right && b.bottom > vp.top && b.top < vp.bottom) {
        out += n.textContent + ' ';
        if (out.length > 160) break;
      }
    }
    return out.replace(/\s+/g, ' ').trim().slice(0, 140);
  }

  return { init, open, close, next, prev, relayout, rerender, setRangeFill, saveNow, goTo, getFrac, isOnCurrentPage, pageExcerpt,
    get record() { return rec; }, get spine() { return spine; }, get label() { return currentLabel; }, get book() { return book; } };
})();
