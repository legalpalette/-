/* ガントチャートの「横にスクロールできます」案内：実際に横幅が溢れているときだけ表示する */
(function () {
  'use strict';
  var charts = Array.prototype.slice.call(document.querySelectorAll('.gantt'));
  if (!charts.length) return;

  function check(chart) {
    var sc = chart.querySelector('.g-scroll');
    if (!sc) return;
    chart.classList.toggle('is-scrollable', sc.scrollWidth > sc.clientWidth + 2);
  }
  function checkAll() { charts.forEach(check); }

  checkAll();
  window.addEventListener('resize', checkAll, { passive: true });
  window.addEventListener('load', checkAll);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(checkAll);
})();
