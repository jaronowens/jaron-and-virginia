/* Photo edit page: PIN gate, per-photo edit forms, conflict-aware saving. */
$(function () {
    'use strict';

    var PIN_KEY = 'editPin';
    var MAX_CAPTION = 500;

    var $modal = $('#pin-modal');
    var $pinForm = $('#pin-form');
    var $pinInput = $('#pin-input');
    var $pinError = $('#pin-error');
    var $list = $('#photo-list');
    var $filterBar = $('#filter-bar');
    var $pageStatus = $('#page-status');

    var categories = [];      // [{slug, name}]
    var currentFilter = 'all'; // 'all' | 'uncategorized' | slug
    var loaded = false;       // true once forms have been rendered
    var uidCounter = 0;

    /* ---------- API helpers ---------- */

    function getPin() {
        return sessionStorage.getItem(PIN_KEY) || '';
    }

    // Returns a jqXHR. Sends the PIN header on every call.
    function api(method, url, body) {
        var opts = {
            method: method,
            url: url,
            headers: { 'X-Edit-Pin': getPin() },
            dataType: 'json'
        };
        if (body !== undefined) {
            opts.contentType = 'application/json';
            opts.data = JSON.stringify(body);
        }
        return $.ajax(opts);
    }

    /* ---------- PIN gate ---------- */

    function showModal(message) {
        sessionStorage.removeItem(PIN_KEY);
        $pinError.text(message || '');
        $pinInput.val('');
        $modal.prop('hidden', false);
        $pinInput.trigger('focus');
    }

    function hideModal() {
        $modal.prop('hidden', true);
        $pinError.text('');
    }

    // Any 401 sends the user back to the PIN gate (typed form values stay in the DOM).
    function handleUnauthorized() {
        showModal('PIN required.');
    }

    function tryPin(pin, silent) {
        return $.ajax({
            method: 'POST',
            url: '/api/auth',
            headers: { 'X-Edit-Pin': pin }
        }).done(function () {
            sessionStorage.setItem(PIN_KEY, pin);
            hideModal();
            start();
        }).fail(function (xhr) {
            if (xhr.status === 401) {
                showModal(silent ? '' : 'Incorrect PIN.');
            } else {
                showModal('Could not reach the server. Try again.');
            }
        });
    }

    $pinForm.on('submit', function (e) {
        e.preventDefault();
        tryPin($.trim($pinInput.val()), false);
    });

    /* ---------- Loading ---------- */

    // Called after a successful auth. First time: render everything. Later: refresh.
    function start() {
        if (loaded) {
            refreshOthers();
            return;
        }
        $pageStatus.text('Loading…');
        var cats = $.getJSON('/api/categories');
        var photos = api('GET', '/api/photos?fresh=1');
        $.when(cats, photos).done(function (c, p) {
            categories = c[0];
            render(p[0]);
            loaded = true;
            $pageStatus.text('');
        }).fail(function (xhr) {
            if (xhr && xhr.status === 401) {
                handleUnauthorized();
            } else {
                $pageStatus.text('Failed to load photos. Reload the page to retry.');
            }
        });
    }

    function sortPhotos(photos) {
        return photos.slice().sort(function (a, b) {
            var au = a.category ? 1 : 0;
            var bu = b.category ? 1 : 0;
            if (au !== bu) { return au - bu; } // uncategorized first
            return new Date(a.date) - new Date(b.date);
        });
    }

    function render(photos) {
        buildFilterBar();
        $list.empty();
        $.each(sortPhotos(photos), function (_, photo) {
            $list.append(buildForm(photo));
        });
        applyFilter();
    }

    /* ---------- Form construction ---------- */

    function formatDate(iso) {
        var d = new Date(iso);
        return isNaN(d) ? String(iso) : d.toLocaleString();
    }

    function buildForm(photo) {
        var uid = 'photo-' + (++uidCounter);
        var $form = $('<form class="photo-form" novalidate></form>')
            .attr('data-id', photo.id);

        // Thumbnail + badges
        var $media = $('<div class="photo-media"></div>');
        var $link = $('<a target="_blank" rel="noopener"></a>').attr('href', photo.url);
        $('<img loading="lazy">').attr({ src: photo.thumbnail, alt: photo.id }).appendTo($link);
        $media.append($link);
        var $badges = $('<div class="photo-badges"></div>');
        if (photo.type === 'video') {
            $badges.append($('<span class="badge badge-video"></span>').text('Video'));
        }
        if (photo.panorama > 0) {
            $badges.append($('<span class="badge badge-panorama"></span>').text('Panorama'));
        }
        $media.append($badges);

        // Fields
        var $fields = $('<div class="photo-fields"></div>');
        $fields.append($('<small class="photo-meta"></small>')
            .text(photo.id + ' • ' + formatDate(photo.date)));

        var $capLabel = $('<label></label>').attr('for', uid + '-caption').text('Caption');
        var $caption = $('<textarea name="caption"></textarea>')
            .attr({ id: uid + '-caption', maxlength: MAX_CAPTION });
        var $count = $('<div class="char-count" aria-hidden="true"></div>');

        var $catLabel = $('<label></label>').attr('for', uid + '-category').text('Category');
        var $select = $('<select name="category"></select>').attr('id', uid + '-category');
        $select.append($('<option></option>').val('').text('— Uncategorized —'));
        $.each(categories, function (_, c) {
            $select.append($('<option></option>').val(c.slug).text(c.name));
        });

        var $featured = $('<input type="checkbox" name="featured">').attr('id', uid + '-featured');
        var $featLabel = $('<label></label>').attr('for', uid + '-featured').text('Featured?');

        $fields.append($capLabel, $caption, $count, $catLabel, $select,
            $('<div></div>').append($featured, ' ', $featLabel));

        // Actions + status
        var $edit = $('<button type="button" class="btn-edit"></button>').text('Edit');
        var $save = $('<button type="submit" class="btn-save"></button>').text('Save');
        var $status = $('<span class="photo-status" aria-live="polite"></span>');
        $fields.append($('<div class="photo-actions"></div>').append($edit, $save, $status));

        $form.append($media, $fields);

        populate($form, photo);
        setLocked($form, true);
        return $form;
    }

    // Fill the form from a server record and remember it as the "last loaded" state.
    function populate($form, rec) {
        var saved = {
            caption: rec.caption || '',
            category: rec.category || '',
            featured: !!rec.featured
        };
        $form.data('saved', saved);
        $form.attr('data-updated-at', rec.updatedAt || '');
        $form.attr('data-category', saved.category);
        $form.toggleClass('is-featured', saved.featured);
        restore($form);
    }

    // Reset the inputs to the last loaded values.
    function restore($form) {
        var saved = $form.data('saved');
        $form.find('[name=caption]').val(saved.caption);
        $form.find('[name=category]').val(saved.category);
        $form.find('[name=featured]').prop('checked', saved.featured);
        updateCount($form);
    }

    function updateCount($form) {
        var len = $form.find('[name=caption]').val().length;
        $form.find('.char-count').text(len + '/' + MAX_CAPTION);
    }

    function setLocked($form, locked) {
        $form.find('textarea, select, input[type=checkbox], .btn-save').prop('disabled', locked);
        $form.toggleClass('is-editing', !locked);
        $form.find('.btn-edit').text(locked ? 'Edit' : 'Cancel').prop('disabled', false);
    }

    function setStatus($form, text, isError) {
        $form.find('.photo-status').text(text).toggleClass('is-error', !!isError);
    }

    /* ---------- Form events (delegated) ---------- */

    $list.on('input', '[name=caption]', function () {
        updateCount($(this).closest('form'));
    });

    $list.on('click', '.btn-edit', function () {
        var $form = $(this).closest('form');
        if ($form.hasClass('is-editing')) {
            restore($form); // Cancel
            setLocked($form, true);
            setStatus($form, '');
        } else {
            setLocked($form, false);
            setStatus($form, '');
            $form.find('[name=caption]').trigger('focus');
        }
    });

    $list.on('submit', '.photo-form', function (e) {
        e.preventDefault();
        save($(this));
    });

    /* ---------- Saving ---------- */

    function save($form) {
        var id = $form.attr('data-id');
        var payload = {
            caption: $form.find('[name=caption]').val(),
            category: $form.find('[name=category]').val() || null,
            featured: $form.find('[name=featured]').is(':checked'),
            updatedAt: $form.attr('data-updated-at') || null
        };

        // Disable everything while saving (values are already captured above).
        $form.addClass('is-saving')
            .find('textarea, select, input, button').prop('disabled', true);
        setStatus($form, 'Saving…');

        api('PUT', '/api/photos/' + encodeURIComponent(id), payload)
            .done(function (rec) {
                $form.removeClass('is-saving');
                populate($form, rec);
                setLocked($form, true);
                setStatus($form, 'Saved');
                setTimeout(function () { setStatus($form, ''); }, 3000);
                applyFilter();
                refreshOthers();
            })
            .fail(function (xhr) {
                $form.removeClass('is-saving');
                // Re-open the form with the typed values intact.
                $form.find('textarea, select, input, button').prop('disabled', false);
                setLocked($form, false);

                if (xhr.status === 401) {
                    setStatus($form, '');
                    handleUnauthorized();
                } else if (xhr.status === 409 && xhr.responseJSON) {
                    populate($form, xhr.responseJSON);
                    setStatus($form, 'Changed by someone else — reloaded their version', true);
                    applyFilter();
                } else {
                    setStatus($form, 'Save failed. Your changes are still here; try again.', true);
                }
            });
    }

    // Refetch everything and update forms that are not being edited.
    function refreshOthers() {
        api('GET', '/api/photos?fresh=1').done(function (photos) {
            var byId = {};
            $.each(photos, function (_, p) { byId[p.id] = p; });
            $list.find('.photo-form').each(function () {
                var $f = $(this);
                if ($f.hasClass('is-editing') || $f.hasClass('is-saving')) { return; }
                var rec = byId[$f.attr('data-id')];
                if (rec) { populate($f, rec); }
            });
            applyFilter();
        }).fail(function (xhr) {
            if (xhr.status === 401) { handleUnauthorized(); }
        });
    }

    /* ---------- Filter bar ---------- */

    function buildFilterBar() {
        $filterBar.empty();
        var items = [{ key: 'all', label: 'All' }, { key: 'uncategorized', label: 'Uncategorized' }];
        $.each(categories, function (_, c) { items.push({ key: c.slug, label: c.name }); });
        $.each(items, function (_, it) {
            $('<button type="button"></button>')
                .attr('data-filter', it.key)
                .data('label', it.label)
                .appendTo($filterBar);
        });
    }

    $filterBar.on('click', 'button', function () {
        currentFilter = $(this).attr('data-filter');
        applyFilter();
    });

    // Show/hide forms by saved category and refresh the counts on the buttons.
    function applyFilter() {
        var counts = { all: 0, uncategorized: 0 };
        var $forms = $list.find('.photo-form');
        $forms.each(function () {
            var cat = $(this).attr('data-category');
            counts.all++;
            var key = cat || 'uncategorized';
            counts[key] = (counts[key] || 0) + 1;
            var show = currentFilter === 'all' || currentFilter === key;
            $(this).prop('hidden', !show);
        });
        $filterBar.find('button').each(function () {
            var $b = $(this);
            var key = $b.attr('data-filter');
            $b.text($b.data('label') + ' (' + (counts[key] || 0) + ')')
                .toggleClass('is-active', key === currentFilter)
                .attr('aria-pressed', key === currentFilter);
        });
    }

    /* ---------- Init ---------- */

    var storedPin = getPin();
    if (storedPin) {
        tryPin(storedPin, true); // silent; falls back to the modal on 401
    } else {
        showModal('');
    }
});
