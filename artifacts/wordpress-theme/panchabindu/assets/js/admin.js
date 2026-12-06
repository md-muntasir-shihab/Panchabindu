/* Panchabindu settings screen — repeatable rows and the media picker. */
(function () {
  'use strict';

  var doc = document;

  function templateFor(kind) {
    return doc.getElementById('pb-' + kind + '-template');
  }

  doc.addEventListener('click', function (event) {
    if (!(event.target instanceof Element)) return;

    var add = event.target.closest('[data-pb-add]');
    if (add) {
      event.preventDefault();
      var kind = add.getAttribute('data-pb-add');
      var template = templateFor(kind);
      var box = doc.querySelector('[data-pb-repeat="' + kind + '"]');
      if (!template || !box) return;
      var key = 'n' + Date.now().toString(36) + box.children.length;
      var html = template.innerHTML.replace(/__i__/g, key);
      var holder = doc.createElement('div');
      holder.innerHTML = html;
      if (holder.firstElementChild) box.appendChild(holder.firstElementChild);
      return;
    }

    var remove = event.target.closest('[data-pb-remove]');
    if (remove) {
      event.preventDefault();
      var row = remove.closest('[data-pb-row]');
      if (row) row.remove();
      return;
    }

    var media = event.target.closest('[data-pb-media]');
    if (media) {
      event.preventDefault();
      var targetId = media.getAttribute('data-pb-media');
      var input = doc.getElementById(targetId);
      if (!input || !window.wp || !wp.media) return;

      var frame = wp.media({
        title: 'ব্যানারের ছবি বাছুন',
        button: { text: 'এই ছবি ব্যবহার করুন' },
        multiple: false,
        library: { type: 'image' }
      });

      frame.on('select', function () {
        var attachment = frame.state().get('selection').first().toJSON();
        input.value = attachment.url;
      });

      frame.open();
    }
  });
})();
