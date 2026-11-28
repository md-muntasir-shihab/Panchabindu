/* Panchabindu theme — header behaviour, gallery and variant choice. */
(function () {
  'use strict';

  var doc = document;

  /* --- Search drawer --------------------------------------------------- */
  var search = doc.getElementById('pb-search');
  var searchToggle = doc.querySelector('[data-pb-search-toggle]');

  if (search && searchToggle) {
    searchToggle.addEventListener('click', function () {
      var open = search.getAttribute('data-open') === 'true';
      search.setAttribute('data-open', open ? 'false' : 'true');
      searchToggle.setAttribute('aria-expanded', String(!open));
      if (!open) {
        var field = search.querySelector('input[type="search"]');
        if (field) field.focus();
      }
    });
  }

  /* --- Mobile drawer --------------------------------------------------- */
  var drawer = doc.getElementById('pb-drawer');
  var drawerOpen = doc.querySelector('[data-pb-menu-open]');
  var drawerClose = doc.querySelectorAll('[data-pb-menu-close]');

  function setDrawer(open) {
    if (!drawer) return;
    drawer.setAttribute('data-open', open ? 'true' : 'false');
    doc.documentElement.style.overflow = open ? 'hidden' : '';
    if (drawerOpen) drawerOpen.setAttribute('aria-expanded', String(open));
    if (open) {
      var first = drawer.querySelector('a, button');
      if (first) first.focus();
    } else if (drawerOpen) {
      drawerOpen.focus();
    }
  }

  if (drawer) {
    if (drawerOpen) {
      drawerOpen.addEventListener('click', function () {
        setDrawer(true);
      });
    }
    drawerClose.forEach(function (button) {
      button.addEventListener('click', function () {
        setDrawer(false);
      });
    });
    doc.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && drawer.getAttribute('data-open') === 'true') setDrawer(false);
    });
  }

  /* --- Product gallery ------------------------------------------------- */
  var gallery = doc.querySelector('[data-pb-gallery]');

  if (gallery) {
    var main = gallery.querySelector('[data-pb-gallery-main]');
    var thumbs = gallery.querySelectorAll('[data-pb-gallery-thumb]');

    thumbs.forEach(function (thumb) {
      thumb.addEventListener('click', function () {
        if (!main) return;
        main.src = thumb.getAttribute('data-pb-gallery-thumb');
        thumbs.forEach(function (other) {
          other.setAttribute('aria-current', other === thumb ? 'true' : 'false');
        });
      });
    });
  }

  /* --- Variant picker -------------------------------------------------- */
  var variants = doc.querySelectorAll('[data-pb-variant]');

  variants.forEach(function (variant) {
    variant.addEventListener('click', function () {
      variants.forEach(function (other) {
        other.setAttribute('data-selected', other === variant ? 'true' : 'false');
      });
    });
  });

})();
