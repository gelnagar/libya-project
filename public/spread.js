/* Lays markers out so that no two are drawn on top of each other.
   Each item wants to sit on its own point (x, y in screen pixels). They are taken in the order given; an item whose spot is
   already taken moves to the nearest free spot on a grid of `cell` pixels around its point. The result is the offset of each
   item from its true point, so the caller can draw a line back to it. Positions in the data are never changed.
   Used by app.js for the regions outside Tripoli and checked by scripts/test-positions.mjs. */
(function (root) {
  var RING = [];
  (function () { var R = 14, i, j; for (i = -R; i <= R; i++) for (j = -R; j <= R; j++) RING.push([i, j, i * i + j * j, Math.atan2(j, i)]);
    RING.sort(function (a, b) { return a[2] - b[2] || a[3] - b[3]; }); })();
  function spread(items, cell) {
    cell = cell || 26;
    var placed = [], off = {}, buckets = {};
    function key(x, y) { return Math.floor(x / cell) + ',' + Math.floor(y / cell); }
    function free(x, y) {
      var bx = Math.floor(x / cell), by = Math.floor(y / cell), i, j, k, b;
      for (i = -1; i <= 1; i++) for (j = -1; j <= 1; j++) { b = buckets[(bx + i) + ',' + (by + j)]; if (!b) continue;
        for (k = 0; k < b.length; k++) if (Math.abs(b[k].x - x) < cell && Math.abs(b[k].y - y) < cell) return false; }
      return true;
    }
    items.forEach(function (it) {
      var k, x = it.x, y = it.y;
      for (k = 0; k < RING.length; k++) { x = it.x + RING[k][0] * cell; y = it.y + RING[k][1] * cell; if (free(x, y)) break; }
      var p = { x: x, y: y }; placed.push(p); (buckets[key(x, y)] = buckets[key(x, y)] || []).push(p);
      off[it.id] = { dx: Math.round(x - it.x), dy: Math.round(y - it.y) };
    });
    return off;
  }
  root.ATLAS_SPREAD = spread;
  if (typeof module !== 'undefined' && module.exports) module.exports = spread;
})(typeof window !== 'undefined' ? window : globalThis);
