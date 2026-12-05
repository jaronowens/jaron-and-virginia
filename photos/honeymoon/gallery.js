(function () {
    'use strict';

    var SVG_NS = 'http://www.w3.org/2000/svg';

    function svgIcon(pathD, viewBox) {
        var svg = document.createElementNS(SVG_NS, 'svg');
        svg.setAttribute('viewBox', viewBox || '0 0 24 24');
        svg.setAttribute('width', '16');
        svg.setAttribute('height', '16');
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('fill', 'currentColor');
        var path = document.createElementNS(SVG_NS, 'path');
        path.setAttribute('d', pathD);
        svg.appendChild(path);
        return svg;
    }

    // Wide "panorama" frame icon
    var PANO_PATH = 'M2 7h20v10H2V7zm2 2v6h16V9H4zm3 5l3-3 2 2 2-2 3 3H7z';
    // Play triangle
    var PLAY_PATH = 'M8 5v14l11-7z';

    function escapeHtml(str) {
        return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    function thumbSize(p) {
        var w = p.width, h = p.height;
        if (!w || !h) return null;
        if (p.panorama === 2) {
            return { width: Math.round(w * 400 / h), height: 400 };
        }
        return { width: 600, height: Math.round(h * 600 / w) };
    }

    function buildItem(p, slug) {
        var a = document.createElement('a');
        var cls = ['gallery-item'];
        if (p.featured) cls.push('is-featured');
        if (p.panorama === 2) cls.push('is-pano', 'is-pano-h');
        else if (p.panorama === 1) cls.push('is-pano', 'is-pano-v');
        if (p.type === 'video') cls.push('is-video');
        a.className = cls.join(' ');
        a.setAttribute('href', p.url);
        a.setAttribute('data-gallery', slug);
        // GLightbox inserts descriptions as HTML, so escape user-entered captions.
        a.setAttribute('data-description', escapeHtml(p.caption || ''));
        if (p.type === 'video') a.setAttribute('data-type', 'video');

        var img = document.createElement('img');
        img.setAttribute('src', p.thumbnail);
        img.setAttribute('loading', 'lazy');
        var size = thumbSize(p);
        if (size) {
            img.setAttribute('width', size.width);
            img.setAttribute('height', size.height);
        }
        img.setAttribute('alt', p.caption || '');
        a.appendChild(img);

        if (p.panorama) {
            var pano = document.createElement('span');
            pano.className = 'badge-pano';
            pano.setAttribute('aria-hidden', 'true');
            pano.appendChild(svgIcon(PANO_PATH));
            a.appendChild(pano);
        }
        if (p.type === 'video') {
            var play = document.createElement('span');
            play.className = 'badge-play';
            play.setAttribute('aria-hidden', 'true');
            play.appendChild(svgIcon(PLAY_PATH));
            a.appendChild(play);
        }
        return a;
    }

    function render(categories, photos) {
        var container = document.getElementById('gallery');
        var nav = document.getElementById('category-nav');
        var groups = {};
        photos.forEach(function (p) {
            if (p.category === null || p.category === undefined) return;
            (groups[p.category] = groups[p.category] || []).push(p);
        });

        var rendered = 0;
        categories.forEach(function (cat) {
            var list = groups[cat.slug];
            if (!list || !list.length) return;
            list.sort(function (a, b) { return new Date(a.date) - new Date(b.date); });

            var section = document.createElement('section');
            section.className = 'gallery-category';
            section.id = cat.slug;
            var h2 = document.createElement('h2');
            h2.textContent = cat.name;
            section.appendChild(h2);
            var grid = document.createElement('div');
            grid.className = 'gallery-grid';
            list.forEach(function (p) { grid.appendChild(buildItem(p, cat.slug)); });
            section.appendChild(grid);
            container.appendChild(section);

            var link = document.createElement('a');
            link.setAttribute('href', '#' + cat.slug);
            link.textContent = cat.name;
            nav.appendChild(link);
            rendered++;
        });

        if (!rendered) {
            var msg = document.createElement('p');
            msg.className = 'gallery-message';
            msg.textContent = 'Photos coming soon!';
            container.appendChild(msg);
            return;
        }
        if (window.GLightbox) {
            GLightbox({ selector: '.gallery-item', descPosition: 'bottom' });
        }
    }

    function getJson(url) {
        return fetch(url).then(function (r) {
            if (!r.ok) throw new Error(url + ' ' + r.status);
            return r.json();
        });
    }

    var loading = document.getElementById('gallery-loading');
    var errorEl = document.getElementById('gallery-error');

    Promise.all([getJson('/api/categories'), getJson('/api/photos')])
        .then(function (res) { render(res[0], res[1]); })
        .catch(function (e) {
            console.error(e);
            errorEl.hidden = false;
        })
        .then(function () { loading.hidden = true; });
})();
