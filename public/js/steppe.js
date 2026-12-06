/*
 * Жарық тақырыптағы «Дала»: экранның төменгі жағындағы тірі көрініс.
 * Таулар, төбелер, Отырар қамалы, киіз үйлер, балбал, сексеуіл —
 * және қозғалатындар: салт аттылар, түйе керуені, қой отары, қыран, бұлттар.
 * Тек безендіру: экран оқу құралдарынан жасырын, тінтуірді ұстамайды.
 */
(function () {
  "use strict";

  const horse = (cls) => `
    <svg class="mover-svg ${cls || ""}" viewBox="0 0 60 44" aria-hidden="true">
      <path class="tail" d="M13 19C8 19 5 24 4 30" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
      <g class="legs legs-a"><rect x="16" y="24" width="2.6" height="15" rx="1.2"/><rect x="41" y="24" width="2.6" height="15" rx="1.2"/></g>
      <g class="legs legs-b"><rect x="19.5" y="24" width="2.6" height="15" rx="1.2"/><rect x="37.5" y="24" width="2.6" height="15" rx="1.2"/></g>
      <path d="M12 21C12 16 17 15 24 15H37L45 8C47 6 51 6 53 8L57 13L55 15.5L51 13.5L47 20C45 25 41 27 36 27H19C15 27 12 25 12 21Z"/>
      <path d="M48 7L50 3L51.5 7Z"/>
      <path class="rider" d="M27 16L28.5 7.5C29 6 33 6 33.5 7.5L33 16Z"/>
      <path d="M29 16L28 23" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
      <path d="M32 10L39 12.5L46 10" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
      <circle cx="31" cy="4.2" r="2.6"/>
      <path d="M28 3.6C29 0 33 0 34 3.6Z"/>
    </svg>`;

  const camel = (load) => `
    <svg class="mover-svg" viewBox="0 0 66 52" aria-hidden="true">
      <g class="legs legs-a"><rect x="15" y="29" width="2.6" height="20" rx="1.2"/><rect x="41" y="29" width="2.6" height="20" rx="1.2"/></g>
      <g class="legs legs-b"><rect x="19" y="29" width="2.6" height="20" rx="1.2"/><rect x="37" y="29" width="2.6" height="20" rx="1.2"/></g>
      <path d="M10 27C10 20 15 16 21 17C23 10 29 9 32 15C35 11 40 13 41 19L48 16C50 10 52 6 56 6L61 8L59 11.5H55.5C54 17 51 23 47 27C43 31 37 32 31 32H18C13 32 10 30 10 27Z"/>
      <path class="tail" d="M10.5 25C8 26 7 29 7.5 32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
      ${load ? '<path d="M19 15H35V10C35 8 33 7 31 7H23C21 7 19 8 19 10Z" class="load"/><path d="M19 11H35" stroke="#efe3cb" stroke-width="1"/>' : ""}
    </svg>`;

  const sheep = () => `
    <svg class="mover-svg" viewBox="0 0 22 14" aria-hidden="true">
      <rect x="5" y="9" width="1.6" height="5" rx=".8"/><rect x="14" y="9" width="1.6" height="5" rx=".8"/>
      <ellipse cx="10" cy="7" rx="8" ry="5" class="wool"/>
      <ellipse cx="18.5" cy="6" rx="3" ry="2.3"/>
    </svg>`;

  // Құс: дене + екі қанат (иықтан қағады)
  const bird = (x, y, size, delay) => `
    <svg class="bird" data-pos="${x},${y},${size},${delay}" viewBox="0 0 40 20" aria-hidden="true">
      <path class="w-l" d="M20 10.5C15.5 5 9 4 1.5 7.5C8.5 7.5 14 9.5 19 13Z"/>
      <path class="w-r" d="M20 10.5C24.5 5 31 4 38.5 7.5C31.5 7.5 26 9.5 21 13Z"/>
      <path d="M17.8 11C18.2 8.6 21.8 8.6 22.2 11L21.4 14.5L20 17L18.6 14.5Z"/>
    </svg>`;
  // Тізбек (V-пішін) және шашыраңқы топ
  const flockV = [[0, 0, 26, 0], [-22, -9, 22, -.18], [-22, 9, 22, -.31], [-42, -17, 19, -.45], [-42, 17, 19, -.12], [-60, -24, 16, -.27]]
    .map(([x, y, s, d]) => bird(70 + x, 30 + y, s, d)).join("");
  const flockLoose = [[0, 10, 16, 0], [20, 0, 14, -.22], [34, 14, 13, -.4], [52, 4, 12, -.13]]
    .map(([x, y, s, d]) => bird(x, y, s, d)).join("");

  // Тұрақты көрініс: таулар, төбелер, Отырар, киіз үйлер, балбал, сексеуіл
  const scene = `
    <svg class="steppe-scene" viewBox="0 0 1440 240" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <circle class="sun" cx="1180" cy="92" r="46"/>
      <path class="far" d="M0 170L80 132L150 150L240 104L330 140L420 118L520 150L600 112L690 138L780 96L880 136L960 120L1060 150L1150 108L1250 142L1340 120L1440 146V240H0Z"/>
      <path class="snow" d="M240 104L222 113L234 112L246 118L252 110ZM780 96L762 106L776 104L788 111L794 103ZM1150 108L1134 117L1147 115L1158 121L1163 114Z"/>
      <path class="mid" d="M0 192C120 168 230 176 340 186C460 196 560 170 700 176C840 182 900 160 1000 158C1120 156 1220 178 1320 176C1380 175 1420 180 1440 182V240H0Z"/>

      <!-- Отырар: төбедегі қамал -->
      <g class="otrar">
        <path d="M900 178C930 160 1080 158 1110 176Z" class="mound"/>
        <path d="M930 166V138H936V133H942V138H950V133H956V138H964V133H970V138H978V133H984V138H992V133H998V138H1006V133H1012V138H1020V133H1026V138H1034V133H1040V138H1048V133H1054V138H1062V133H1068V138H1076V166Z"/>
        <path d="M918 168L921 124C921 119 935 119 935 124L938 168Z"/>
        <path d="M917 124H939L936 118H920Z"/>
        <path d="M1071 168L1074 120C1074 115 1088 115 1088 120L1091 168Z"/>
        <path d="M1070 120H1092L1089 114H1073Z"/>
        <path d="M990 166V112C990 104 1012 104 1012 112V166Z"/>
        <path d="M987 112H1015L1009 102H993Z"/>
        <path class="gate" d="M994 166V152C994 146 1008 146 1008 152V166Z"/>
        <path class="gate" d="M955 150h6v8h-6zM1040 150h6v8h-6z"/>
      </g>

      <path class="near" d="M0 208C160 196 300 204 460 206C620 208 740 196 900 198C1060 200 1220 210 1440 202V240H0Z"/>

      <!-- Киіз үйлер -->
      <g class="yurt" transform="translate(200 164)">
        <path d="M0 40V24C0 12 14 6 30 6C46 6 60 12 60 24V40Z"/>
        <path class="yurt-band" d="M0 25C10 22 50 22 60 25" fill="none" stroke-width="2"/>
        <path class="gate" d="M24 40V28H36V40Z"/>
        <path d="M28 6L30 0L32 6Z"/>
        <g class="smoke"><circle cx="30" cy="-4" r="3"/><circle cx="30" cy="-4" r="3"/><circle cx="30" cy="-4" r="3"/></g>
      </g>
      <g class="yurt" transform="translate(276 176) scale(.72)">
        <path d="M0 40V24C0 12 14 6 30 6C46 6 60 12 60 24V40Z"/>
        <path class="yurt-band" d="M0 25C10 22 50 22 60 25" fill="none" stroke-width="2"/>
        <path class="gate" d="M24 40V28H36V40Z"/>
      </g>

      <!-- Балбал тас -->
      <g class="balbal" transform="translate(640 176)">
        <path d="M2 30V10C2 3 6 0 10 0C14 0 18 3 18 10V30Z"/>
        <path class="gate" d="M6 9h3v1.5H6zM11 9h3v1.5h-3zM7 15C9 16.5 11 16.5 13 15" fill="none" stroke-width="1.2"/>
      </g>

      <!-- Сексеуіл -->
      <g class="saxaul" fill="none" stroke-linecap="round">
        <path d="M560 210V190M560 196L548 184M560 192L571 181M553 188L547 178M566 185L574 176" stroke-width="2.6"/>
        <path d="M1300 214V196M1300 201L1290 190M1300 198L1310 188" stroke-width="2.4"/>
      </g>
      <g class="grass" fill="none" stroke-linecap="round" stroke-width="1.4">
        <path d="M60 230l-3-10M64 230l1-12M68 230l4-9M420 232l-3-9M424 232l1-11M428 232l4-8M760 228l-3-10M764 228l1-12M1180 232l-3-9M1184 232l1-11M1188 232l4-8"/>
      </g>
    </svg>`;

  const html = `
    ${scene}
    <span class="cloud c1"></span><span class="cloud c2"></span>
    <div class="mover birds b1">${flockV}</div>
    <div class="mover birds b2">${flockLoose}</div>
    <div class="mover caravan">
      <div class="flip">
        <span class="c-lead">${horse("small")}</span>
        <span>${camel(true)}</span><span>${camel(false)}</span><span>${camel(true)}</span>
      </div>
    </div>
    <div class="mover flock">
      <span>${sheep()}</span><span>${sheep()}</span><span>${sheep()}</span><span>${sheep()}</span><span>${sheep()}</span>
    </div>
    <div class="mover rider r1">${horse()}</div>
    <div class="mover rider r2">${horse()}</div>
  `;

  const el = document.createElement("div");
  el.className = "steppe";
  el.setAttribute("aria-hidden", "true");
  el.innerHTML = html;
  // CSP style="" атрибутын бұғаттайды — орнын CSSOM арқылы қоямыз
  el.querySelectorAll(".bird").forEach((b) => {
    const [x, y, size, d] = b.dataset.pos.split(",");
    b.style.left = x + "px";
    b.style.top = y + "px";
    b.style.width = size + "px";
    b.style.setProperty("--d", d + "s");
  });
  const mount = () => document.body.prepend(el);
  if (document.body) mount();
  else document.addEventListener("DOMContentLoaded", mount);
})();
