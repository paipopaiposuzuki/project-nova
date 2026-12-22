// 敵の見え方の計測(docs/design.md「敵の色と光」)。4か所×攻守2通りで、敵とまわり約15pxの背景の明暗比と色差を出す。
// 使い方: node e2e/visibility.mjs(ポート 5190 を使う。画像も残すときは OUT=フォルダ)
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const URL = 'http://localhost:5190/';
const vite = spawn(process.execPath, ['../node_modules/vite/bin/vite.js', '--port', '5190', '--strictPort'], {
  cwd: new globalThis.URL('../client', import.meta.url),
  stdio: 'ignore',
});
let ok = true;
let browser;
try {
  for (let i = 0; ; i++) {
    if (await fetch(URL).catch(() => null)) break;
    if (i > 60) throw new Error('画面のサーバーが起動しません');
    await new Promise((r) => setTimeout(r, 300));
  }
  browser = await chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.setDefaultTimeout(120000);
  await page.route(/fonts\.(googleapis|gstatic)/, (r) => r.abort());
  await page.addInitScript(() => {
    // 街やちりの配置を毎回同じにし、ゲーム側の描画は止める
    let s = 12345;
    Math.random = () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    window.requestAnimationFrame = () => 0;
    localStorage.setItem('nova:hq', 'true');
    localStorage.setItem('nova:fov', '78');
  });
  await page.goto(URL);
  await page.waitForFunction(() => window.__nova);
  const src = await (await page.request.get(`${URL}src/render.ts`)).text();
  const three = src.match(/["'](\/node_modules\/\.vite\/deps\/three\.js\?v=[^"']+)["']/)[1];
  await page.evaluate(async (threeUrl) => {
    const T = await import(threeUrl);
    const { cam, scene, composer, renderer, vmPass } = await import('/src/render.ts');
    const O = await import('/src/others.ts');
    const { self } = await import('/src/state.ts');
    const F = await import('/src/fx.ts');
    const canvas = document.createElement('canvas');
    const grab = () => {
      const c = renderer.domElement;
      canvas.width = c.width;
      canvas.height = c.height;
      const g = canvas.getContext('2d', { willReadFrequently: true });
      g.drawImage(c, 0, 0);
      return g.getImageData(0, 0, c.width, c.height);
    };
    const lin = Array.from({ length: 256 }, (_, i) =>
      i / 255 <= 0.04045 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4,
    );
    const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
    // 選んだ画素の平均の明るさ(WCAG の相対輝度)と平均の色(Lab)
    const mean = (d, set) => {
      const o = [0, 0, 0, 0];
      let n = 0;
      set.forEach((on, i) => {
        if (!on) return;
        const [r, g, b] = [lin[d[4 * i]], lin[d[4 * i + 1]], lin[d[4 * i + 2]]];
        const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const fx = f((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047);
        const fz = f((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883);
        [y, 116 * f(y) - 16, 500 * (fx - f(y)), 200 * (f(y) - fz)].forEach((v, k) => (o[k] += v));
        n++;
      });
      return o.map((v) => v / n);
    };
    const flat = (color) => new T.MeshBasicMaterial({ color, toneMapped: false, fog: false });
    const white = flat(0xffffff);
    const black = flat(0);
    // 敵の画素(壁に隠れた所と、輪郭は除く)
    const maskOf = (root) => {
      const inside = new Set();
      root.traverse((o) => inside.add(o));
      const saved = [];
      const { background, fog } = scene;
      scene.background = scene.fog = null;
      scene.traverse((o) => {
        if (!(o.isMesh || o.isPoints || o.isSprite)) return;
        saved.push([o, o.material, o.visible]);
        const enemy = inside.has(o);
        const outline = enemy && o.material.side === T.BackSide;
        if (!o.isMesh || outline || (!enemy && o.material.transparent)) o.visible = false;
        else o.material = enemy ? white : black;
      });
      renderer.setRenderTarget(null);
      renderer.setClearColor(0, 1);
      renderer.clear();
      renderer.render(scene, cam);
      const d = grab().data;
      for (const [o, m, v] of saved) Object.assign(o, { material: m, visible: v });
      Object.assign(scene, { background, fog });
      return Uint8Array.from({ length: d.length / 4 }, (_, i) => (d[4 * i] > 127 ? 1 : 0));
    };
    const ringOf = (m, W, H) => {
      const out = new Uint8Array(m.length);
      const R = 15;
      m.forEach((on, i) => {
        if (!on) return;
        for (let dy = -R; dy <= R; dy++)
          for (let dx = -R; dx <= R; dx++) {
            const x = (i % W) + dx;
            const y = Math.floor(i / W) + dy;
            if (dx * dx + dy * dy <= R * R && x >= 0 && x < W && y >= 0 && y < H && !m[y * W + x])
              out[y * W + x] = 1;
          }
      });
      return out;
    };
    window.__measure = ([cx, cz], [x, z], team) => {
      self.team = team === 'attack' ? 'defense' : 'attack';
      const yaw = Math.atan2(x - cx, z - cz);
      O.addRemote('e', {
        name: 'e',
        team,
        alive: true,
        w1: 4,
        w2: 0,
        cur: 1,
        x,
        y: 0,
        z,
        cr: 0,
        pitch: 0,
        yaw,
      });
      const root = scene.children.at(-1);
      for (let i = 0; i < 10; i++) O.updateRemotes(0.1, 0, (s, k) => s[k]);
      for (let i = 0; i < 3; i++) F.updateFx(1);
      cam.position.set(cx, 1.62, cz);
      cam.fov = 78;
      cam.updateProjectionMatrix();
      cam.lookAt(x, 1.15, z);
      vmPass.enabled = false;
      composer.render();
      const url = renderer.domElement.toDataURL();
      const img = grab();
      const m = maskOf(root);
      const a = mean(img.data, m);
      const b = mean(img.data, ringOf(m, img.width, img.height));
      O.removeRemote('e');
      return {
        url,
        ratio: (Math.max(a[0], b[0]) + 0.05) / (Math.min(a[0], b[0]) + 0.05),
        dE: Math.hypot(a[1] - b[1], a[2] - b[2], a[3] - b[3]),
      };
    };
  }, three);
  const PLACES = {
    A: [[-22, 1], [-20, -12]],
    B: [[17, 3], [18.5, -12]],
    中央: [[0.5, 5.5], [-1.5, -9]],
    防衛側の出口: [[0, -5], [-3, -17.5]],
  }; // prettier-ignore
  for (const [name, [from, to]] of Object.entries(PLACES))
    for (const team of ['attack', 'defense']) {
      const r = await page.evaluate(([a, b, t]) => window.__measure(a, b, t), [from, to, team]);
      const pass = r.ratio >= 1.5 && r.dE >= 35;
      ok &&= pass;
      console.log(
        `${pass ? '✔' : '✘'} ${name} 敵=${team === 'attack' ? '攻撃側' : '防衛側'} — 明暗比 ${r.ratio.toFixed(2)}、色差 ${r.dE.toFixed(1)}`,
      );
      if (process.env.OUT)
        writeFileSync(`${process.env.OUT}/${name}_${team}.png`, Buffer.from(r.url.split(',')[1], 'base64'));
    }
} catch (e) {
  console.error(e);
  ok = false;
} finally {
  await browser?.close();
  vite.kill();
}
process.exit(ok ? 0 : 1);
