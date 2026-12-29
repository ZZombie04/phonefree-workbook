/* 종이 넘김: 쪽 한 장을 원통에 감아 넘긴다(WebGL).
   좌표는 책 단위(px, 확대 전). 책등이 x=0, 가운데가 y=0, 오른쪽 쪽은 0..w. */
(() => {
  'use strict';
  const VS = `
attribute vec2 aP;
uniform vec2 uWH, uRes, uA, uN, uOff;
uniform vec3 uView;
uniform float uR, uCam, uKind;
varying vec2 vUV, vP;
varying float vD;
const float PI = 3.14159265;
void main() {
  vec2 p = vec2(aP.x * uWH.x, (aP.y - .5) * uWH.y);
  if (uKind < .5) p.x -= uWH.x;
  vP = p; vUV = aP;
  float z = 0.;
  vD = dot(p - uA, uN);
  if (uKind > 1.5 && uR > 0. && vD > 0.) {
    float d = vD;
    if (d < PI * uR) { p += uN * (uR * sin(d / uR) - d); z = uR * (1. - cos(d / uR)); }
    else { p += uN * (PI * uR - 2. * d); z = 2. * uR; }
  }
  p = p * (uCam / (uCam - z)) + uOff;
  vec2 s = (uView.xy + p * uView.z) / uRes * 2. - 1.;
  gl_Position = vec4(s.x, -s.y, .5 - z / uCam, 1.);
}`;
  const FS = `
precision highp float;
uniform sampler2D uTex, uBack;
uniform vec2 uWH;
uniform float uR, uKind, uT, uAlpha, uFade;
varying vec2 vUV, vP;
varying float vD;
const float PI = 3.14159265;
float gutter(float u) { return 1. - .20 * exp(-u / .022) - .07 * exp(-u / .10); }
void main() {
  float w = uWH.x;
  if (uKind > 2.5 && uKind < 3.5) {               // 그림자
    if (vD < PI * uR * .5) discard;
    gl_FragColor = vec4(0., 0., 0., uAlpha); return;
  }
  if (uKind < .5) {                                // 왼쪽에 깔린 쪽
    vec3 c = texture2D(uTex, vUV).rgb * gutter(1. - vUV.x);
    gl_FragColor = vec4(c, 1.); return;
  }
  if (uKind < 1.5) {                               // 오른쪽에 깔린 쪽: 말린 종이 그늘
    float k = smoothstep(0., .05 * w, uR);
    float s = .46 * k * exp(-max(vD - uR, 0.) / (uR * 1.25 + .012 * w)) + .10 * k * exp(-max(vD - uR, 0.) / (.45 * w));
    gl_FragColor = vec4(texture2D(uTex, vUV).rgb * gutter(vUV.x) * (1. - s), 1.); return;
  }
  bool flat_ = vD <= 0. || uR <= 0.;
  if (uKind < 2.5 && !flat_) discard;              // 2: 아직 누워 있는 부분, 4: 말린 부분
  if (uKind > 3.5 && flat_) discard;
  float a = uR > 0. ? clamp(vD / uR, 0., PI) : 0.;
  vec3 c; float sh;
  if (a < PI * .5) {
    c = texture2D(uTex, vUV).rgb * gutter(vUV.x);
    sh = 1. - .30 * pow(sin(a), 2.2) - (flat_ ? .05 * exp(vD / (.09 * w)) * smoothstep(0., .04 * w, uR) : .05);
  } else {
    c = texture2D(uBack, vec2(1. - vUV.x, vUV.y)).rgb;
    c *= mix(1., gutter(vUV.x), smoothstep(.55, 1., uT));
    float q = smoothstep(PI * .5, PI, a);
    sh = mix(.66, .985, q) + .07 * exp(-pow((a - 2.15) / .30, 2.));
    if (vD > PI * uR) sh = 1. - .045 * exp(-(vD - PI * uR) / (.10 * w)) * smoothstep(0., .04 * w, uR);
  }
  gl_FragColor = vec4(min(c * sh, 1.) * uFade, uFade);
}`;

  class Curl {
    constructor(cv) { this.cv = cv; }
    boot() { return this.up ||= this.open().catch(() => {}); }     // 첫 화면이 뜬 뒤에 준비한다
    async open() {
      const cv = this.cv;
      const o = { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'high-performance' };
      const gl = this.gl = cv.getContext('webgl2', o) || cv.getContext('webgl', o);
      if (!gl) return;
      this.max = gl.getParameter(gl.MAX_TEXTURE_SIZE);
      this.tex = new Map();
      cv.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; });
      cv.addEventListener('webglcontextrestored', () => { this.lost = false; this.tex.clear(); this.link(); this.init(); });
      this.link(); const x = gl.getExtension('KHR_parallel_shader_compile');
      for (let i = 0; x && i < 200 && !gl.getProgramParameter(this.p, x.COMPLETION_STATUS_KHR); i++) await new Promise(r => setTimeout(r, 16));
      this.init();
    }
    get ok() { return !!this.gl && !this.lost && !!this.pr; }
    link() {
      const gl = this.gl, mk = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); return x; };
      const p = this.p = gl.createProgram();
      gl.attachShader(p, mk(gl.VERTEX_SHADER, VS)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, FS));
      gl.bindAttribLocation(p, 0, 'aP'); gl.linkProgram(p);
    }
    init() {
      const gl = this.gl, p = this.p;
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { console.warn(gl.getProgramInfoLog(p)); this.pr = null; return; }
      this.pr = p; gl.useProgram(p); this.u = {};
      for (const n of ['uWH', 'uRes', 'uA', 'uN', 'uOff', 'uView', 'uR', 'uCam', 'uKind', 'uTex', 'uBack', 'uT', 'uAlpha', 'uFade']) this.u[n] = gl.getUniformLocation(p, n);
      const NX = 96, NY = 64, v = new Float32Array((NX + 1) * (NY + 1) * 2), ix = new Uint16Array(NX * NY * 6);
      let k = 0;
      for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) { v[k++] = i / NX; v[k++] = j / NY; }
      k = 0;
      for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const a = j * (NX + 1) + i, b = a + NX + 1; ix.set([a, b, a + 1, a + 1, b, b + 1], k); k += 6; }
      this.n = ix.length;
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.uniform1i(this.u.uTex, 0); gl.uniform1i(this.u.uBack, 1);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthFunc(gl.LEQUAL);
    }
    /* key 가 같으면 다시 올리지 않는다. src 는 canvas 를 돌려주는 함수 */
    texture(key, src) {
      const gl = this.gl;
      let t = this.tex.get(key);
      if (t) { this.tex.delete(key); this.tex.set(key, t); return t; }
      const c = src();
      t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      if (window.WebGL2RenderingContext && gl instanceof WebGL2RenderingContext) { gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameterf(gl.TEXTURE_2D, gl.TEXTURE_MAX_LOD, 1.5); }
      else gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      this.tex.set(key, t);
      while (this.tex.size > 10) { const [k, o] = this.tex.entries().next().value; gl.deleteTexture(o); this.tex.delete(k); }
      return t;
    }
    size(W, H, dpr) {
      const w = Math.round(W * dpr), h = Math.round(H * dpr);
      if (this.cv.width !== w || this.cv.height !== h) { this.cv.width = w; this.cv.height = h; }
      this.res = [W, H];
    }
    /* 손끝 P 와 잡은 자리 C=(w, yc) 로 접히는 축을 구한다. 책등은 늘 붙어 있다. */
    static fold(w, h, Px, Py, yc) {
      Px = Math.max(-w, Math.min(w, Px));
      const at = k => {
        const dy = (yc - Py) * k, dx = w - Px, L = Math.min(Math.hypot(dx, dy), 2 * w - .001);
        if (L < .6) return { R: 0, A: [w, 0], N: [1, 0], bad: false };
        const N = [dx / Math.hypot(dx, dy), dy / Math.hypot(dx, dy)], t = L / (2 * w);
        const R = Math.min(w * .125 * Math.pow(Math.sin(Math.PI * t), .8), L / Math.PI, (2 * w - L) / Math.PI);
        const D = (L + Math.PI * R) / 2, A = [w - N[0] * D, yc - N[1] * D];
        const over = s => (0 - A[0]) * N[0] + (s * h / 2 - A[1]) * N[1];
        return { R, A, N, bad: Math.max(over(-1), over(1)) > .01 };
      };
      let f = at(1);
      if (f.bad) { let a = 0, b = 1; for (let i = 0; i < 14; i++) { const m = (a + b) / 2; if (at(m).bad) b = m; else a = m; } f = at(a); }
      f.t = (w - Px) / (2 * w);
      return f;
    }
    draw({ w, h, view, f, UL, UR, FR, BK, fade = 1 }) {
      const gl = this.gl, u = this.u;
      gl.viewport(0, 0, this.cv.width, this.cv.height);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform2f(u.uWH, w, h); gl.uniform2f(u.uRes, ...this.res); gl.uniform3f(u.uView, ...view); gl.uniform1f(u.uCam, h * 3.4);
      gl.uniform2f(u.uA, ...f.A); gl.uniform2f(u.uN, ...f.N); gl.uniform1f(u.uR, f.R); gl.uniform1f(u.uT, f.t); gl.uniform2f(u.uOff, 0, 0); gl.uniform1f(u.uFade, fade);
      const go = (kind, a, b) => {
        gl.uniform1f(u.uKind, kind);
        if (a) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, a); }
        if (b) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, b); }
        gl.drawElements(gl.TRIANGLES, this.n, gl.UNSIGNED_SHORT, 0);
      };
      gl.disable(gl.DEPTH_TEST);
      if (UL) go(0, UL);
      if (UR) go(1, UR);
      go(2, FR, BK);
      if (f.R > 0) {
        const s = Math.min(1, f.R / (w * .06));
        for (let i = 1; i <= 9; i++) {
          const q = i / 9, r = w * .032 * q * s;
          for (const [x, y] of [[-1, .5], [1, .5], [0, 1.3], [0, -.35]]) { gl.uniform1f(u.uAlpha, .0105 * s * fade); gl.uniform2f(u.uOff, x * r, y * r + w * .006 * s); go(3); }
        }
        gl.uniform2f(u.uOff, 0, 0);
        gl.enable(gl.DEPTH_TEST);
        go(4, FR, BK);
        gl.disable(gl.DEPTH_TEST);
      }
    }
    clear() { const gl = this.gl; if (!gl) return; gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
  }
  window.Curl = Curl;
})();
