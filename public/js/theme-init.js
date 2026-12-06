/* Тақырыпты бет салынбай тұрып қояды — жарық тақырып таңдалса, қараңғы бет жыпылықтамайды.
 * <head>-те, CSS-тен бұрын жүктеледі. Қалғанын app.js басқарады. */
(function () {
  try {
    var s = JSON.parse(localStorage.getItem("tulga.v1") || "{}");
    if (s.theme === "light") document.documentElement.setAttribute("data-theme", "light");
  } catch (e) {
    /* жад жоқ — әдепкі қараңғы тақырып */
  }
})();
