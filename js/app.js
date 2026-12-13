/* Application : bibliothèque, import, réglages, feuilles */
const App = (() => {
  const $ = id => document.getElementById(id);
  const SKEY = 'lecture.settings';

  const FONTS = {
    serif: '"New York", "Iowan Old Style", Palatino, Georgia, serif',
    georgia: 'Georgia, "Times New Roman", serif',
    sans: '-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif',
    rounded: 'ui-rounded, "SF Pro Rounded", -apple-system, system-ui, sans-serif'
  };
  const THEME_COLORS = { light: '#e9ecf3', sepia: '#e8dcc4', dark: '#0c0d14', oled: '#000000' };

  const defaults = {
    theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
    fontSize: 19, font: 'serif', lineHeight: 1.6, margins: 24, glass: 50,
    flow: 'paged', ambient: 'cover', justify: true, hyphens: true, publisher: false
  };
  let settings = Object.assign({}, defaults, JSON.parse(localStorage.getItem(SKEY) || '{}'));
  const getSettings = () => settings;

  let coverUrls = [];
  let uiTimer = null;
  let sheetBook = null;

  /* ---------------- Réglages ---------------- */
  function saveSettings() { localStorage.setItem(SKEY, JSON.stringify(settings)); }

  function applySettings() {
    const root = document.documentElement.style;
    document.body.dataset.theme = settings.theme;
    root.setProperty('--font-size', settings.fontSize + 'px');
    root.setProperty('--read-font', FONTS[settings.font] || FONTS.serif);
    root.setProperty('--line-height', settings.lineHeight);
    root.setProperty('--margin', settings.margins + 'px');
    root.setProperty('--glass-alpha', (0.92 - settings.glass * 0.0072).toFixed(3));
    document.body.classList.toggle('ambient-cover', settings.ambient === 'cover');
    document.body.classList.toggle('ambient-plain', settings.ambient === 'plain');
    const content = $('page-content');
    content.classList.toggle('justify', settings.justify);
    content.classList.toggle('hyphens', settings.hyphens);
    content.classList.toggle('publisher', settings.publisher);
    document.documentElement.style.background = THEME_COLORS[settings.theme];
    document.querySelector('meta[name="theme-color"]').setAttribute('content', THEME_COLORS[settings.theme]);
    syncSettingsUI();
  }

  function syncSettingsUI() {
    document.querySelectorAll('#themes button').forEach(b => b.classList.toggle('on', b.dataset.theme === settings.theme));
    const seg = (id, v) => document.querySelectorAll(`#${id} button`).forEach(b => b.classList.toggle('on', b.dataset.v === v));
    seg('font-family', settings.font); seg('flow', settings.flow); seg('ambient-mode', settings.ambient);
    const set = (id, v) => { const r = $(id); r.value = v; Reader.setRangeFill(r); };
    set('font-size', settings.fontSize); set('line-height', settings.lineHeight); set('margins', settings.margins); set('glass', settings.glass);
    $('lh-out').textContent = Number(settings.lineHeight).toFixed(2);
    $('mg-out').textContent = settings.margins + ' px';
    $('gl-out').textContent = settings.glass + ' %';
    $('justify').checked = settings.justify; $('hyphens').checked = settings.hyphens; $('publisher').checked = settings.publisher;
  }

  function update(patch, mode = 'relayout') {
    Object.assign(settings, patch);
    saveSettings();
    applySettings();
    if (mode === 'relayout') Reader.relayout();
    else if (mode === 'rerender') Reader.rerender();
  }

  function bindSettings() {
    document.querySelectorAll('#themes button').forEach(b => b.addEventListener('click', () => update({ theme: b.dataset.theme }, 'none')));
    const segBind = (id, key, mode) => document.querySelectorAll(`#${id} button`).forEach(b =>
      b.addEventListener('click', () => update({ [key]: b.dataset.v }, mode)));
    segBind('font-family', 'font', 'relayout');
    segBind('flow', 'flow', 'rerender');
    segBind('ambient-mode', 'ambient', 'none');

    let rt;
    const rangeBind = (id, key, parse, mode) => $(id).addEventListener('input', e => {
      Object.assign(settings, { [key]: parse(e.target.value) });
      saveSettings(); applySettings();
      if (mode === 'relayout') { clearTimeout(rt); rt = setTimeout(() => Reader.relayout(), 120); }
    });
    rangeBind('font-size', 'fontSize', v => parseInt(v, 10), 'relayout');
    rangeBind('line-height', 'lineHeight', parseFloat, 'relayout');
    rangeBind('margins', 'margins', v => parseInt(v, 10), 'relayout');
    rangeBind('glass', 'glass', v => parseInt(v, 10), 'none');
    $('font-dec').addEventListener('click', () => update({ fontSize: Math.max(14, settings.fontSize - 1) }));
    $('font-inc').addEventListener('click', () => update({ fontSize: Math.min(30, settings.fontSize + 1) }));
    $('justify').addEventListener('change', e => update({ justify: e.target.checked }));
    $('hyphens').addEventListener('change', e => update({ hyphens: e.target.checked }));
    $('publisher').addEventListener('change', e => update({ publisher: e.target.checked }, 'rerender'));
  }

  /* ---------------- Feuilles ---------------- */
  function openSheet(id) {
    closeSheets(true);
    $('scrim').classList.add('on');
    $(id).classList.add('on');
    clearTimeout(uiTimer);
    if (id === 'sheet-toc') {
      const cur = document.querySelector('#toc-list a.current');
      if (cur) setTimeout(() => cur.scrollIntoView({ block: 'center' }), 50);
    }
  }
  function closeSheets(silent) {
    document.querySelectorAll('.sheet.on').forEach(s => { s.classList.remove('on'); s.style.transform = ''; });
    $('scrim').classList.remove('on');
  }
  function bindSheets() {
    $('scrim').addEventListener('click', () => closeSheets());
    document.querySelectorAll('.sheet').forEach(sheet => {
      let sy = 0, dy = 0, drag = false;
      sheet.addEventListener('touchstart', e => {
        if (sheet.scrollTop > 0 || e.target.closest('input')) return;
        drag = true; sy = e.touches[0].clientY; dy = 0;
        sheet.style.transition = 'none';
      }, { passive: true });
      sheet.addEventListener('touchmove', e => {
        if (!drag) return;
        dy = Math.max(0, e.touches[0].clientY - sy);
        if (dy > 0) sheet.style.transform = `translateY(${dy}px)`;
      }, { passive: true });
      sheet.addEventListener('touchend', () => {
        if (!drag) return;
        drag = false; sheet.style.transition = '';
        if (dy > 90) closeSheets(); else sheet.style.transform = '';
      });
    });
  }

  /* ---------------- Toast ---------------- */
  let toastTimer;
  function toast(msg, ms = 2400) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('on'), ms);
  }

  /* ---------------- Import ---------------- */
  async function importFiles(files) {
    if (!files || !files.length) return;
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    const existing = await DB.allBooks();
    let added = 0;
    for (const file of Array.from(files)) {
      try {
        toast(`Import de « ${file.name.replace(/\.epub$/i, '')} »…`, 60000);
        const data = await file.arrayBuffer();
        const epub = await Epub.open(data);
        const dup = existing.find(b => b.title === epub.title && b.author === epub.author && b.size === file.size);
        if (dup) { toast('Ce livre est déjà dans ta bibliothèque'); continue; }
        const coverBlob = await epub.coverBlob();
        const record = {
          id: (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)),
          title: epub.title, author: epub.author, language: epub.language,
          size: file.size, addedAt: Date.now(), lastOpened: 0,
          cover: coverBlob ? { type: coverBlob.type, data: await coverBlob.arrayBuffer() } : null,
          lengths: await epub.measure(),
          position: { spine: 0, frac: 0 }, progress: 0
        };
        epub.destroy();
        await DB.putFile(record.id, data);
        await DB.putBook(record);
        existing.push(record);
        added++;
      } catch (err) {
        console.error(err);
        toast(`Impossible d'importer ${file.name} : ${err.message || err}`, 4000);
        await new Promise(r => setTimeout(r, 1500));
      }
    }
    if (added) toast(added === 1 ? 'Livre ajouté à la bibliothèque' : `${added} livres ajoutés`);
    await renderLibrary();
  }

  /* ---------------- Bibliothèque ---------------- */
  function coverEl(b) {
    const c = document.createElement('div');
    c.className = 'cover';
    if (b.cover) {
      const url = URL.createObjectURL(new Blob([b.cover.data], { type: b.cover.type }));
      coverUrls.push(url);
      const img = document.createElement('img');
      img.src = url; img.alt = '';
      c.appendChild(img);
    } else {
      const hue = [...b.title].reduce((a, ch) => a + ch.charCodeAt(0), 0) % 360;
      c.style.background = `linear-gradient(150deg, hsl(${hue} 60% 55%), hsl(${(hue + 50) % 360} 65% 38%))`;
      const f = document.createElement('div');
      f.className = 'fallback';
      const t = document.createElement('b'); t.textContent = b.title;
      const a = document.createElement('span'); a.textContent = b.author || '';
      f.append(t, a);
      c.appendChild(f);
    }
    return c;
  }

  function pct(b) { return Math.round((b.progress || 0) * 100); }

  async function renderLibrary() {
    coverUrls.forEach(URL.revokeObjectURL); coverUrls = [];
    const books = (await DB.allBooks()).sort((a, b) => (b.lastOpened || b.addedAt) - (a.lastOpened || a.addedAt));
    const grid = $('book-grid'), cont = $('continue');
    grid.innerHTML = ''; cont.innerHTML = '';
    $('empty').classList.toggle('hidden', books.length > 0);
    $('lib-count').textContent = books.length ? (books.length === 1 ? '1 livre' : books.length + ' livres') + ' · disponibles hors ligne' : '';

    const current = books.find(b => b.lastOpened && (b.progress || 0) < 0.995);
    cont.classList.toggle('hidden', !current);
    if (current) {
      const card = document.createElement('div');
      card.className = 'continue-card glass';
      const info = document.createElement('div');
      info.className = 'info';
      info.innerHTML = '<div class="kicker">Reprendre la lecture</div><h2></h2><p></p><div class="bar"><i></i></div>';
      info.querySelector('h2').textContent = current.title;
      info.querySelector('p').textContent = (current.author ? current.author + ' · ' : '') + pct(current) + ' %';
      info.querySelector('.bar i').style.width = pct(current) + '%';
      card.append(coverEl(current), info);
      card.addEventListener('click', () => openBook(current.id));
      cont.appendChild(card);
    }

    books.forEach((b, i) => {
      const item = document.createElement('div');
      item.className = 'book';
      item.style.animationDelay = Math.min(i, 12) * 35 + 'ms';
      const meta = document.createElement('div');
      meta.className = 'meta';
      const title = document.createElement('b'); title.textContent = b.title;
      const small = document.createElement('small');
      const status = document.createElement('span');
      if (!b.lastOpened) { status.textContent = 'Nouveau'; status.className = 'badge-new'; }
      else if ((b.progress || 0) >= 0.995) status.textContent = 'Terminé ✓';
      else status.textContent = pct(b) + ' %';
      const more = document.createElement('button');
      more.className = 'more'; more.setAttribute('aria-label', 'Options');
      more.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/></svg>';
      more.addEventListener('click', e => { e.stopPropagation(); openBookSheet(b); });
      small.append(status, more);
      meta.append(title, small);
      if (b.lastOpened && b.progress < 0.995) {
        const bar = document.createElement('div'); bar.className = 'bar';
        const fill = document.createElement('i'); fill.style.width = pct(b) + '%';
        bar.appendChild(fill); meta.appendChild(bar);
      }
      item.append(coverEl(b), meta);
      item.addEventListener('click', () => openBook(b.id));
      // appui long = options
      let lp;
      item.addEventListener('touchstart', () => { lp = setTimeout(() => { lp = null; openBookSheet(b); }, 550); }, { passive: true });
      ['touchend', 'touchmove', 'touchcancel'].forEach(ev => item.addEventListener(ev, () => clearTimeout(lp), { passive: true }));
      item.addEventListener('contextmenu', e => { e.preventDefault(); openBookSheet(b); });
      grid.appendChild(item);
    });
  }

  function openBookSheet(b) {
    sheetBook = b;
    $('sb-title').textContent = b.title;
    $('sb-author').textContent = b.author || '';
    openSheet('sheet-book');
  }

  function bindBookSheet() {
    $('sb-open').addEventListener('click', () => { closeSheets(); if (sheetBook) openBook(sheetBook.id); });
    $('sb-reset').addEventListener('click', async () => {
      if (!sheetBook) return;
      await DB.patchBook(sheetBook.id, { position: { spine: 0, frac: 0 }, progress: 0 });
      closeSheets(); toast('Position remise au début'); renderLibrary();
    });
    $('sb-delete').addEventListener('click', async () => {
      if (!sheetBook) return;
      const btn = $('sb-delete');
      if (!btn.dataset.confirm) {
        btn.dataset.confirm = '1'; btn.textContent = 'Toucher à nouveau pour confirmer';
        setTimeout(() => { delete btn.dataset.confirm; btn.textContent = "Supprimer de l'appareil"; }, 3000);
        return;
      }
      delete btn.dataset.confirm; btn.textContent = "Supprimer de l'appareil";
      await DB.deleteBook(sheetBook.id);
      closeSheets(); toast('Livre supprimé'); renderLibrary();
    });
  }

  /* ---------------- Ouverture / fermeture d'un livre ---------------- */
  let ambientUrl = null;
  async function openBook(id) {
    const rec = await DB.getBook(id);
    const data = await DB.getFile(id);
    if (!rec || !data) { toast('Livre introuvable'); return; }
    if (ambientUrl) URL.revokeObjectURL(ambientUrl);
    const amb = $('ambient-cover');
    if (rec.cover) {
      ambientUrl = URL.createObjectURL(new Blob([rec.cover.data], { type: rec.cover.type }));
      amb.style.backgroundImage = `url("${ambientUrl}")`;
      amb.classList.add('has');
    } else { amb.style.backgroundImage = ''; amb.classList.remove('has'); }

    $('library').classList.remove('active');
    $('reader').classList.add('active');
    $('reader').setAttribute('aria-hidden', 'false');
    document.body.classList.add('reading');
    showUI(true);
    try {
      const epub = await Epub.open(data);
      await Reader.open(rec, epub);
      history.pushState({ reader: true }, '');
    } catch (err) {
      console.error(err);
      toast('Ce livre ne peut pas être ouvert : ' + (err.message || err), 4000);
      closeBook(true);
    }
  }

  function closeBook(fromPop) {
    closeSheets();
    Notes.hideMenu();
    Reader.close();
    $('reader').classList.remove('active');
    $('reader').setAttribute('aria-hidden', 'true');
    $('library').classList.add('active');
    document.body.classList.remove('reading');
    if (!fromPop && history.state && history.state.reader) history.back();
    setTimeout(renderLibrary, 150);
  }

  /* ---------------- Barres du lecteur ---------------- */
  function showUI(autoHide) {
    const r = $('reader');
    r.classList.remove('ui-hidden');
    clearTimeout(uiTimer);
    if (autoHide) uiTimer = setTimeout(() => r.classList.add('ui-hidden'), 2600);
  }
  function toggleUI() {
    const r = $('reader');
    clearTimeout(uiTimer);
    r.classList.toggle('ui-hidden');
  }

  /* ---------------- Démarrage ---------------- */
  /* Plein écran réel sur iPhone : en mode appli (écran d'accueil) avec la barre d'état
     translucide, iOS donne une hauteur de fenêtre trop courte (il manque la hauteur
     de la barre d'état), ce qui laisse une bande vide en bas. On utilise la hauteur de l'écran. */
  function fitScreen() {
    const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
    let h = window.innerHeight;
    if (standalone && screen && screen.height) {
      const landscape = matchMedia('(orientation: landscape)').matches;
      const sh = landscape ? Math.min(screen.width, screen.height) : Math.max(screen.width, screen.height);
      h = Math.max(h, sh);
    }
    document.documentElement.style.setProperty('--app-h', h + 'px');
    document.documentElement.style.setProperty('--gap-b', (h - window.innerHeight) + 'px');
    const v = document.getElementById('app-version');
    if (v) v.textContent = `v4 · ${standalone ? 'appli' : 'navigateur'} · ${window.innerHeight}/${h}`;
  }

  function init() {
    fitScreen();
    window.addEventListener('resize', fitScreen);
    window.addEventListener('orientationchange', () => setTimeout(fitScreen, 300));
    Reader.init(getSettings);
    applySettings();
    bindSettings();
    bindSheets();
    bindBookSheet();

    const onFiles = e => { importFiles(e.target.files).finally(() => { e.target.value = ''; }); };
    $('file-input').addEventListener('change', onFiles);
    document.querySelectorAll('.file-input-alt').forEach(i => i.addEventListener('change', onFiles));

    $('btn-back').addEventListener('click', () => closeBook());
    $('btn-toc').addEventListener('click', () => openSheet('sheet-toc'));
    $('btn-settings').addEventListener('click', () => openSheet('sheet-settings'));
    window.addEventListener('popstate', () => { if ($('reader').classList.contains('active')) closeBook(true); });

    // glisser-déposer (ordinateur)
    document.addEventListener('dragover', e => e.preventDefault());
    document.addEventListener('drop', e => { e.preventDefault(); importFiles(e.dataTransfer.files); });

    renderLibrary();

    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      navigator.serviceWorker.register('sw.js').then(reg => reg.update()).catch(err => console.warn('SW', err));
      // une nouvelle version vient d'être installée : on recharge une fois pour l'appliquer
      let reloaded = false;
      const hadController = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController || reloaded || document.body.classList.contains('reading')) return;
        reloaded = true; location.reload();
      });
    }
  }

  document.addEventListener('DOMContentLoaded', init);

  return { toast, toggleUI, closeSheets, openSheet, get settings() { return settings; } };
})();
