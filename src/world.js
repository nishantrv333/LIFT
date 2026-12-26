// Sky, sun, shadows, reflections and the final picture.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

// quality: 'high' (shadows 2048), 'balanced' (shadows 1024), 'saver' (no shadows)
export class World {
  constructor(renderer, scene, camera, quality) {
    this.renderer = renderer; this.scene = scene; this.camera = camera;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.5;
    renderer.shadowMap.enabled = quality !== 'saver';
    renderer.shadowMap.type = THREE.PCFShadowMap;

    // late afternoon over London: warm sun in the west-south-west, broken cloud
    const elev = 17, az = 247;
    this.sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - elev), Math.PI - THREE.MathUtils.degToRad(az));
    const sky = (this.sky = new Sky());
    sky.scale.setScalar(4000);
    const u = sky.material.uniforms;
    u.turbidity.value = 4; u.rayleigh.value = 1.6; u.mieCoefficient.value = 0.0025; u.mieDirectionalG.value = 0.8;
    u.sunPosition.value.copy(this.sunDir);
    if (u.cloudCoverage) { u.cloudCoverage.value = 0.52; u.cloudDensity.value = 0.55; u.cloudElevation.value = 0.45; u.cloudScale.value = 0.00022; }
    scene.add(sky);

    // reflections and soft fill light come from the sky itself
    const pm = new THREE.PMREMGenerator(renderer);
    const skyScene = new THREE.Scene();
    const skyCopy = new Sky(); skyCopy.scale.setScalar(4000);
    for (const k of Object.keys(u)) if (skyCopy.material.uniforms[k]) skyCopy.material.uniforms[k].value = u[k].value?.clone ? u[k].value.clone() : u[k].value;
    skyScene.add(skyCopy);
    this.env = pm.fromScene(skyScene, 0, 0.1, 5000).texture;
    scene.environment = this.env;
    scene.environmentIntensity = 0.7;
    pm.dispose();

    scene.fog = new THREE.FogExp2(0xb3b6b8, 0.0008);

    const sun = (this.sun = new THREE.DirectionalLight(0xffd6a8, 2.6));
    sun.castShadow = quality !== 'saver';
    const size = quality === 'high' ? 70 : 48;
    sun.shadow.mapSize.setScalar(quality === 'high' ? 2048 : 1024);
    Object.assign(sun.shadow.camera, { left: -size, right: size, top: size, bottom: -size, near: 10, far: 900 });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.5;
    scene.add(sun, sun.target);
    scene.add(new THREE.HemisphereLight(0xb7c8e6, 0x6e5c49, 0.5));

    this.composer = null; // no bloom: in daylight it washed the whole picture out
    this.focus = new THREE.Vector3();
  }

  // keep the shadow box around what the camera is looking at
  follow(p, t = 0) {
    this.focus.copy(p);
    const s = this.sun;
    const snap = 4; // move in steps so shadow edges don't shimmer
    const fx = Math.round(p.x / snap) * snap, fz = Math.round(p.z / snap) * snap;
    s.target.position.set(fx, p.y, fz);
    s.position.set(fx + this.sunDir.x * 400, p.y + this.sunDir.y * 400, fz + this.sunDir.z * 400);
    const u = this.sky.material.uniforms;
    if (u.time) u.time.value = t;
  }

  resize(w, h) { if (this.composer) { this.composer.setSize(w, h); this.composer.setPixelRatio(this.renderer.getPixelRatio()); } }
  render() { if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.camera); }
}
