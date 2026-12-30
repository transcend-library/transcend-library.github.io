// Table layout (styles in _sass/_notion.scss).
//
// - Every table sits in a .table-wrap box, so a wide one scrolls sideways by itself
//   and never moves the page.
// - Short cells ("3–6 months", "Permanent", "Completion") stay on one line, so the
//   browser gives the space to columns with longer text instead of wrapping them.
// - On wider screens, a table that doesn't fit the text column lets those short cells
//   wrap (.fit-wrap). On phones it keeps its shape and scrolls instead.
(function () {
  var MAX_CHARS = 22;
  var phone = window.matchMedia("(max-width: 600px)"); // same width as in _notion.scss

  function fit(table) {
    var box = table.closest(".table-wrap, .table-container");
    if (!box.clientWidth) return; // inside a closed toggle: runs again when it opens
    table.classList.remove("fit-wrap");
    if (!phone.matches && box.scrollWidth > box.clientWidth + 1) table.classList.add("fit-wrap");
    // Let keyboard users scroll it too.
    if (box.scrollWidth > box.clientWidth + 1) box.setAttribute("tabindex", "0");
    else box.removeAttribute("tabindex");
  }

  var tables = Array.from(document.querySelectorAll("main table, article table"));
  tables.forEach(function (table) {
    // Markdown tables have no box of their own (.table-container is the one in /notes/).
    if (!table.closest(".table-wrap, .table-container")) {
      var wrap = document.createElement("div");
      wrap.className = "table-wrap";
      table.before(wrap);
      wrap.append(table);
    }
    table.querySelectorAll("th, td").forEach(function (cell) {
      var text = cell.textContent.replace(/\s+/g, " ").trim();
      if (text.length && text.length <= MAX_CHARS && !cell.querySelector("br, ul, ol, p + p")) {
        cell.classList.add("cell-nowrap");
      }
    });
    fit(table);
  });
  if (!tables.length) return;

  // Web fonts load after the first fit and have different letter widths.
  if (document.fonts) {
    document.fonts.addEventListener("loadingdone", function () { tables.forEach(fit); });
  }

  // Re-fit when the page is resized, a toggle opens, or the text size changes.
  if ("ResizeObserver" in window) {
    var observer = new ResizeObserver(function () { tables.forEach(fit); });
    tables.forEach(function (table) { observer.observe(table.closest(".table-wrap, .table-container")); });
  }
})();
