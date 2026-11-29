/* Footer copyright range: shows "2025–<current year>".
   Markup: <span class="copyright-years" data-start="2025">2025</span>
   Without JavaScript the static start year (2025) is shown. */
(function () {
  var year = new Date().getFullYear();
  var nodes = document.querySelectorAll('.copyright-years');
  for (var i = 0; i < nodes.length; i++) {
    var start = parseInt(nodes[i].getAttribute('data-start'), 10) || 2025;
    nodes[i].textContent = year > start ? start + '–' + year : String(start);
  }
})();
