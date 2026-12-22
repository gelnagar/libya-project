/* Layer icons. One 24-unit drawing per layer of the map, drawn from what each thing is on the ground, in the position the
   viewer is in: footprints for sites seen from above on the declassified film, a silhouette for what is known by its height.
   Rules (archive/design/not-claude-style.md): flat; one 2-unit stroke with square caps and mitred joins; solid fill only
   where the real object is massive; one colour (currentColor); no container, no letters, nothing that depends on colour.
   Markers on the map stay the validated shapes in app.js; these icons are for the places that have room for a drawing:
   hover cards, the place panel, lists.
   Each entry is [outline markup, solid path]. ATLAS_ICON_SVG(key) returns the whole <svg>; the fill and stroke sit on
   inner groups so a page rule such as ".ic svg { fill: #fff }" cannot fill the outlines. */
(function () {
  var ICONS = {
    // Prison compound from above: perimeter wall, a tower at each corner, one cell block inside.
    detention: ['<rect x="4" y="6" width="16" height="12"/>', 'M1 3h6v6H1zM17 3h6v6h-6zM1 15h6v6H1zM17 15h6v6h-6zM8 10.5h8v3H8z'],
    // Police or security station from above: the building, and the boom barrier of its gate with the post that holds it.
    security: ['<rect x="5" y="3" width="14" height="10"/><path d="M3 19H14"/>', 'M14 16h6v6h-6z'],
    // Garrison: a long barracks block, a flagpole rising from it and the flag. Seen from the side because a flag has no footprint.
    military: ['<path d="M7 3V15"/>', 'M8 3h10v6H8zM2 15h20v5H2z'],
    // Bomb crater from above, as it shows on reconnaissance film: the ring of the crater and uneven throw-out rays.
    airstrike: ['<circle cx="12" cy="12" r="4"/><path d="M18.5 9.5L22.5 8M14 5L14.5 2M6.5 7.5L3 4.5M5 14L2.5 14.5M9.5 18.5L8 22.5M17.5 16.5L19.5 18"/>', ''],
    // The map idiom for an attack: two axes of advance ending short of the line they attack.
    battle: ['<path d="M2 8H14M11 4.5L15 8L11 11.5M2 16H14M11 12.5L15 16L11 19.5"/>', 'M19 3h3v18h-3z'],
    // A long strip of ground with drafting hatch across it: ground where people were killed. No figure, no weapon, no mark of the act.
    massacre: ['<rect x="3" y="8" width="18" height="8"/><path d="M4 15L10 9M9 15L15 9M14 15L20 9"/>', ''],
    // Walled residence or seat of power from above: the wall with the gate left open at the front, a solid inner building.
    power: ['<path d="M10 21H3V3H21V21H14"/>', 'M8 8h8v8H8z'],
    // A monument seen from the side: shaft, point and base.
    landmark: ['', 'M8 20L9 8L12 3L15 8L16 20zM5 20h14v3H5z'],

    /* Classes of regional entry (scripts/apply-icons.mjs), same rules. Each is the drawing inside a marker of its layer's shape
       and colour, so every class reads apart from the others at 12 px: one mass, one idea. */
    // A lectern from the front: the slanted desk, its column and foot, and the microphone above it.
    speech: ['<path d="M12 8V3h4"/>', 'M4 8h16l-3 5H7zM10.5 13h3v6h-3zM6 19h12v3H6z'],
    // A placard on its pole.
    protest: ['', 'M3 2h18v10H3zM10.5 12h3v10h-3z'],
    // Two parties across one table, from the side.
    diplomacy: ['', 'M2 12h20v3H2zM4 4h5v5H4zM15 4h5v5h-5zM4 15h3v7H4zM17 15h3v7h-3z'],
    // A chamber from above: two rows of benches curved round the rostrum.
    assembly: ['<path d="M3 16A9 9 0 0 1 21 16M7.5 16a4.5 4.5 0 0 1 9 0"/>', 'M10 18h4v4h-4z'],
    // A sheet of paper with its lines and the seal at the foot.
    decree: ['<path d="M5 2h14v20H5zM9 7h6M9 11h6"/>', 'M13 15h3.5v3.5H13z'],
    // A runway from above, with its centre-line marks.
    airfield: ['', 'M8 1h8v22H8zM11 3v3h2V3zM11 10.5v3h2v-3zM11 18v3h2v-3z'],
    // An aircraft in plan.
    aircraft: ['', 'M10.5 1h3l1 8 8.5 5v2.5L14.5 14l-.7 5 2.7 2v1.5L12 21.5l-4.5 1V21l2.7-2-.7-5L1 16.5V14l8.5-5z'],
    // A quay with a ship alongside, from above.
    port: ['', 'M1 2h6v20H1zM10 6h8l4 6-4 6h-8z'],
    // A radar dish on its mount, from the side.
    radar: ['<path d="M5 3C5 12 11 17 20 17Z"/><path d="M12 10l5-5"/>', 'M16 2h4v4h-4zM9 17h4v3H9zM5 20h12v3H5z'],
    // A works: saw-tooth roof and one stack.
    industry: ['', 'M1 22V11l6 4v-4l6 4V3h5v19z'],
    // A school front: the pediment and three bays.
    education: ['', 'M1 9l11-7 11 7v3H1zm3 5h4v6H4zm6 0h4v6h-4zm6 0h4v6h-4zM1 21h22v2H1z'],
    // A street from above: both kerbs and the centre line.
    street: ['<path d="M6 1V23M18 1V23"/>', 'M11 2h2v5h-2zM11 9.5h2v5h-2zM11 17h2v5h-2z'],
    // A settlement from above: a few blocks of different size.
    locality: ['', 'M2 2h9v7H2zM14 4h8v5h-8zM2 12h6v10H2zM11 12h11v4H11zM11 19h5v3h-5zM19 19h3v3h-3z'],
    // The H of the road sign for a hospital.
    hospital: ['', 'M4 3h4.5v6.5h7V3H20v18h-4.5v-7h-7v7H4z'],
    // A two-handled jar from the side, the thing in the glass case.
    museum: ['<path d="M9 5H4v7M15 5h5v7"/>', 'M8 2h8v3h-1.5v3c3 1.2 4.5 3.5 4.5 6 0 3-2 5-4 6v2H9v-2c-2-1-4-3-4-6 0-2.5 1.5-4.8 4.5-6V5H8z']
  };
  window.ATLAS_ICONS = ICONS;
  window.ATLAS_ICON_SVG = function (key, cls) {
    var i = ICONS[key]; if (!i) return '';
    return '<svg class="' + (cls || 'lic') + '" viewBox="0 0 24 24" aria-hidden="true">' +
      (i[0] ? '<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter">' + i[0] + '</g>' : '') +
      (i[1] ? '<path fill="currentColor" fill-rule="evenodd" stroke="none" d="' + i[1] + '"/>' : '') + '</svg>';
  };
})();
