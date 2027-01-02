// NextGine web renderer (WebGL2). A port of the PC game's glscene.py + nextgine/post.py:
// the game decides WHAT is on screen (a sprite list); this draws it on the GPU into an HDR picture, adds three-level bloom,
// the filmic colour grade, vignette, grain, warp/aberration/danger effects, and scales sharply to any screen up to 4K.
//
// Sprite list format (what the Rust game hands over each frame), 12 floats per sprite, already sorted far to near:
//   [sheet, frame, cx, cy, w, h, angleDeg, kind, alpha, addR, addG, addB]
//   kind: 0 = normal (alpha blend), 1 = additive glow, 2 = shadow (black, alpha)
// Logical picture is 1280x720, y down, like the PC game.

export let LW = 1280;
export const LH = 720;
export const setLogicalWidth = (w) => { LW = w; };
export const NORMAL = 0, ADD = 1, SHADOW = 2;
const STRIDE = 19;                                   // floats per instance: cs(4) rs(4: cos,sin,layer,useA) uv(4) mul(4) add(3)

const VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 corner;
layout(location=1) in vec4 i_cs; layout(location=2) in vec4 i_ra; layout(location=3) in vec4 i_uv;
layout(location=4) in vec4 i_mul; layout(location=5) in vec3 i_add;
uniform vec2 screen;
out vec3 uvl; out vec4 mul; out vec3 add; out float useA;
void main() {
  vec2 l = (corner - 0.5) * i_cs.zw;
  vec2 p = i_cs.xy + vec2(l.x * i_ra.x + l.y * i_ra.y, -l.x * i_ra.y + l.y * i_ra.x);
  gl_Position = vec4(p.x / screen.x * 2.0 - 1.0, p.y / screen.y * 2.0 - 1.0, 0.0, 1.0);
  uvl = vec3(mix(i_uv.xy, i_uv.zw, corner), i_ra.z); mul = i_mul; add = i_add; useA = i_ra.w;
}`;
const FS = `#version 300 es
precision highp float; precision highp sampler2DArray;
uniform sampler2DArray tex;
in vec3 uvl; in vec4 mul; in vec3 add; in float useA; out vec4 o;
void main() {
  vec4 t = texture(tex, uvl);
  if (useA > 2.5) {                                   // tinted plasma bolt: white-hot core, colour in the halo (same maths as engine3d._bolt_for)
    float lum = max(t.r, max(t.g, t.b)); float core = clamp((lum - 0.6) / 0.4, 0.0, 1.0);
    o = vec4(clamp(lum * mul.rgb * 1.25 + core * (1.0 - mul.rgb) * 0.9, 0.0, 1.0) * mul.a, 1.0);
  } else if (useA > 1.5) {                            // round glow of any colour: colour * falloff + white core (same as sprites.make_glow)
    o = vec4(clamp(mul.rgb * t.r * 1.2 + vec3(t.g), 0.0, 1.0) * mul.a, 1.0);
  } else {
    o = vec4(t.rgb * mul.rgb + add, mix(1.0, t.a * mul.a, useA));
  }
}`;
const QVS = `#version 300 es
precision highp float;
layout(location=0) in vec2 inPos; out vec2 uv;
void main() { uv = inPos * 0.5 + 0.5; gl_Position = vec4(inPos, 0.0, 1.0); }`;
const HEAD = `#version 300 es
precision highp float;
`;
const BRIGHT = HEAD + `uniform sampler2D tex; uniform float flip; in vec2 uv; out vec4 o;
void main() {
  vec3 c = texture(tex, vec2(uv.x, mix(uv.y, 1.0 - uv.y, flip))).rgb;
  float l = max(c.r, max(c.g, c.b));
  float k = smoothstep(0.42, 0.9, l);
  o = vec4(min(c, vec3(3.0)) * k, 1.0);
}`;
const BLUR = HEAD + `uniform sampler2D tex; uniform vec2 dir; in vec2 uv; out vec4 o;
void main() {
  vec3 c = texture(tex, uv).rgb * 0.2270270270;
  c += (texture(tex, uv + dir * 1.3846153846).rgb + texture(tex, uv - dir * 1.3846153846).rgb) * 0.3162162162;
  c += (texture(tex, uv + dir * 3.2307692308).rgb + texture(tex, uv - dir * 3.2307692308).rgb) * 0.0702702703;
  o = vec4(c, 1.0);
}`;
const FINAL = HEAD + `uniform sampler2D scene; uniform sampler2D glowA; uniform sampler2D glowB; uniform sampler2D glowC;
uniform float bloom; uniform float vig; uniform float bright; uniform vec2 texel;
uniform mat3 cmat; uniform float contrast;
uniform float aber; uniform float warp; uniform float danger; uniform float clock;
in vec2 uv; out vec4 o;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 st = vec2(uv.x, 1.0 - uv.y);
  vec3 c = texture(scene, st).rgb;
  vec3 n = texture(scene, st + vec2(texel.x, 0.0)).rgb + texture(scene, st - vec2(texel.x, 0.0)).rgb
         + texture(scene, st + vec2(0.0, texel.y)).rgb + texture(scene, st - vec2(0.0, texel.y)).rgb;
  c = clamp(c + (c - n * 0.25) * 0.45, 0.0, 1.5);
  vec2 rad = st - 0.5;
  float rd = dot(rad, rad);
  if (warp > 0.0005) {
    vec3 acc = c;
    for (int i = 1; i <= 5; i++) acc += texture(scene, st - rad * warp * rd * 4.0 * float(i) / 5.0).rgb;
    c = acc / 6.0;
  }
  if (aber > 0.0004) {
    vec2 off = rad * aber * (0.35 + rd * 3.0);
    c.r = texture(scene, st + off).r;
    c.b = texture(scene, st - off).b;
  }
  c += (texture(glowA, uv).rgb * 0.50 + texture(glowB, uv).rgb * 0.62 + texture(glowC, uv).rgb * 0.70) * bloom;
  for (int i = 1; i <= 3; i++) {
    float dx = 0.035 * float(i);
    c += (texture(glowB, uv + vec2(dx, 0.0)).rgb + texture(glowB, uv - vec2(dx, 0.0)).rgb) * vec3(0.30, 0.55, 1.0) * 0.07 * bloom / float(i);
  }
  float d = length((uv - 0.5) * vec2(1.0, 0.85));
  c *= 1.0 - vig * smoothstep(0.35, 0.95, d);
  if (danger > 0.01) c += vec3(0.55, 0.02, 0.03) * danger * smoothstep(0.25, 0.85, d) * (0.55 + 0.45 * sin(clock * 7.0));
  float m = max(c.r, max(c.g, c.b));
  if (m > 0.72) { float s = 0.72 + 0.28 * (1.0 - exp(-(m - 0.72) / 0.28)); c *= s / m; }
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(l), c, 1.16);
  c += vec3(-0.010, 0.006, 0.018) * (1.0 - smoothstep(0.0, 0.45, l)) + vec3(0.016, 0.008, -0.010) * smoothstep(0.55, 1.0, l);   // cool shadows, warm highlights
  c = c * c * (3.0 - 2.0 * clamp(c, 0.0, 1.0)) * 0.30 + c * 0.70;
  vec3 x = c * 0.9;
  vec3 aces = clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
  c = mix(c, aces * 1.05, 0.32);
  float gr = hash(gl_FragCoord.xy + fract(clock) * 91.7) - 0.5;
  c += gr * (0.5 / 255.0 + 0.004 * (1.0 - clamp(l * 1.5, 0.0, 1.0)));
  c += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  c = clamp(cmat * c, 0.0, 1.5);
  c = (c - 0.5) * contrast + 0.5;
  o = vec4(clamp(c * bright, 0.0, 1.0), 1.0);
}`;
const OVER = HEAD + `uniform sampler2D tex; uniform float alpha; in vec2 uv; out vec4 o;
void main() { vec4 c = texture(tex, uv); o = vec4(c.rgb, c.a * alpha); }`;


// ---------------------------------------------------------------- real 3D models (hulls, bosses, rocks, crystals)
const MVS = `#version 300 es
precision highp float;
layout(location=0) in vec3 inP; layout(location=1) in vec3 inN; layout(location=2) in float inM;
uniform vec3 uPos; uniform mat3 uRot; uniform float uScale;
uniform vec3 uCam; uniform float uRoll, uF, uLW, uLH, uCX, uCY;
out vec3 vP; out vec3 vN; out vec3 vV; flat out int vM;
void main() {
  vec3 w = uPos + uScale * (uRot * inP);
  vec3 d = w - uCam; float c = cos(uRoll), s = sin(uRoll);
  vec3 v = vec3(d.x * c - d.y * s, d.x * s + d.y * c, d.z);
  float z = max(v.z, 0.3);
  float px = uCX + uF * v.x / z, py = uCY - uF * v.y / z;
  float n = 0.5, f = 600.0;
  float cz = (f + n) / (f - n) * z - 2.0 * f * n / (f - n);
  gl_Position = vec4((px / uLW * 2.0 - 1.0) * z, (py / uLH * 2.0 - 1.0) * z, cz, z);
  vP = inP; vN = uRot * inN; vV = d; vM = int(inM + 0.5);
}`;
const MHEAD = `#version 300 es
precision highp float;
uniform float uExposure, uAlpha, uBump, uTime; uniform vec3 uTint;
in vec3 vP; in vec3 vN; in vec3 vV; flat in int vM; out vec4 outc;
const vec3 KEY = vec3(0.55, 0.75, -0.45) / 1.0;
const vec3 FILL = vec3(-0.70, -0.15, -0.35);
const vec3 RIM = vec3(-0.25, 0.55, 0.80);
const vec3 VIEW = vec3(0.0, 0.0, -1.0);
const vec3 KEY_C = vec3(1.00, 0.93, 0.82) * 1.65, FILL_C = vec3(0.32, 0.48, 1.00) * 0.50, RIM_C = vec3(0.65, 0.82, 1.00) * 0.80;
const vec3 AMB_TOP = vec3(0.17, 0.21, 0.33), AMB_BOT = vec3(0.04, 0.07, 0.13);
vec3 envmap(vec3 R) {
  float up = clamp(R.y, 0.0, 1.0), down = clamp(-R.y, 0.0, 1.0);
  vec3 c = vec3(0.012, 0.018, 0.04) + vec3(0.55, 0.58, 0.68) * pow(up, 1.6) * 0.22 + vec3(0.14, 0.20, 0.34) * pow(down, 1.3);
  c += exp(-pow(R.y / 0.07, 2.0)) * vec3(0.55, 0.50, 0.45) * 0.5;
  float s = clamp(dot(R, normalize(KEY)), 0.0, 1.0);
  c += (pow(s, 40.0) * 2.5 + pow(s, 400.0) * 8.0) * KEY_C;
  if (abs(R.x - 0.5) < 0.10 && R.y > 0.1 && R.z < 0.2) c += vec3(0.8, 0.85, 1.0);
  if (abs(R.x + 0.55) < 0.07 && R.y > -0.2 && R.z < 0.3) c += vec3(0.5, 0.8, 1.6);
  return c;
}
vec3 shade(vec3 N, vec3 alb, float shin, float metal, vec3 emis, float ao, float amb2, float coat) {
  vec3 key = normalize(KEY), fill = normalize(FILL), rim = normalize(RIM);
  float up = clamp(N.y * 0.5 + 0.5, 0.0, 1.0);
  float ndl = clamp(dot(N, key), 0.0, 1.0), nf = clamp(dot(N, fill), 0.0, 1.0), nr = clamp(dot(N, rim), 0.0, 1.0);
  vec3 amb = (AMB_BOT * (1.0 - up) + AMB_TOP * up) * amb2;
  float kd = 1.0 - 0.85 * metal;
  vec3 diff = alb * (amb + KEY_C * ndl + FILL_C * nf + RIM_C * nr * 0.6) * kd * ao;
  vec3 H = normalize(key + VIEW);
  float rough = clamp(sqrt(2.0 / (shin + 2.0)), 0.06, 0.9), a2 = rough * rough * rough * rough;
  float nh = clamp(dot(N, H), 0.0, 1.0), dd = nh * nh * (a2 - 1.0) + 1.0;
  float D = a2 / (3.14159 * dd * dd);
  vec3 spec = D * 0.25 * KEY_C * mix(vec3(1.0), alb, metal) * (0.25 + 0.75 * metal) * ndl;
  float nv = clamp(dot(N, VIEW), 0.0, 1.0);
  vec3 R = 2.0 * dot(N, VIEW) * N - VIEW;
  float f0 = 0.05 + 0.55 * metal, fres = f0 + (1.0 - f0) * pow(1.0 - nv, 5.0);
  vec3 refl = envmap(R) * fres * (0.6 + 1.2 * metal) * ao * coat;
  return diff + spec + refl + emis;
}
vec4 finish(vec3 c) {
  c = max(c * uExposure, 0.0);
  c = clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);
  return vec4(pow(c, vec3(1.0 / 2.2)) + uTint, uAlpha);
}
float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float fbm3(vec3 p) { float a = 0.5, t = 0.0, n = 0.0; for (int i = 0; i < 4; i++) { t += a * vnoise(p); n += a; p = p * 2.02 + 17.3; a *= 0.5; } return t / n; }
`;
const HULL_FS = MHEAD + `
uniform vec3 uBase, uAccent, uGlow; uniform int uStripe; uniform float uExt;
float panelH(vec3 P) {
  float fz = abs(fract(P.z * 0.62) - 0.5), fx = abs(fract(P.x * 0.85 + 0.25) - 0.5);
  float w = max(fwidth(P.z * 0.62), fwidth(P.x * 0.85)) + 0.004, e = min(0.5 - fz, 0.5 - fx);
  return (1.0 - smoothstep(0.0, 0.02 + w, e)) * clamp(0.04 / (w + 0.04), 0.0, 1.0);     // seams fade out when they get too fine to see (no sparkle)
}
void main() {
  vec3 N = normalize(vN);
  float h = panelH(vP);
  if (false) {                       // the seams between hull plates catch the light
    vec3 dpx = dFdx(vV), dpy = dFdy(vV); float dhx = dFdx(h), dhy = dFdy(h);
    vec3 r1 = cross(dpy, N), r2 = cross(N, dpx); float det = dot(dpx, r1);
    N = normalize(abs(det) * N - uBump * sign(det) * (dhx * r1 + dhy * r2));
  }
  float up = clamp(N.y * 0.5 + 0.5, 0.0, 1.0);
  vec3 alb = uBase * 0.75 * (0.7 + 0.5 * up) * (0.86 + 0.14 * (1.0 - 0.45 * h));
  float shin = 95.0, metal = 0.52, ao = 0.55 + 0.45 * up; vec3 emis = vec3(0.0);
  if (vM == 0) {
    float bw = fwidth(vP.z) * 1.2 + 0.001, f = uStripe == 0 ? fract(vP.z * 0.75) / 0.75 : fract(vP.z * 0.5) / 0.5;
    float lim = uStripe == 0 ? 0.17 / 0.75 : 0.08 / 0.5, k = (1.0 - smoothstep(lim - bw, lim + bw, f)) * (uStripe == 0 ? smoothstep(uExt * 0.38 - 0.1, uExt * 0.38 + 0.1, abs(vP.x)) : 1.0);
    alb = mix(alb, uAccent, k);
  }
  if (vM == 2) { alb = vec3(0.012, 0.02, 0.035); shin = 320.0; metal = 0.95; emis = uGlow * 0.035; }
  else if (vM == 3) { alb = vec3(0.07, 0.07, 0.08); metal = 0.85; shin = 120.0; }
  else if (vM == 5) { alb = vec3(0.02, 0.02, 0.03); metal = 0.3; }
  else if (vM == 4) { alb = vec3(0.0); emis = uGlow; }
  if (vM == 0 || vM == 1) {                           // navigation lights on the wing tips, blinking
    float side = vP.x > 0.0 ? 1.0 : -1.0, tip = smoothstep(uExt * 0.80, uExt * 0.96, abs(vP.x));
    emis += tip * (side > 0.0 ? vec3(0.1, 1.6, 0.35) : vec3(1.7, 0.12, 0.1)) * (0.55 + 0.45 * sin(uTime * 5.0 + side));
  }
  outc = finish(shade(N, alb, shin, metal, emis, ao, 0.5, (0.55 - 0.25 * metal) * 0.55));
}`;
const ROCK_FS = MHEAD + `
uniform float uIce, uSeed;
vec2 worley(vec3 p) {
  vec3 i = floor(p), f = fract(p); float d1 = 9.0, d2 = 9.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 g = vec3(float(x), float(y), float(z)), o = vec3(hash3(i + g), hash3(i + g + 7.7), hash3(i + g + 13.1));
    vec3 r = g + o - f; float d = dot(r, r); if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return vec2(sqrt(d1), sqrt(d2));
}
float crater(vec3 P) {
  vec2 w = worley(P * 1.9); float bowl = 1.0 - smoothstep(0.0, 0.42, w.x), rim = exp(-pow((w.x - 0.44) / 0.07, 2.0));
  return -0.9 * bowl + 0.55 * rim + 0.22 * fbm3(P * 4.5);
}
void main() {
  vec3 N = normalize(vN), P = vP + uSeed;
  vec3 Q = vP;
  float rad = length(Q);
  // craters: a bowl with a raised rim, found by sampling the height at three nearby points (smooth, no blocky derivatives)
  float h0 = crater(P); vec3 t1 = normalize(cross(N, vec3(0.0, 1.0, 0.013))), t2 = cross(N, t1);
  float e = 0.045, h1 = crater(P + t1 * e), h2 = crater(P + t2 * e);
  vec3 grad = ((h1 - h0) * t1 + (h2 - h0) * t2) / e;
  N = normalize(N - 0.10 * grad);
  vec2 w1 = worley(P * 1.9); float bowl1 = 1.0 - smoothstep(0.0, 0.42, w1.x), rim1 = exp(-pow((w1.x - 0.44) / 0.07, 2.0)), bowl2 = 0.0, rim2 = 0.0;
  float n1 = fbm3(P * 3.5), n2 = fbm3(P * 2.2 + 5.0), fleck = vnoise(P * 16.0), dust = fbm3(P * 6.0);
  vec3 alb = mix(vec3(0.16, 0.14, 0.13), vec3(0.27, 0.23, 0.19), n1);                // dark stone with lighter patches
  alb = mix(alb, vec3(0.40, 0.19, 0.09) * (0.6 + 0.6 * n1), smoothstep(0.54, 0.72, n2) * 0.8);   // rusty iron
  alb = mix(alb, alb * 1.5 + 0.04, bowl1 * 0.35 * dust);                              // dust settled on crater floors
  alb *= 0.78 + 0.44 * dust;
  float shin = 46.0, metal = 0.10;
  if (fleck > 0.93) { alb = vec3(0.75, 0.68, 0.50); metal = 0.95; shin = 140.0; }
  float ao = (0.30 + 0.70 * clamp(1.0 - 0.7 * bowl1 - 0.4 * bowl2, 0.0, 1.0)) * (0.7 + 0.3 * clamp(N.y * 0.5 + 0.5, 0.0, 1.0));
  vec3 emis = vec3(0.0);
  if (uIce > 0.5) {                                                                  // comet nucleus: black crust with bright ice showing through
    float ice = smoothstep(0.58, 0.74, fbm3(P * 3.0 + 9.0) + 0.2 * rim1 + 0.15 * rim2);
    alb = mix(alb * 0.40, vec3(0.62, 0.74, 0.86), ice); shin = mix(shin, 90.0, ice); metal = mix(metal, 0.05, ice);
    emis = vec3(0.05, 0.11, 0.18) * (0.3 + ice);
  }
  outc = finish(shade(N, alb, shin, metal, emis, ao, 0.34, 0.5 * (0.55 - 0.25 * metal)));
}`;
const GEM_FS = MHEAD + `
uniform vec3 uBase;
void main() {
  vec3 N = normalize(vN);
  float nv = clamp(-N.z, 0.0, 1.0), rim = pow(1.0 - nv, 2.0);
  vec3 emis = uBase * (0.16 + 1.5 * rim + 0.25 * vnoise(vP * 4.0));
  outc = finish(shade(N, uBase * 0.55, 120.0, 0.35, emis, 1.0, 1.0, 0.55 - 0.25 * 0.35));
}`;

function compile(gl, vs, fs) {
  const mk = (type, src) => {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error("shader: " + gl.getShaderInfoLog(s));
    return s;
  };
  const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("link: " + gl.getProgramInfoLog(p));
  const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name.replace("[0]", "")] = gl.getUniformLocation(p, a.name); }
  return { p, u };
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, preserveDrawingBuffer: false, powerPreference: "high-performance" });
    if (!gl) throw new Error("This browser has no WebGL2.");
    this.gl = gl;
    this.hdr = !!(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"));
    this.aniso = gl.getExtension("EXT_texture_filter_anisotropic");
    this.sheets = []; this.sheetIdx = {}; this.layers = {};
    this.prog = compile(gl, VS, FS);
    this.pBright = compile(gl, QVS, BRIGHT); this.pBlur = compile(gl, QVS, BLUR); this.pFinal = compile(gl, QVS, FINAL); this.pOver = compile(gl, QVS, OVER);
    this.quadBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    this.fsBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.fsBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    this.instBuf = gl.createBuffer(); this.cap = 8192; this.inst = new Float32Array(this.cap * STRIDE); this.n = 0;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instBuf); gl.bufferData(gl.ARRAY_BUFFER, this.inst.byteLength, gl.DYNAMIC_DRAW);
    this.vao = gl.createVertexArray(); this.fsVao = gl.createVertexArray();
    gl.bindVertexArray(this.fsVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.fsBuf); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.batches = []; this.meshes = null; this.mprog = null;
    // post settings (same names as the PC game)
    this.bloom = 0.6; this.vig = 0.36; this.glow = 1; this.bright = 1; this.contrast = 1.14; this.aber = 0; this.warp = 0; this.danger = 0; this.clock = 0;
    this.cmat = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    this.scale = 2.0; this.maxPixels = 3840 * 2160;
    this.hudTex = this._tex2d(LW, LH, gl.RGBA8, true);
    this.white = this.addSheet("_white", [new Uint8Array([255, 255, 255, 255])], 1, 1);
    const gm = new Uint8Array(64 * 64 * 4);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      const r = Math.hypot(x + .5 - 32, y + .5 - 32) / 32, a = Math.max(0, Math.min(1, 1 - r)), i = (y * 64 + x) * 4;
      gm[i] = Math.round(Math.pow(a, 2.2) * 255); gm[i + 1] = Math.round(0.9 * Math.pow(a, 7) * 255); gm[i + 3] = 255;
    }
    this.glowMask = this.addSheet("_glow", [gm], 64, 64);
    this._targets();
  }

  // ------------------------------------------------------------ textures
  _tex2d(w, h, fmt, linear) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, linear ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, linear ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  /** Register a texture array. frames: array of Uint8Array RGBA / ImageBitmap / canvas, all w x h. */
  addSheet(name, frames, w, h, { repeat = false } = {}) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
    const levels = (w > 1 && h > 1) ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1;
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, levels, gl.RGBA8, w, h, frames.length);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    frames.forEach((f, i) => {
      if (f instanceof Uint8Array) gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, w, h, 1, gl.RGBA, gl.UNSIGNED_BYTE, f);
      else gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, w, h, 1, gl.RGBA, gl.UNSIGNED_BYTE, f);
    });
    if (levels > 1) { gl.generateMipmap(gl.TEXTURE_2D_ARRAY); }
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, levels > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, wrap);
    if (this.aniso) gl.texParameterf(gl.TEXTURE_2D_ARRAY, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(this.aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    const id = this.sheets.length; this.sheets.push({ name, tex: t, w, h, frames: frames.length }); this.sheetIdx[name] = id;
    return id;
  }
  async loadImage(url) {
    const r = await fetch(url); if (!r.ok) throw new Error("missing " + url);
    return createImageBitmap(await r.blob(), { premultiplyAlpha: "none", colorSpaceConversion: "none" });
  }
  /** Load every sprite sheet listed in art/manifest.json (each frame becomes one layer of a texture array, so mip-maps never bleed). */
  async loadArt(base = "assets/art/", onProgress = () => {}) {
    const man = await (await fetch(base + "manifest.json")).json(); const names = Object.keys(man); let done = 0;
    this.manifest = man;
    await Promise.all(names.map(async (n) => {
      const m = man[n], img = await this.loadImage(base + n + ".png"), frames = [];
      for (let i = 0; i < m.frames; i++) { const r = Math.floor(i / m.cols), q = i % m.cols; frames.push(await createImageBitmap(img, q * m.w, r * m.h, m.w, m.h, { premultiplyAlpha: "none", colorSpaceConversion: "none" })); }
      this.addSheet(n, frames, m.w, m.h); frames.forEach((f) => f.close?.());
      if (n.startsWith("asteroid")) (this.raw ||= {})[n] = { img, m }; else img.close?.();
      onProgress(++done / names.length);
    }));
    return man;
  }
  /** Load one painted scene (sky + planet layers), e.g. key "earth". Returns {base, body, mask, rect}. */
  async loadBackdrop(key, base = "assets/art/") {
    if (!this._bd) this._bd = {};
    if (this._bd[key]) return this._bd[key];
    const pre = `${base}bd5_${key}_1280x720_`;
    const [b, rect] = await Promise.all([this.loadImage(pre + "base.png"), fetch(pre + "rect.txt").then((r) => r.ok ? r.text() : null)]);
    const bd = { bw: b.width, bh: b.height, base: this.addSheet(`bd_${key}_base`, [b], b.width, b.height) };
    if (rect) {
      const [body, mask] = await Promise.all([this.loadImage(pre + "body.png"), this.loadImage(pre + "mask.png")]);
      bd.body = this.addSheet(`bd_${key}_body`, [body], body.width, body.height);
      bd.mask = this.addSheet(`bd_${key}_mask`, [mask], mask.width, mask.height);
      bd.rect = rect.trim().split(/\s+/).map(Number);
    }
    this._bd[key] = bd; return bd;
  }


  // ------------------------------------------------------------ 3D models
  async loadMeshes(base = "./assets/meshes/") {
    const gl = this.gl, [info, buf] = await Promise.all([fetch(base + "meshes.json").then((r) => r.json()), fetch(base + "meshes.bin").then((r) => r.arrayBuffer())]);
    this.mbuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.mbuf); gl.bufferData(gl.ARRAY_BUFFER, buf, gl.STATIC_DRAW);
    this.mvao = gl.createVertexArray(); gl.bindVertexArray(this.mvao);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.BYTE, true, 16, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.UNSIGNED_BYTE, false, 16, 15);
    gl.bindVertexArray(null);
    this.mprog = { hull: compile(gl, MVS, HULL_FS), rock: compile(gl, MVS, ROCK_FS), crystal: compile(gl, MVS, GEM_FS) };
    this.meshes = info;
  }
  /** Draw one lit model now (called in far-to-near order between the sprites). o = {rot:[9], scale, alpha, tint, base, accent}. */
  drawMesh(name, pos, cam, o) {
    const m = this.meshes?.[name]; if (!m) return;
    this._flush();
    const gl = this.gl, P = this.mprog[m.kind], u = P.u;
    gl.useProgram(P.p); gl.bindVertexArray(this.mvao);
    gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform3fv(u.uPos, pos); gl.uniformMatrix3fv(u.uRot, false, o.rot); gl.uniform1f(u.uScale, o.scale);
    gl.uniform3fv(u.uCam, cam.cam); gl.uniform1f(u.uRoll, cam.roll || 0); gl.uniform1f(u.uF, cam.f);
    gl.uniform1f(u.uLW, LW); gl.uniform1f(u.uLH, LH); gl.uniform1f(u.uCX, cam.cx); gl.uniform1f(u.uCY, cam.cy);
    gl.uniform1f(u.uExposure, m.kind === "hull" ? 0.72 : m.kind === "rock" ? 0.85 : 1.0); gl.uniform1f(u.uAlpha, o.alpha);
    gl.uniform3fv(u.uTint, o.tint || [0, 0, 0]); gl.uniform1f(u.uTime, this.clock || 0);
    if (m.kind === "hull") {
      gl.uniform3fv(u.uBase, o.base || m.base); gl.uniform3fv(u.uAccent, o.accent || m.accent); gl.uniform3fv(u.uGlow, m.glow);
      gl.uniform1i(u.uStripe, m.stripe); gl.uniform1f(u.uExt, m.ext);
      gl.uniform1f(u.uBump, 0.6 * (pos[2] - cam.cam[2]) / cam.f);
    } else { gl.uniform1f(u.uBump, 0); if (m.kind === "rock") { gl.uniform1f(u.uIce, o.ice || 0); gl.uniform1f(u.uSeed, o.seed || 0); } if (m.kind === "crystal") gl.uniform3fv(u.uBase, o.base); }
    gl.drawArrays(gl.TRIANGLES, m.first, m.count);
    gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(null);
  }

  // ------------------------------------------------------------ targets
  _targets() {
    const gl = this.gl;
    const del = (o) => { for (const t of o || []) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); } };
    del(this._t);
    const w = this.canvas.width || LW, h = this.canvas.height || LH;
    let s = this.scale;
    const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    while (s > 1 && (LW * s * LH * s > this.maxPixels || LW * s > maxTex)) s = Math.max(1, +(s - 0.25).toFixed(2));
    this.sw = Math.round(LW * s); this.sh = Math.round(LH * s);
    const mk = (tw, th, fmt) => { const tex = this._tex2d(tw, th, fmt, true); const fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0); return { tex, fbo, w: tw, h: th }; };
    const fmt = this.hdr ? gl.RGBA16F : gl.RGBA8;
    this.scene = mk(this.sw, this.sh, fmt);
    for (const rb of this._rbs || []) gl.deleteRenderbuffer(rb); if (this.msFbo) gl.deleteFramebuffer(this.msFbo); this._rbs = []; this.msFbo = null; this.drawFbo = this.scene.fbo;
    const samples = this.msaa === false ? 0 : Math.min(4, gl.getParameter(gl.MAX_SAMPLES) | 0);
    const rb = (fmtR) => { const r = gl.createRenderbuffer(); this._rbs.push(r); gl.bindRenderbuffer(gl.RENDERBUFFER, r); if (samples > 1) gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, fmtR, this.sw, this.sh); else gl.renderbufferStorage(gl.RENDERBUFFER, fmtR, this.sw, this.sh); return r; };
    if (samples > 1 && this.hdr) {                    // smooth edges on the 3D models: draw into a multisampled buffer, resolve before the glow pass
      const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb(gl.RGBA16F)); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb(gl.DEPTH_COMPONENT24));
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) { this.msFbo = f; this.drawFbo = f; } else gl.deleteFramebuffer(f);
    }
    if (!this.msFbo) { gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene.fbo); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb(gl.DEPTH_COMPONENT24)); }
    this.levels = [2, 4, 8].map((d) => { const lw = Math.max(2, this.sw / d | 0), lh = Math.max(2, this.sh / d | 0); return { w: lw, h: lh, t: [mk(lw, lh, fmt), mk(lw, lh, fmt)] }; });
    this.fade = mk(this.sw, this.sh, gl.RGBA8);
    this._t = [this.scene, this.fade, ...this.levels.flatMap((l) => l.t)];
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  /** Sharper or lighter picture while playing (the lag handler and the phone presets use this). */
  setMsaa(on) { if (this.msaa !== on) { this.msaa = on; this._targets(); } }
  setScale(s) { if (Math.abs(s - this.scale) > 0.01) { this.scale = s; this._targets(); } }
  /** Follow the window: the picture takes the shape of the browser tab (wider tabs show more of the scene, no black bars). */
  resize(cssW, cssH, dpr = Math.min(window.devicePixelRatio || 1, matchMedia("(pointer: coarse)").matches ? 1.5 : 2)) {     // phones have 3x screens: drawing every one of those pixels is what makes them slow
    const pw = Math.max(1, Math.round(cssW * dpr)), ph = Math.max(1, Math.round(cssH * dpr));
    if (this.canvas.width !== pw || this.canvas.height !== ph) { this.canvas.width = pw; this.canvas.height = ph; }
    const want = Math.max(960, Math.min(2560, Math.round(LH * cssW / Math.max(1, cssH))));
    this.maxScale = Math.max(1, Math.min(2, ph / LH));
    if (want !== LW) {
      setLogicalWidth(want); const gl = this.gl; gl.deleteTexture(this.hudTex); this.hudTex = this._tex2d(LW, LH, gl.RGBA8, true); this._targets(); this.onLogicalResize?.(LW);
    }
  }

  // ------------------------------------------------------------ sprite queue
  _grow() { const a = new Float32Array(this.inst.length * 2); a.set(this.inst); this.inst = a; this.cap *= 2; }
  /** Queue one quad. sheet = id from addSheet / sheetIdx. uv = [u0,v0,u1,v1]. */
  quad(sheet, layer, cx, cy, w, h, angDeg, kind, alpha, add, useA = true, uv = null, mulRGB = null) {
    if (this.n >= this.cap) this._grow();
    const o = this.n++ * STRIDE, f = this.inst, a = angDeg * Math.PI / 180;
    f[o] = cx; f[o + 1] = cy; f[o + 2] = w; f[o + 3] = h;
    f[o + 4] = Math.cos(a); f[o + 5] = Math.sin(a); f[o + 6] = layer; f[o + 7] = useA === true ? 1 : useA === false ? 0 : useA;
    if (uv) { f[o + 8] = uv[0]; f[o + 9] = uv[1]; f[o + 10] = uv[2]; f[o + 11] = uv[3]; } else { f[o + 8] = 0; f[o + 9] = 0; f[o + 10] = 1; f[o + 11] = 1; }
    if (kind === ADD) {
      if (mulRGB && useA > 1.5) { f[o + 12] = mulRGB[0]; f[o + 13] = mulRGB[1]; f[o + 14] = mulRGB[2]; f[o + 15] = alpha; }
      else if (mulRGB) { f[o + 12] = mulRGB[0] * alpha; f[o + 13] = mulRGB[1] * alpha; f[o + 14] = mulRGB[2] * alpha; f[o + 15] = 1; }
      else { f[o + 12] = alpha; f[o + 13] = alpha; f[o + 14] = alpha; f[o + 15] = 1; }
    }
    else if (kind === SHADOW) { f[o + 12] = 0; f[o + 13] = 0; f[o + 14] = 0; f[o + 15] = alpha; }
    else if (mulRGB) { f[o + 12] = mulRGB[0]; f[o + 13] = mulRGB[1]; f[o + 14] = mulRGB[2]; f[o + 15] = alpha; }
    else { f[o + 12] = 1; f[o + 13] = 1; f[o + 14] = 1; f[o + 15] = alpha; }
    f[o + 16] = add ? add[0] : 0; f[o + 17] = add ? add[1] : 0; f[o + 18] = add ? add[2] : 0;
    const b = this.batches, last = b[b.length - 1], mode = (kind === ADD || kind === "line") ? ADD : kind === SHADOW ? NORMAL : (kind === "mult" ? 3 : kind === "opaque" ? 4 : NORMAL);
    if (last && last.sheet === sheet && last.mode === mode) last.count++; else b.push({ sheet, mode, start: this.n - 1, count: 1 });
  }
  /** Take the packed list from the game (see top of file). */
  drawList(list) {
    const n = list.length / 12 | 0;
    for (let i = 0; i < n; i++) {
      const o = i * 12, kind = list[o + 7];
      const sh = list[o] | 0, fr = list[o + 1] | 0;
      this.quad(sh, fr, list[o + 2], list[o + 3], list[o + 4], list[o + 5], list[o + 6], kind, list[o + 8], [list[o + 9], list[o + 10], list[o + 11]], kind === NORMAL || kind === SHADOW);
    }
  }
  /** Soft additive line segments (stars, twinkles, shooting stars) as thin rotated quads. */
  line(ax, ay, bx, by, width, r, g, b) {
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1e-4, ang = -Math.atan2(dy, dx) * 180 / Math.PI;
    this.quad(this.white, 0, (ax + bx) / 2, (ay + by) / 2, len, width, ang, "line", 1, null, false, null, [r, g, b]);
  }

  _blend(mode) {
    const gl = this.gl;
    if (mode === 4) { gl.disable(gl.BLEND); return; }
    gl.enable(gl.BLEND);
    if (mode === ADD) gl.blendFunc(gl.ONE, gl.ONE);
    else if (mode === 3) gl.blendFunc(gl.DST_COLOR, gl.ZERO);
    else gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }
  _flush() {
    const gl = this.gl;
    if (!this.n) return;
    gl.useProgram(this.prog.p);
    gl.uniform2f(this.prog.u.screen, LW, LH); gl.uniform1i(this.prog.u.tex, 0);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instBuf);
    if (this._uploaded !== this.inst.byteLength) { gl.bufferData(gl.ARRAY_BUFFER, this.inst.byteLength, gl.DYNAMIC_DRAW); this._uploaded = this.inst.byteLength; }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.inst, 0, this.n * STRIDE);
    for (const b of this.batches) {
      this._blend(b.mode);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.sheets[b.sheet].tex);
      const base = b.start * STRIDE * 4, S = STRIDE * 4;
      const at = (loc, size, off) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, S, base + off * 4); gl.vertexAttribDivisor(loc, 1); };
      at(1, 4, 0); at(2, 4, 4); at(3, 4, 8); at(4, 4, 12); at(5, 3, 16);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, b.count);
    }
    gl.bindVertexArray(null);
    this.n = 0; this.batches.length = 0;
  }

  // ------------------------------------------------------------ the frame
  begin() {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.drawFbo); gl.viewport(0, 0, this.sw, this.sh);
    gl.disable(gl.DEPTH_TEST); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    this.n = 0; this.batches.length = 0;
  }
  /** One painted scene, same placement as GLScene.backdrop. cam = [x,y]; t seconds; pad = 48 (the extra border in the pictures). */
  backdrop(bd, cam, t, { zp = 1, zb = 1, grow = 1, anchor = null, pad = 48 } = {}) {
    const k = Math.max(1, LW / 1280), cx = cam[0], cy = cam[1] - 3, lim = pad * 0.9;       // k: wide windows zoom the painting to cover them
    const bx = Math.trunc(pad - Math.max(-lim, Math.min(lim, cx * 0.35)) + Math.sin(t * 0.07) * 3);
    const by = Math.trunc(pad + Math.max(-lim, Math.min(lim, cy * 0.45)) + Math.cos(t * 0.05) * 3 * 0.7);
    const ccx = bx + 640, ccy = by + 360, hw = LW / k / zb / 2, hh = LH / k / zb / 2;
    this.quad(bd.base, 0, LW / 2, LH / 2, LW, LH, 0, "opaque", 1, null, false, [(ccx - hw) / bd.bw, (ccy - hh) / bd.bh, (ccx + hw) / bd.bw, (ccy + hh) / bd.bh]);
    if (bd.body !== undefined) {
      const [x, y, rw, rh] = bd.rect, sc = zp * grow;
      const mx = anchor ? LW / 2 + (anchor[0] - 640) * k : LW / 2, my = anchor ? LH / 2 + (anchor[1] - 360) * k : LH / 2;
      const px0 = LW / 2 + (x - pad - 640) * k, py0 = LH / 2 + (y - pad - 360) * k;
      const x0 = mx + (px0 - mx) * sc, y0 = my + (py0 - my) * sc, w = rw * k * sc, h = rh * k * sc;
      this.quad(bd.mask, 0, x0 + w / 2, y0 + h / 2, w, h, 0, "mult", 1, null, false);
      this.quad(bd.body, 0, x0 + w / 2, y0 + h / 2, w, h, 0, ADD, 1, null, false);
    }
  }
  /** Draw into a separate picture (used for the new planet while it fades in); then call compositeFade(alpha). */
  beginLayer() { const gl = this.gl; this._flush(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.fade.fbo); gl.viewport(0, 0, this.sw, this.sh); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); }
  endLayer() { const gl = this.gl; this._flush(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.drawFbo); gl.viewport(0, 0, this.sw, this.sh); }
  compositeFade(alpha) {
    const gl = this.gl; this._flush(); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this._fs(this.pOver, () => { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.fade.tex); gl.uniform1i(this.pOver.u.tex, 0); gl.uniform1f(this.pOver.u.alpha, alpha); });
    gl.disable(gl.BLEND);
  }
  /** Lay the HUD (a 1280x720 canvas with transparent background) over the scene. */
  hud(canvas) {
    const gl = this.gl; this._flush();
    gl.bindTexture(gl.TEXTURE_2D, this.hudTex); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this._fs(this.pOver, () => { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.hudTex); gl.uniform1i(this.pOver.u.tex, 0); gl.uniform1f(this.pOver.u.alpha, 1); });
    gl.disable(gl.BLEND);
  }
  _fs(prog, setup) { const gl = this.gl; gl.useProgram(prog.p); setup(); gl.bindVertexArray(this.fsVao); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.bindVertexArray(null); }

  /** Finish the frame: glow, effects, grade, then scale to the canvas (letterboxed). */
  present() {
    const gl = this.gl; this._flush(); gl.disable(gl.BLEND);
    if (this.msFbo) { gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.msFbo); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.scene.fbo); gl.blitFramebuffer(0, 0, this.sw, this.sh, 0, 0, this.sw, this.sh, gl.COLOR_BUFFER_BIT, gl.NEAREST); }
    if (this.bloom > 0) this._bloom();
    const cw = this.canvas.width, ch = this.canvas.height;
    this.view = [0, 0, cw, ch];
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, cw, ch); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.viewport(...this.view);
    const u = this.pFinal.u;
    this._fs(this.pFinal, () => {
      const bind = (i, t, loc) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(loc, i); };
      bind(0, this.scene.tex, u.scene); bind(1, this.levels[0].t[0].tex, u.glowA); bind(2, this.levels[1].t[0].tex, u.glowB); bind(3, this.levels[2].t[0].tex, u.glowC);
      gl.uniform1f(u.bloom, this.bloom * this.glow); gl.uniform1f(u.vig, this.vig); gl.uniform1f(u.bright, this.bright);
      gl.uniformMatrix3fv(u.cmat, false, this.cmat); gl.uniform1f(u.contrast, this.contrast);
      gl.uniform1f(u.aber, this.aber); gl.uniform1f(u.warp, this.warp); gl.uniform1f(u.danger, this.danger); gl.uniform1f(u.clock, this.clock);
      gl.uniform2f(u.texel, 1 / this.sw, 1 / this.sh);
    });
  }
  _bloom() {
    const gl = this.gl; let first = true;
    for (const lv of this.levels) {
      const src = first ? this.scene : this.levels[0].t[0];
      gl.bindFramebuffer(gl.FRAMEBUFFER, lv.t[0].fbo); gl.viewport(0, 0, lv.w, lv.h);
      this._fs(this.pBright, () => { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, src.tex); gl.uniform1i(this.pBright.u.tex, 0); gl.uniform1f(this.pBright.u.flip, first ? 1 : 0); });
      for (const [a, b, dx, dy] of [[0, 1, 1 / lv.w, 0], [1, 0, 0, 1 / lv.h], [0, 1, 2 / lv.w, 0], [1, 0, 0, 2 / lv.h]]) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, lv.t[b].fbo);
        this._fs(this.pBlur, () => { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, lv.t[a].tex); gl.uniform1i(this.pBlur.u.tex, 0); gl.uniform2f(this.pBlur.u.dir, dx, dy); });
      }
      first = false;
    }
  }
  /** Map a screen position (CSS px relative to the canvas) to the 1280x720 picture. */
  toLogical(px, py) {
    const r = this.canvas.getBoundingClientRect(), k = this.canvas.width / r.width, x = (px - r.left) * k, y = (py - r.top) * k;
    const [vx, vy, vw, vh] = this.view || [0, 0, this.canvas.width, this.canvas.height];
    return [Math.min(LW - 1, Math.max(0, (x - vx) * LW / vw)), Math.min(LH - 1, Math.max(0, (y - vy) * LH / vh))];
  }
}
