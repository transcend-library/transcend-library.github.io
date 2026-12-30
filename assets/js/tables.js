// Tables always fit the width of the text column (styles in _sass/_notion.scss).
//
// 1. Short cells ("3–6 months", "Permanent", "Completion") stay on one line, so the
//    browser gives the space to columns with longer text instead of wrapping them.
// 2. If that makes a table wider than the text (mostly on phones), it is tightened one
//    step at a time until it fits:
//      fit-wrap    short cells may wrap between words
//      fit-compact smaller text and padding, long words may hyphenate
//      fit-break   words may break anywhere (last resort)
// Without JS, cells still only wrap between words and wide tables scroll.
(function () {
  var MAX_CHARS = 22;
  var STEPS = ["fit-wrap", "fit-compact", "fit-break"];

  function fit(table) {
    var box = table.parentElement;
    if (!box.clientWidth) return; // inside a closed toggle: runs again when it opens
    var style = getComputedStyle(box);
    var room = box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    table.classList.remove.apply(table.classList, STEPS);
    for (var i = 0; i < STEPS.length && table.getBoundingClientRect().width > room + 1; i++) {
      table.classList.add(STEPS[i]);
    }
  }

  var tables = Array.from(document.querySelectorAll("main table, article table"));
  tables.forEach(function (table) {
    table.querySelectorAll("th, td").forEach(function (cell) {
      var text = cell.textContent.replace(/\s+/g, " ").trim();
      if (text.length && text.length <= MAX_CHARS && !cell.querySelector("br, ul, ol, p + p")) {
        cell.classList.add("cell-nowrap");
      }
    });
    fit(table);
  });

  // Web fonts load after the first fit and have different letter widths.
  if (tables.length && document.fonts) {
    document.fonts.addEventListener("loadingdone", function () { tables.forEach(fit); });
  }

  // Re-fit when the page is resized, a toggle opens, or the text size or font changes.
  if (tables.length && "ResizeObserver" in window) {
    var observer = new ResizeObserver(function () { tables.forEach(fit); });
    new Set(tables.map(function (table) { return table.parentElement; }))
      .forEach(function (box) { observer.observe(box); });
  }
})();
