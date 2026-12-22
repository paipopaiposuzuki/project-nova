/** 描画の土台:レンダラー、ワールドと手元の武器の2つのシーン、ブルーム。 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { $, settings } from './util.ts';

export const wrap = $('game');
export const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.autoClear = false;
wrap.appendChild(renderer.domElement);
export const cv = renderer.domElement;
export const scene = new THREE.Scene();
export const cam = new THREE.PerspectiveCamera(settings.fov, 1, 0.05, 900);
cam.rotation.order = 'YXZ';
export const vmScene = new THREE.Scene();
export const vmCam = new THREE.PerspectiveCamera(50, 1, 0.01, 10);

const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
export const composer = new EffectComposer(renderer, rt);
composer.addPass(new RenderPass(scene, cam));
export const vmPass = new RenderPass(vmScene, vmCam);
vmPass.clear = false;
vmPass.clearDepth = true;
composer.addPass(vmPass);
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.62, 0.5, 0.88);
composer.addPass(bloom);
composer.addPass(new OutputPass());

/** 敵の輪郭の太さ(画面の座標。1.5px を高さ720の画面で) */
const OUTLINE_PX = 1.5;
/** 輪郭のシェーダーに渡す太さ(x, y)。画面の大きさが変わると resize() が入れ直す */
export const outlineSize = { value: new THREE.Vector2() };

export function resize() {
  const w = wrap.clientWidth || innerWidth;
  const h = wrap.clientHeight || innerHeight;
  const pr = settings.hq ? Math.min(devicePixelRatio, 1.5) : 1;
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h);
  composer.setPixelRatio(pr);
  composer.setSize(w, h);
  outlineSize.value.set(((OUTLINE_PX / 720) * 2 * h) / w, (OUTLINE_PX / 720) * 2);
  cam.aspect = vmCam.aspect = w / h;
  cam.updateProjectionMatrix();
  vmCam.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(wrap);

/** 1フレーム描く。高画質ならブルームあり */
export function renderFrame(showVm: boolean) {
  if (settings.hq) {
    vmPass.enabled = showVm;
    composer.render();
  } else {
    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(scene, cam);
    if (showVm) {
      renderer.clearDepth();
      renderer.render(vmScene, vmCam);
    }
  }
}
