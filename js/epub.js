/* Lecture et analyse d'un fichier EPUB (EPUB 2 et 3) */
const Epub = (() => {

  function dirname(p) { const i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i + 1); }

  function resolvePath(base, rel) {
    if (!rel) return rel;
    rel = rel.split('#')[0];
    try { rel = decodeURIComponent(rel); } catch (e) {}
    if (/^[a-z]+:/i.test(rel)) return rel;
    const parts = (rel.startsWith('/') ? rel.slice(1) : dirname(base) + rel).split('/');
    const out = [];
    for (const p of parts) {
      if (p === '..') out.pop();
      else if (p !== '.' && p !== '') out.push(p);
    }
    return out.join('/');
  }

  function parseXML(text, type = 'application/xml') {
    let doc = new DOMParser().parseFromString(text, type);
    if (doc.getElementsByTagName('parsererror').length) {
      doc = new DOMParser().parseFromString(text, 'text/html');
    }
    return doc;
  }

  const byTag = (root, tag) => Array.from(root.getElementsByTagNameNS('*', tag));
  const first = (root, tag) => byTag(root, tag)[0];

  function zipFile(zip, path) {
    return zip.file(path) || zip.file(Object.keys(zip.files).find(k => k.toLowerCase() === path.toLowerCase()) || '\0');
  }

  class Book {
    constructor(zip) { this.zip = zip; this.urls = new Map(); }

    static async open(data) {
      const zip = await JSZip.loadAsync(data);
      const book = new Book(zip);
      await book._load();
      return book;
    }

    async text(path) {
      const f = zipFile(this.zip, path);
      if (!f) throw new Error('Fichier introuvable dans l\'EPUB : ' + path);
      return f.async('string');
    }

    async _load() {
      const container = parseXML(await this.text('META-INF/container.xml'));
      const rootfile = first(container, 'rootfile');
      if (!rootfile) throw new Error('EPUB invalide (container.xml)');
      this.opfPath = rootfile.getAttribute('full-path');
      const opf = parseXML(await this.text(this.opfPath));

      const meta = first(opf, 'metadata') || opf;
      const dc = tag => { const el = first(meta, tag); return el ? el.textContent.trim() : ''; };
      this.title = dc('title') || 'Sans titre';
      this.author = byTag(meta, 'creator').map(e => e.textContent.trim()).filter(Boolean).join(', ');
      this.language = dc('language');

      this.manifest = {};
      for (const item of byTag(opf, 'item')) {
        this.manifest[item.getAttribute('id')] = {
          id: item.getAttribute('id'),
          href: resolvePath(this.opfPath, item.getAttribute('href')),
          type: item.getAttribute('media-type') || '',
          props: item.getAttribute('properties') || ''
        };
      }
      const spineEl = first(opf, 'spine');
      this.spine = byTag(opf, 'itemref')
        .map(r => this.manifest[r.getAttribute('idref')])
        .filter(Boolean);
      if (!this.spine.length) throw new Error('EPUB sans contenu lisible');

      // Couverture
      let cover = Object.values(this.manifest).find(i => /cover-image/.test(i.props));
      if (!cover) {
        const m = byTag(meta, 'meta').find(e => e.getAttribute('name') === 'cover');
        if (m) cover = this.manifest[m.getAttribute('content')];
      }
      if (!cover) cover = Object.values(this.manifest).find(i => /^image\//.test(i.type) && /cover/i.test(i.id + i.href));
      this.coverPath = cover && /^image\//.test(cover.type) ? cover.href : null;

      // Table des matières
      this.toc = [];
      const nav = Object.values(this.manifest).find(i => /\bnav\b/.test(i.props));
      try {
        if (nav) this.toc = await this._navToc(nav.href);
      } catch (e) { console.warn(e); }
      if (!this.toc.length) {
        const ncxId = spineEl && spineEl.getAttribute('toc');
        const ncx = (ncxId && this.manifest[ncxId]) || Object.values(this.manifest).find(i => /ncx/.test(i.type));
        try { if (ncx) this.toc = await this._ncxToc(ncx.href); } catch (e) { console.warn(e); }
      }
      if (!this.toc.length) {
        this.toc = this.spine.map((s, i) => ({ label: 'Section ' + (i + 1), spine: i, frag: '', depth: 0 }));
      }
    }

    _tocEntry(label, href, base, depth) {
      const path = resolvePath(base, href);
      const frag = href.includes('#') ? href.split('#')[1] : '';
      const spine = this.spine.findIndex(s => s.href === path);
      if (spine < 0) return null;
      return { label: label.replace(/\s+/g, ' ').trim(), spine, frag, depth: Math.min(depth, 2) };
    }

    async _navToc(path) {
      const doc = parseXML(await this.text(path), 'application/xhtml+xml');
      const navs = byTag(doc, 'nav');
      const tocNav = navs.find(n => (n.getAttribute('epub:type') || n.getAttributeNS('http://www.idpf.org/2007/ops', 'type') || '').includes('toc')) || navs[0];
      if (!tocNav) return [];
      const out = [];
      const walk = (ol, depth) => {
        for (const li of Array.from(ol.children).filter(c => c.localName === 'li')) {
          const a = Array.from(li.children).find(c => c.localName === 'a');
          if (a && a.getAttribute('href')) {
            const e = this._tocEntry(a.textContent, a.getAttribute('href'), path, depth);
            if (e) out.push(e);
          }
          const sub = Array.from(li.children).find(c => c.localName === 'ol');
          if (sub) walk(sub, depth + 1);
        }
      };
      const ol = first(tocNav, 'ol');
      if (ol) walk(ol, 0);
      return out;
    }

    async _ncxToc(path) {
      const doc = parseXML(await this.text(path));
      const out = [];
      const walk = (parent, depth) => {
        for (const np of Array.from(parent.children).filter(c => c.localName === 'navPoint')) {
          const label = first(np, 'text');
          const content = first(np, 'content');
          if (content) {
            const e = this._tocEntry(label ? label.textContent : '', content.getAttribute('src'), path, depth);
            if (e) out.push(e);
          }
          walk(np, depth + 1);
        }
      };
      const navMap = first(doc, 'navMap');
      if (navMap) walk(navMap, 0);
      return out;
    }

    async blobUrl(path) {
      if (this.urls.has(path)) return this.urls.get(path);
      const f = zipFile(this.zip, path);
      if (!f) return '';
      const item = Object.values(this.manifest).find(i => i.href === path);
      const blob = new Blob([await f.async('arraybuffer')], { type: (item && item.type) || '' });
      const url = URL.createObjectURL(blob);
      this.urls.set(path, url);
      return url;
    }

    async coverBlob() {
      if (!this.coverPath) return null;
      const f = zipFile(this.zip, this.coverPath);
      if (!f) return null;
      const item = Object.values(this.manifest).find(i => i.href === this.coverPath);
      return new Blob([await f.async('arraybuffer')], { type: (item && item.type) || 'image/jpeg' });
    }

    /* Longueur (en caractères) de chaque section, pour la progression globale */
    async measure() {
      const lengths = [];
      for (const s of this.spine) {
        try {
          const t = await this.text(s.href);
          lengths.push(Math.max(1, t.replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').length));
        } catch (e) { lengths.push(1); }
      }
      return lengths;
    }

    /* Renvoie un fragment DOM propre et sûr pour la section i */
    async chapter(i, keepPublisherStyle) {
      const item = this.spine[i];
      const raw = await this.text(item.href);
      const doc = parseXML(raw, /html/.test(item.type) && !/xhtml/.test(item.type) ? 'text/html' : 'application/xhtml+xml');
      const body = doc.body || first(doc, 'body') || doc.documentElement;

      // Nettoyage (sécurité + respect du thème)
      for (const el of Array.from(body.querySelectorAll('script,style,link,iframe,object,embed,form,input,button,meta,title,head'))) el.remove();
      const keepAlign = /^(center|right|left|justify)$/;
      for (const el of Array.from(body.querySelectorAll('*'))) {
        for (const attr of Array.from(el.attributes)) {
          const n = attr.name.toLowerCase();
          if (n.startsWith('on')) el.removeAttribute(attr.name);
          else if (n === 'style') {
            const align = el.style && el.style.textAlign;
            const fontStyle = el.style && el.style.fontStyle;
            const fontWeight = el.style && el.style.fontWeight;
            el.removeAttribute('style');
            if (keepPublisherStyle) {
              if (align && keepAlign.test(align)) el.style.textAlign = align;
              if (fontStyle) el.style.fontStyle = fontStyle;
              if (fontWeight) el.style.fontWeight = fontWeight;
            }
          } else if ((n === 'href' || n === 'src' || n === 'xlink:href') && /^\s*javascript:/i.test(attr.value)) {
            el.removeAttribute(attr.name);
          }
        }
        if (!keepPublisherStyle) el.removeAttribute('class');
        if (el.localName === 'font') { el.removeAttribute('face'); el.removeAttribute('size'); el.removeAttribute('color'); }
      }

      // Images
      const imgs = Array.from(body.querySelectorAll('img'));
      for (const img of imgs) {
        const src = img.getAttribute('src');
        if (src && !/^(data|https?):/.test(src)) img.setAttribute('src', await this.blobUrl(resolvePath(item.href, src)));
        img.removeAttribute('width'); img.removeAttribute('height');
        img.setAttribute('loading', 'eager');
      }
      for (const im of byTag(body, 'image')) {
        const href = im.getAttribute('xlink:href') || im.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || im.getAttribute('href');
        if (href && !/^(data|https?):/.test(href)) {
          const url = await this.blobUrl(resolvePath(item.href, href));
          im.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', url);
          im.setAttribute('href', url);
        }
      }

      // Liens : on marque les liens internes
      for (const a of Array.from(body.querySelectorAll('a[href]'))) {
        const href = a.getAttribute('href');
        if (/^[a-z]+:/i.test(href)) { a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener'); continue; }
        const path = href.startsWith('#') ? item.href : resolvePath(item.href, href);
        const spine = this.spine.findIndex(s => s.href === path);
        a.dataset.spine = spine;
        a.dataset.frag = href.includes('#') ? href.split('#')[1] : '';
        a.setAttribute('href', '#');
      }

      const frag = document.createDocumentFragment();
      for (const node of Array.from(body.childNodes)) frag.appendChild(document.importNode(node, true));
      return frag;
    }

    destroy() { for (const u of this.urls.values()) URL.revokeObjectURL(u); this.urls.clear(); }
  }

  return { open: Book.open, resolvePath };
})();
