// Golden-hour prairie sky + direction-matched horizon haze. Self-contained (three only).
// Usage:
//   const sky = createSky({ scene, sunDirection, low });
//   sky.applyFog(scene);            // after all materials exist: fog colour follows the sky horizon by direction
//   sky.update(dt, camera);         // once per frame, before rendering (slow cloud drift, dome follows camera)
import * as THREE from 'three';

// Shared GLSL: horizon colour as a function of view azimuth relative to the sun.
const HORIZON_GLSL = [
'uniform vec3 uSkySunDir;',
'vec3 nedHorizon(vec3 dir, float lift) {',
'  vec2 d = dir.xz; float dl = length(d);',
'  d = dl > 1e-4 ? d / dl : vec2(0.0, 1.0);',
'  vec2 s = normalize(uSkySunDir.xz + vec2(1e-5));',
'  float sunAmt = pow(max(dot(d, s), 0.0), 1.5);',
'  vec3 away = vec3(0.52, 0.56, 0.62);',
'  vec3 side = vec3(0.80, 0.71, 0.62);',
'  vec3 toward = vec3(0.98, 0.77, 0.52);',
'  vec3 c = mix(away, side, smoothstep(-0.6, 0.5, dot(d, s)));',
'  c = mix(c, toward, sunAmt);',
'  c = mix(c, c * vec3(0.88, 0.93, 1.04) + vec3(0.02, 0.04, 0.08), clamp(lift, 0.0, 1.0));',
'  return pow(c, vec3(2.2));',
'}',
].join('\n');

const NOISE_GLSL = [
'float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }',
'float vn(vec2 p){',
'  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);',
'  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);',
'}',
'float fbm(vec2 p, int oct){',
'  float v = 0.0, a = 0.5, n = 0.0;',
'  mat2 r = mat2(0.8, 0.6, -0.6, 0.8);',
'  for (int i = 0; i < 6; i++) { if (i >= oct) break; v += a * vn(p); n += a; p = r * p * 2.07 + vec2(1.7, 9.2); a *= 0.5; }',
'  return v / n;',
'}',
].join('\n');

