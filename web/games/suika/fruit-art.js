/* Photo presentation only. Collision radii, gravity and merge rules live in physics.js. */
(function (root) {
  'use strict';
  const assets = Object.freeze(['cherry', 'strawberry', 'grape', 'mandarin', 'persimmon',
    'apple', 'pear', 'peach', 'pineapple', 'melon', 'watermelon'].map(id => Object.freeze({
    id, src: 'assets/fruits/' + id + '.webp', bodyRadiusRatio: 224 / 512
  })));

  function createRenderer({ createImage = () => new Image(), timeoutMs = 5000 } = {}) {
    const photos = new Map();
    let pending;
    function preload() {
      if (pending) return pending;
      pending = Promise.all(assets.map(asset => new Promise(resolve => {
        let image, timer, finished = false;
        function finish(ok) {
          if (finished) return;
          finished = true; clearTimeout(timer);
          if (image) { image.onload = null; image.onerror = null; }
          if (ok) photos.set(asset.id, image);
          resolve({ id: asset.id, ok });
        }
        try {
          image = createImage(); image.decoding = 'async';
          image.onload = () => finish(image.naturalWidth > 0 && image.naturalHeight > 0);
          image.onerror = () => finish(false);
          timer = setTimeout(() => finish(false), timeoutMs);
          image.src = asset.src;
        } catch { finish(false); }
      })));
      return pending;
    }
    function draw(c, fruit, level, x, y, radius, angle = 0) {
      const asset = assets[level], image = photos.get(asset?.id);
      c.save(); c.translate(x, y); c.rotate(angle);
      if (image) {
        // Shared body center and 224px body radius in 512px master space.
        // Preserve the full transparent photo including leaves; no circular cropping.
        // Keep the grape photo at its original size with the smaller 18px collider.
        const visualScale = asset.id === 'grape' ? 23 / 18 : 1;
        const size = radius * visualScale / asset.bodyRadiusRatio;
        c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
        c.drawImage(image, -size / 2, -size / 2, size, size);
      } else {
        // Failed photos use names, never illustrations or a different fruit's photo.
        c.fillStyle = '#514a37'; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.font = 'bold ' + Math.max(8, Math.min(18, radius * .65)) + 'px system-ui';
        c.fillText(fruit.name, 0, 0, radius * 1.9);
      }
      c.restore();
    }
    return { preload, draw };
  }
  const api = { assets, createRenderer, ...createRenderer() };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SuikaArt = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
