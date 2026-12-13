// For collectors that do not use scripts/lib/fetcher.mjs: one import line, `import './lib/runlog.mjs';`, and the script
// leaves the same run record when it ends (archive/runs/<script>.json: when, how many requests, how many failed).
// It only counts; every request goes out and comes back exactly as before. Do not import it together with get() from
// fetcher.mjs in one script: that would count each request twice.
import { stats } from './fetcher.mjs';
const real = globalThis.fetch;
globalThis.fetch = function (...a) {
  stats.requests++;
  const p = real.apply(this, a);
  p.then((r) => { if (r && !r.ok && r.status !== 404) stats.failed++; }, () => { stats.failed++; });
  return p;
};