export function createSky({ scene, sunDirection = new THREE.Vector3(-45, 30, 22), low = false, drift = 1 } = {}) {
  const sunDir = sunDirection.clone().normalize();
  const uniforms = { uSkySunDir: { value: sunDir }, uTime: { value: 0 } };
  const oct = low ? 4 : 5;

  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    uniforms,
    vertexShader: [
      'varying vec3 vDir;',
      'void main() {',
      '  vDir = position;',
      '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
      '  gl_Position = projectionMatrix * mv;',
      '  gl_Position.z = gl_Position.w;',
      '}',
    ].join('\n'),
    fragmentShader: [
      'varying vec3 vDir;',
      'uniform float uTime;',
      HORIZON_GLSL,
      NOISE_GLSL,
      'void main() {',
      '  vec3 dir = normalize(vDir);',
      '  float h = dir.y;',
      '  vec3 sun = normalize(uSkySunDir);',
      '  vec2 sd = normalize(sun.xz + vec2(1e-5));',
      '  vec2 dd = normalize(dir.xz + vec2(1e-5));',
      '  float sunAmt = pow(max(dot(dd, sd), 0.0), 1.5);',
      '  vec3 horizon = nedHorizon(dir, 0.0);',
      '  vec3 lowBand = pow(mix(vec3(0.80, 0.72, 0.66), vec3(0.99, 0.80, 0.58), sunAmt), vec3(2.2));',
      '  vec3 midSky = pow(mix(vec3(0.36, 0.52, 0.76), vec3(0.62, 0.62, 0.70), sunAmt * 0.6), vec3(2.2));',
      '  vec3 zenith = pow(vec3(0.16, 0.33, 0.62), vec3(2.2));',
      '  vec3 col = mix(horizon, lowBand, smoothstep(-0.02, 0.07, h));',
      '  col = mix(col, midSky, smoothstep(0.04, 0.30, h));',
      '  col = mix(col, zenith, smoothstep(0.25, 0.85, h));',
      '  col = mix(horizon, col, smoothstep(-0.08, 0.0, h));',
      '  float sd3 = max(dot(dir, sun), 0.0);',
      '  vec3 glowCol = pow(vec3(1.0, 0.80, 0.55), vec3(2.2));',
      '  col += glowCol * pow(sd3, 6.0) * 0.35;',
      '  col += glowCol * pow(sd3, 48.0) * 0.9;',
      '  col += vec3(1.0, 0.93, 0.80) * pow(sd3, 900.0) * 3.0;',
      '  float hz = max(h, 0.0) + 0.16;',
      '  vec2 p = dir.xz / hz;',
      '  float driftT = uTime * 0.004 * ' + drift.toFixed(2) + ';',
      '  float cloudVis = smoothstep(0.015, 0.16, h);',
      '  vec2 wp = vec2(p.x * 0.35, p.y * 1.3) + vec2(driftT * 0.6, 3.1);',
      '  float w = fbm(wp * 0.9 + fbm(wp * 0.5, 3) * 1.5, ' + Math.max(3, oct - 1) + ');',
      '  float wisp = smoothstep(0.52, 0.74, w) * smoothstep(0.08, 0.35, h);',
      '  vec3 wispCol = mix(pow(vec3(0.86, 0.86, 0.90), vec3(2.2)), pow(vec3(1.0, 0.86, 0.72), vec3(2.2)), sunAmt);',
      '  col = mix(col, wispCol, wisp * 0.38 * cloudVis);',
      '  vec2 cp = p * 0.62 + vec2(driftT, driftT * 0.3);',
      '  float warp = fbm(cp * 0.7 + 11.0, 3);',
      '  float c1 = fbm(cp + warp * 1.2, ' + oct + ');',
      '  float cover = smoothstep(0.50, 0.66, c1);',
      '  vec2 toSun = normalize(sun.xz + vec2(1e-4)) * 0.07;',
      '  float c2 = fbm(cp + warp * 1.2 + toSun, ' + oct + ');',
      '  float slope = clamp((c1 - c2) * 7.0 + 0.5, 0.0, 1.0);',
      '  float thick = smoothstep(0.52, 0.80, c1);',
      '  vec3 litC = mix(pow(vec3(1.0, 0.97, 0.93), vec3(2.2)), pow(vec3(1.0, 0.84, 0.64), vec3(2.2)), sunAmt * 0.8 + 0.2);',
      '  vec3 shadeC = mix(pow(vec3(0.50, 0.53, 0.62), vec3(2.2)), pow(vec3(0.66, 0.52, 0.48), vec3(2.2)), sunAmt);',
      '  vec3 cloudCol = mix(shadeC, litC, slope * (1.0 - thick * 0.45));',
      '  cloudCol = mix(cloudCol, pow(vec3(0.98, 0.70, 0.50), vec3(2.2)), sunAmt * thick * 0.35);',
      '  float edge = cover * (1.0 - smoothstep(0.0, 0.25, abs(c1 - 0.56)));',
      '  cloudCol += litC * edge * 0.25;',
      '  col = mix(col, cloudCol, cover * cloudVis * 0.92);',
      '  float haze = (1.0 - smoothstep(0.0, 0.13, h)) * step(-0.2, h);',
      '  col = mix(col, horizon, haze * 0.55);',
      '  float dth = (h21(gl_FragCoord.xy) - 0.5) / 220.0;',
      '  col += dth;',
      '  gl_FragColor = vec4(col, 1.0);',
      '  #include <tonemapping_fragment>',
      '  #include <colorspace_fragment>',
      '}',
    ].join('\n'),
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, low ? 24 : 40, low ? 14 : 24), mat);
  dome.name = 'sky-dome';
  dome.frustumCulled = false;
  dome.renderOrder = -1000;
  dome.scale.setScalar(50);
  scene.add(dome);
  const oldBackground = scene.background;
  scene.background = null;

  function patchMaterial(m) {
    if (!m || !m.fog || m.userData.skyFog) return;
    m.userData.skyFog = true;
    const prev = m.onBeforeCompile;
    const prevKey = m.customProgramCacheKey;
    m.onBeforeCompile = (shader, renderer) => {
      if (prev) prev.call(m, shader, renderer);
      shader.uniforms.uSkySunDir = uniforms.uSkySunDir;
      if (!shader.vertexShader.includes('vFogWorldXZ')) {
        shader.vertexShader = shader.vertexShader
          .replace('#include <fog_pars_vertex>', '#include <fog_pars_vertex>\nvarying vec2 vFogWorldXZ;')
          .replace('vFogWorldY = fwP.y;', 'vFogWorldY = fwP.y; vFogWorldXZ = fwP.xz;');
        if (!shader.vertexShader.includes('vFogWorldXZ = fwP.xz')) {
          shader.vertexShader = shader.vertexShader.replace('#include <fog_vertex>', [
            '#include <fog_vertex>',
            '#ifdef USE_FOG',
            '{ vec4 fwQ = vec4(transformed, 1.0);',
            '  #ifdef USE_INSTANCING',
            '    fwQ = instanceMatrix * fwQ;',
            '  #endif',
            '  fwQ = modelMatrix * fwQ; vFogWorldXZ = fwQ.xz; }',
            '#endif'].join('\n'));
        }
      }
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <fog_pars_fragment>', '#include <fog_pars_fragment>\nvarying vec2 vFogWorldXZ;\n' + HORIZON_GLSL)
        .replace('mix(gl_FragColor.rgb, fogColor, fogFactor)', 'mix(gl_FragColor.rgb, nedHorizon(vec3(vFogWorldXZ.x - cameraPosition.x, 0.0, vFogWorldXZ.y - cameraPosition.z), 0.0), fogFactor)')
        .replace('mix( gl_FragColor.rgb, fogColor, fogFactor )', 'mix( gl_FragColor.rgb, nedHorizon(vec3(vFogWorldXZ.x - cameraPosition.x, 0.0, vFogWorldXZ.y - cameraPosition.z), 0.0), fogFactor )');
    };
    m.customProgramCacheKey = () => (prevKey ? prevKey.call(m) : '') + '|skyfog';
    m.needsUpdate = true;
  }
  function applyFog(root) {
    root.traverse((o) => {
      const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
      for (const m of mats) patchMaterial(m);
    });
  }
  function update(dt, camera) {
    uniforms.uTime.value += Math.max(0, dt || 0);
    if (camera) dome.position.copy(camera.position);
  }
  return { dome, update, applyFog, uniforms, oldBackground, sunDir };
}
