/* Surlignages, notes et signets */
const Notes = (() => {
  const $ = id => document.getElementById(id);
  const COLORS = ['yellow', 'green', 'blue', 'pink'];
  let menuMode = null;      // 'new' (sélection) ou 'edit' (surlignage existant)
  let pendingRange = null;  // { start, end, text }
  let currentId = null;     // surlignage en cours d'édition
  let noteTarget = null;
  let selTimer = null;

  const rec = () => Reader.record;
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const content = () => $('page-content');

  function save() {
    const r = rec();
    if (!r) return;
    DB.patchBook(r.id, { highlights: r.highlights || [], bookmarks: r.bookmarks || [] }).catch(console.error);
  }

  /* ---------- Positions texte (décalages de caractères dans la section) ---------- */
  function navPrefixLen(root) {
    const f = root.firstElementChild;
    return f && f.classList.contains('chapter-nav') ? f.textContent.length : 0;
  }
  function offsetOf(root, node, off) {
    const r = document.createRange();
    r.setStart(root, 0);
    r.setEnd(node, off);
    return r.toString().length - navPrefixLen(root);
  }
  function textNodes(root) {
    const out = [];
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: n => n.parentElement && n.parentElement.closest('.chapter-nav') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
    });
    let n;
    while ((n = w.nextNode())) out.push(n);
    return out;
  }

  function wrap(root, h) {
    let acc = 0;
    for (const node of textNodes(root)) {
      const len = node.textContent.length;
      const s = Math.max(h.start, acc), e = Math.min(h.end, acc + len);
      if (s < e) {
        let target = node;
        if (s - acc > 0) target = target.splitText(s - acc);
        if (e - s < target.textContent.length) target.splitText(e - s);
        const mark = document.createElement('mark');
        mark.className = 'hl ' + h.color + (h.note ? ' has-note' : '');
        mark.dataset.id = h.id;
        target.parentNode.insertBefore(mark, target);
        mark.appendChild(target);
      }
      acc += len;
      if (acc >= h.end) break;
    }
  }

  function unwrap(id) {
    content().querySelectorAll(`mark[data-id="${id}"]`).forEach(m => {
      const p = m.parentNode;
      while (m.firstChild) p.insertBefore(m.firstChild, m);
      p.removeChild(m);
      p.normalize();
    });
  }

  /* Appelé par le lecteur après le rendu d'une section */
  function decorate(root, spine) {
    const r = rec();
    if (!r || !r.highlights) return;
    r.highlights.filter(h => h.spine === spine).sort((a, b) => a.start - b.start).forEach(h => {
      try { wrap(root, h); } catch (e) { console.warn(e); }
    });
  }

  /* ---------- Menu flottant ---------- */
  function showMenu(rect, mode) {
    const m = $('hl-menu');
    menuMode = mode;
    m.classList.toggle('edit', mode === 'edit');
    m.classList.add('on');
    const w = m.offsetWidth, h = m.offsetHeight;
    // sous la sélection : le menu natif d'iOS (Copier, Rechercher…) s'affiche au-dessus
    let top = rect.bottom + 14;
    if (top + h > window.innerHeight - 20) top = Math.max(60, rect.top - h - 14);
    let left = rect.left + rect.width / 2 - w / 2;
    left = Math.max(10, Math.min(window.innerWidth - w - 10, left));
    m.style.top = top + 'px';
    m.style.left = left + 'px';
    m.querySelectorAll('.dot').forEach(d => {
      const h2 = mode === 'edit' && rec().highlights.find(x => x.id === currentId);
      d.classList.toggle('on', !!h2 && h2.color === d.dataset.color);
    });
  }
  function hideMenu() { $('hl-menu').classList.remove('on'); menuMode = null; }
  const menuOpen = () => $('hl-menu').classList.contains('on');

  function onSelection() {
    clearTimeout(selTimer);
    selTimer = setTimeout(() => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount || !rec()) { if (menuMode === 'new') hideMenu(); return; }
      const range = sel.getRangeAt(0);
      const root = content();
      if (!root.contains(range.commonAncestorContainer)) return;
      const text = range.toString().trim();
      if (!text) return;
      pendingRange = {
        start: offsetOf(root, range.startContainer, range.startOffset),
        end: offsetOf(root, range.endContainer, range.endOffset),
        text: range.toString().replace(/\s+/g, ' ').trim()
      };
      currentId = null;
      showMenu(range.getBoundingClientRect(), 'new');
    }, 280);
  }

  function createHighlight(color) {
    const r = rec();
    if (!pendingRange || pendingRange.end <= pendingRange.start) return null;
    r.highlights = r.highlights || [];
    const h = { id: uid(), spine: Reader.spine, start: pendingRange.start, end: pendingRange.end,
      text: pendingRange.text, color, note: '', chapter: Reader.label, createdAt: Date.now() };
    r.highlights.push(h);
    window.getSelection().removeAllRanges();
    wrap(content(), h);
    save();
    pendingRange = null;
    return h;
  }

  function setColor(color) {
    if (menuMode === 'new') { createHighlight(color); hideMenu(); return; }
    const h = rec().highlights.find(x => x.id === currentId);
    if (!h) return;
    h.color = color;
    content().querySelectorAll(`mark[data-id="${h.id}"]`).forEach(m => { COLORS.forEach(c => m.classList.remove(c)); m.classList.add(color); });
    save();
    hideMenu();
  }

  function openHighlight(id, markEl) {
    currentId = id;
    const marks = content().querySelectorAll(`mark[data-id="${id}"]`);
    const rect = (markEl || marks[0]).getBoundingClientRect();
    showMenu(rect, 'edit');
  }

  function removeHighlight(id) {
    const r = rec();
    r.highlights = (r.highlights || []).filter(h => h.id !== id);
    unwrap(id);
    save();
  }

  /* ---------- Notes ---------- */
  function openNote(h) {
    noteTarget = h;
    $('note-quote').textContent = h.text;
    $('note-text').value = h.note || '';
    hideMenu();
    App.openSheet('sheet-note');
  }
  function saveNote() {
    if (!noteTarget) return;
    noteTarget.note = $('note-text').value.trim();
    content().querySelectorAll(`mark[data-id="${noteTarget.id}"]`).forEach(m => m.classList.toggle('has-note', !!noteTarget.note));
    save();
    App.closeSheets();
    $('note-text').blur();
    App.toast(noteTarget.note ? 'Note enregistrée' : 'Note retirée');
    noteTarget = null;
  }

  /* ---------- Signets ---------- */
  function currentBookmark() {
    const r = rec();
    return r && (r.bookmarks || []).find(b => Reader.isOnCurrentPage(b.spine, b.frac));
  }
  function toggleBookmark() {
    const r = rec();
    if (!r) return;
    r.bookmarks = r.bookmarks || [];
    const existing = currentBookmark();
    if (existing) {
      r.bookmarks = r.bookmarks.filter(b => b !== existing);
      App.toast('Signet retiré');
    } else {
      r.bookmarks.push({ id: uid(), spine: Reader.spine, frac: Reader.getFrac(), chapter: Reader.label,
        excerpt: Reader.pageExcerpt(), progress: r.progress || 0, createdAt: Date.now() });
      App.toast('Signet ajouté');
    }
    save();
    onPageChange();
  }
  function onPageChange() {
    const on = !!currentBookmark();
    $('btn-bookmark').classList.toggle('active', on);
    $('ribbon').classList.toggle('on', on);
    if (menuMode === 'edit') hideMenu();
  }

  /* ---------- Listes ---------- */
  function fmtDate(t) { return new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }); }

  function renderLists() {
    const r = rec();
    if (!r) return;
    const order = (a, b) => a.spine - b.spine || (a.start ?? a.frac) - (b.start ?? b.frac);

    const bm = $('bm-list');
    bm.innerHTML = '';
    const bms = (r.bookmarks || []).slice().sort(order);
    if (!bms.length) bm.innerHTML = '<p class="ann-empty">Aucun signet. Touche l\'icône signet en haut pour marquer une page.</p>';
    bms.forEach(b => {
      const item = annItem(b.chapter || 'Signet', b.excerpt, '', Math.round((b.progress || 0) * 100) + ' % · ' + fmtDate(b.createdAt), () => {
        App.closeSheets(); Reader.goTo(b.spine, { frac: b.frac });
      }, () => { r.bookmarks = r.bookmarks.filter(x => x.id !== b.id); save(); renderLists(); onPageChange(); });
      bm.appendChild(item);
    });

    const hl = $('hl-list');
    hl.innerHTML = '';
    const hls = (r.highlights || []).slice().sort(order);
    if (!hls.length) hl.innerHTML = '<p class="ann-empty">Aucun surlignage. Sélectionne du texte (appui long) pour surligner ou ajouter une note.</p>';
    hls.forEach(h => {
      const item = annItem(h.chapter || '', h.text, h.note, fmtDate(h.createdAt), () => {
        App.closeSheets(); Reader.goTo(h.spine, { hl: h.id });
      }, () => { removeHighlight(h.id); renderLists(); }, h.color);
      hl.appendChild(item);
    });
    document.querySelector('#toc-tabs [data-v="bookmarks"]').textContent = 'Signets' + (bms.length ? ` (${bms.length})` : '');
    document.querySelector('#toc-tabs [data-v="highlights"]').textContent = 'Notes' + (hls.length ? ` (${hls.length})` : '');
  }

  function annItem(title, text, note, meta, onOpen, onDelete, color) {
    const a = document.createElement('div');
    a.className = 'ann-item' + (color ? ' c-' + color : '');
    const body = document.createElement('div');
    body.className = 'ann-body';
    const t = document.createElement('small'); t.textContent = title;
    const q = document.createElement('p'); q.textContent = text || '';
    body.append(t, q);
    if (note) { const n = document.createElement('div'); n.className = 'ann-note'; n.textContent = note; body.appendChild(n); }
    const m = document.createElement('small'); m.className = 'ann-meta'; m.textContent = meta; body.appendChild(m);
    const del = document.createElement('button');
    del.className = 'ann-del'; del.setAttribute('aria-label', 'Supprimer');
    del.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    del.addEventListener('click', e => { e.stopPropagation(); onDelete(); });
    a.append(body, del);
    a.addEventListener('click', onOpen);
    return a;
  }

  function switchTab(v) {
    document.querySelectorAll('#toc-tabs button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
    document.querySelectorAll('#sheet-toc .tab-panel').forEach(p => p.classList.toggle('hidden', !p.dataset.tab.split(' ').includes(v)));
  }

  /* ---------- Export ---------- */
  function buildMarkdown() {
    const r = rec();
    const lines = [`# ${r.title}`, r.author ? `*${r.author}*` : '', ''];
    const hls = (r.highlights || []).slice().sort((a, b) => a.spine - b.spine || a.start - b.start);
    if (hls.length) {
      lines.push('## Surlignages et notes', '');
      let chap = null;
      hls.forEach(h => {
        if (h.chapter !== chap) { chap = h.chapter; lines.push(`### ${chap || 'Sans titre'}`, ''); }
        lines.push('> ' + h.text.replace(/\n/g, ' '), '');
        if (h.note) lines.push('**Note :** ' + h.note, '');
      });
    }
    const bms = (r.bookmarks || []).slice().sort((a, b) => a.spine - b.spine || a.frac - b.frac);
    if (bms.length) {
      lines.push('## Signets', '');
      bms.forEach(b => lines.push(`- **${b.chapter || ''}** (${Math.round((b.progress || 0) * 100)} %) : ${b.excerpt || ''}`));
      lines.push('');
    }
    lines.push('', `_Exporté depuis Lecture le ${new Date().toLocaleDateString('fr-FR')}_`);
    return lines.join('\n');
  }

  async function exportNotes() {
    const r = rec();
    if (!r || (!(r.highlights || []).length && !(r.bookmarks || []).length)) { App.toast('Rien à exporter pour l\'instant'); return; }
    const md = buildMarkdown();
    const name = r.title.replace(/[\\/:*?"<>|]+/g, '').slice(0, 60) + ' - notes.md';
    const file = new File([md], name, { type: 'text/markdown' });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: r.title }); return; }
      if (navigator.share) { await navigator.share({ title: r.title, text: md }); return; }
    } catch (e) { if (e.name === 'AbortError') return; }
    const url = URL.createObjectURL(file);
    const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  /* ---------- Initialisation ---------- */
  function init() {
    document.addEventListener('selectionchange', onSelection);
    const menu = $('hl-menu');
    // empêche le menu de faire perdre la sélection
    menu.addEventListener('mousedown', e => e.preventDefault());
    menu.addEventListener('touchstart', e => { if (e.target.closest('button')) e.preventDefault(); }, { passive: false });
    menu.addEventListener('touchend', e => { const b = e.target.closest('button'); if (b) { e.preventDefault(); b.click(); } });
    menu.querySelectorAll('.dot').forEach(d => d.addEventListener('click', () => setColor(d.dataset.color)));
    $('hl-note').addEventListener('click', () => {
      let h = menuMode === 'new' ? createHighlight('yellow') : rec().highlights.find(x => x.id === currentId);
      if (h) openNote(h);
    });
    $('hl-copy').addEventListener('click', async () => {
      const text = menuMode === 'new' ? (pendingRange && pendingRange.text) : (rec().highlights.find(x => x.id === currentId) || {}).text;
      try { await navigator.clipboard.writeText(text || ''); App.toast('Copié'); } catch (e) { App.toast('Copie impossible'); }
      window.getSelection().removeAllRanges();
      hideMenu();
    });
    $('hl-del').addEventListener('click', () => { if (currentId) removeHighlight(currentId); hideMenu(); });
    $('note-save').addEventListener('click', saveNote);
    $('btn-bookmark').addEventListener('click', toggleBookmark);
    $('btn-toc').addEventListener('click', () => { renderLists(); });
    document.querySelectorAll('#toc-tabs button').forEach(b => b.addEventListener('click', () => { switchTab(b.dataset.v); renderLists(); }));
    $('btn-export').addEventListener('click', exportNotes);
  }
  document.addEventListener('DOMContentLoaded', init);

  return { decorate, onPageChange, openHighlight, hideMenu, menuOpen, buildMarkdown };
})();
