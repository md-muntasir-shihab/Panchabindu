/* Panchabindu hero carousel — auto-rotates on the admin-set interval.
   Pauses on hover/focus and when the tab is hidden; reduced motion turns the
   timer off entirely (arrows and dots still work). */
(function () {
  'use strict';

  var hero = document.querySelector('[data-pb-hero]');
  if (!hero) return;

  var slides = Array.prototype.slice.call(hero.querySelectorAll('[data-pb-hero-slide]'));
  var copies = Array.prototype.slice.call(hero.querySelectorAll('[data-pb-hero-copy]'));
  var dots = Array.prototype.slice.call(hero.querySelectorAll('[data-pb-hero-dot]'));
  var counter = hero.querySelector('[data-pb-hero-counter]');
  var total = slides.length;
  var index = 0;
  var timer = null;

  if (total < 2) return;

  var data = window.pbData || {};
  var interval = Math.min(15000, Math.max(2000, Number(data.rotateMs) || 3000));
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var isEnglish = document.body.classList.contains('pb-lang-en');

  hero.style.setProperty('--pb-rotate', interval + 'ms');

  function localise(value) {
    var text = String(value);
    if (isEnglish) return text;
    var digits = '০১২৩৪৫৬৭৮৯';
    return text.replace(/\d/g, function (digit) {
      return digits.charAt(Number(digit));
    });
  }

  function pad(value) {
    var text = localise(value);
    return text.length > 1 ? text : (isEnglish ? '0' : '০') + text;
  }

  function render(next) {
    index = (next + total) % total;

    slides.forEach(function (slide, position) {
      slide.setAttribute('data-active', position === index ? 'true' : 'false');
      var link = slide.querySelector('a');
      if (link) link.setAttribute('tabindex', position === index ? '0' : '-1');
      var image = slide.querySelector('img');
      if (image) image.alt = position === index ? (image.getAttribute('alt') || '') : '';
    });

    copies.forEach(function (copy, position) {
      copy.setAttribute('data-active', position === index ? 'true' : 'false');
    });

    dots.forEach(function (dot, position) {
      dot.setAttribute('data-active', position === index ? 'true' : 'false');
      dot.setAttribute('aria-selected', position === index ? 'true' : 'false');
    });

    if (counter) counter.textContent = pad(index + 1) + ' / ' + pad(total);
  }

  function stop() {
    if (timer) {
      window.clearTimeout(timer);
      timer = null;
    }
  }

  function schedule() {
    stop();
    if (reduced) return;
    timer = window.setTimeout(function () {
      render(index + 1);
      schedule();
    }, interval);
  }

  function jump(next) {
    render(next);
    schedule();
  }

  hero.addEventListener('mouseenter', stop);
  hero.addEventListener('mouseleave', schedule);
  hero.addEventListener('focusin', stop);
  hero.addEventListener('focusout', function (event) {
    if (!hero.contains(event.relatedTarget)) schedule();
  });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) stop();
    else schedule();
  });

  var prev = hero.querySelector('[data-pb-hero-prev]');
  var next = hero.querySelector('[data-pb-hero-next]');

  if (prev) prev.addEventListener('click', function () { jump(index - 1); });
  if (next) next.addEventListener('click', function () { jump(index + 1); });

  dots.forEach(function (dot) {
    dot.addEventListener('click', function () {
      jump(Number(dot.getAttribute('data-pb-hero-dot')) || 0);
    });
  });

  hero.addEventListener('keydown', function (event) {
    if (event.key === 'ArrowLeft') jump(index - 1);
    if (event.key === 'ArrowRight') jump(index + 1);
  });

  render(0);
  schedule();
})();
