import { makeTextures } from '../../src/textures.js';
const T = makeTextures();
const list = [...T.facades.map((f) => f.map.image), T.shops.map.image, T.facades[0].emissiveMap.image, T.facades[4].emissiveMap.image, T.shops.emissiveMap.image, T.slate.image, T.gravel.image, T.asphalt.image, T.paving.image, T.water.image];
const W = 256, cols = 5, out = document.createElement('canvas');
out.width = W * cols; out.height = W * Math.ceil(list.length / cols);
const g = out.getContext('2d'); g.fillStyle = '#333'; g.fillRect(0, 0, out.width, out.height);
list.forEach((im, i) => { const h = W * im.height / im.width; g.drawImage(im, (i % cols) * W, Math.floor(i / cols) * W, W, h); });
window.png = out.toDataURL('image/png'); window.ready = true;
