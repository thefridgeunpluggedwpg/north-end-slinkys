// Cleared estate lot on the west side of the central street, away from map edges.
export const MANSION_SITE = { x: -29.2, z: -114, ry: Math.PI / 2, width: 52, depth: 43 };
export const SITE_BOUNDS = { x0: -60.2, x1: -4.4, z0: -140, z1: -88 };
export function inMansionSite(x, z, pad = 0) {
 const b = SITE_BOUNDS;
 return x > b.x0-pad && x < b.x1+pad && z > b.z0-pad && z < b.z1+pad;
}
