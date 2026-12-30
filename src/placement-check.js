// Browser-side entry: gathers the live scene and runs the placement checker.
// Usage: open the game with ?check=1, or call window.__placementCheck() from the console / test runner.
import { LAYOUT } from './block.js';
import { buildZones, checkPlacement, propsFromColliders, attachVertical, footprintBounds, RULES } from './placement.js';

const L = LAYOUT;
const VERT_NAMES = { trunk: 'tree', pole: 'pole', bin: 'bin', hydrant: 'hydrant', cartGarbage: 'cart-garbage', cartRecycling: 'cart-recycling', dumpster: 'dumpster', Street_Dumpster: 'dumpster', Street_Trash: 'trash', Street_Bench: 'bench', Street_Hydrant: 'hydrant', lamppost: 'lamppost' };

function nearestStreetSide(c) {
  // returns unit vector from the structure toward the street it faces (approx: nearest street centre line)
  const NS = [-L.sideX, 0, L.sideX], EW = [-L.outerCrossZ, -L.crossZ, L.crossZ, L.outerCrossZ];
  let best = null;
  for (const xc of NS) { const d = Math.abs(c.x - xc) - L.roadHalf; if (!best || d < best.d) best = { d, nx: Math.sign(xc - c.x) || 1, nz: 0 }; }
  for (const zc of EW) { const d = Math.abs(c.z - zc) - L.crossHalf; if (d < best.d) best = { d, nx: 0, nz: Math.sign(zc - c.z) || 1 }; }
  return best;
}

export function deriveAccessZones(structures, mansion = null) {
  const inM = (x, z) => !!mansion && x > mansion.x0 && x < mansion.x1 && z > mansion.z0 && z < mansion.z1;
  const doors = [], garages = [];
  for (const s of structures) {
    if (s.kind === 'house' && inM(s.x, s.z)) { continue; } // estate buildings: only their real steps colliders count
    if (s.kind === 'house') {
      const f = nearestStreetSide(s);
      const b = footprintBounds(s);
      if (f.nx) doors.push({ x0: f.nx > 0 ? b.x1 : b.x0 - RULES.doorClear - 1.2, x1: f.nx > 0 ? b.x1 + RULES.doorClear + 1.2 : b.x0, z0: s.z - 0.9, z1: s.z + 0.9 });
      else doors.push({ z0: f.nz > 0 ? b.z1 : b.z0 - RULES.doorClear - 1.2, z1: f.nz > 0 ? b.z1 + RULES.doorClear + 1.2 : b.z0, x0: s.x - 0.9, x1: s.x + 0.9 });
    } else if (s.kind === 'garage') {
      // garage door faces the nearest back lane
      const LANES = [-L.sideX - L.laneX, -L.laneX, L.laneX, L.sideX + L.laneX];
      let lx = LANES[0]; for (const l of LANES) if (Math.abs(l - s.x) < Math.abs(lx - s.x)) lx = l;
      const dir = Math.sign(lx - s.x) || 1;
      const b = footprintBounds(s);
      garages.push({ x0: dir > 0 ? b.x1 : b.x0 - RULES.garageApron, x1: dir > 0 ? b.x1 + RULES.garageApron : b.x0, z0: s.z - 1.5, z1: s.z + 1.5 });
    } else if (s.kind === 'steps') {
      const b = footprintBounds(s);
      // steps are thin; the clear area is straight out from the step on both long sides, not beside it
      // the collider is long along the stair run, so the clear area is straight out past each end, not beside it
      if (s.hw >= s.hd) doors.push({ x0: b.x0 - RULES.doorClear, x1: b.x1 + RULES.doorClear, z0: b.z0, z1: b.z1 });
      else doors.push({ x0: b.x0, x1: b.x1, z0: b.z0 - RULES.doorClear, z1: b.z1 + RULES.doorClear });
    }
  }
  return { doors, garages };
}

export function runCheck({ scene, colliders, streetProps = [], mansion = null, extraProps = [], ground = null }) {
  const zones = buildZones(L, { mansion });
  const { props, structures } = propsFromColliders(colliders, streetProps);
  props.push(...extraProps);
  attachVertical(scene, props, VERT_NAMES);
  const { doors, garages } = deriveAccessZones(structures, mansion);
  const g = ground || ((x, z) => {
    const zonesHit = zones.rects.filter(r => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1).map(r => r.zone);
    if (zonesHit.includes('road') || zonesHit.includes('lane')) return 0;
    if (zonesHit.includes('sidewalk') || zonesHit.includes('boulevard')) return L.kerbTop;
    return 0;
  });
  const res = checkPlacement({ props, structures, doors, garages, zones, ground: g });
  const counts = {};
  for (const p of props) counts[p.type] = (counts[p.type] || 0) + 1;
  return { ...res, propCounts: counts, structureCount: structures.length, checkedVertical: props.filter(p => p.y0 != null).length };
}

export function formatReport(res) {
  const lines = ['placement check: ' + res.total + ' violation(s); props ' + JSON.stringify(res.propCounts)];
  for (const [k, n] of Object.entries(res.byRule).sort((a, b) => b[1] - a[1])) lines.push('  ' + k + ': ' + n);
  for (const v of res.violations) lines.push('   - ' + v.rule + ' | ' + v.prop + ' @ (' + v.x + ', ' + v.z + ') | ' + v.detail);
  return lines.join('\n');
}
