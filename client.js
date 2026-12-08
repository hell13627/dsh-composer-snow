window.__ModuleLoader__.load({
  id: 'dsh-composer-snow',
  factory(require) {
    const React = require('react')
    const ReactDOM = require('react-dom')
    const h = React.createElement

    /**
 * Dependency-free seasonal frost and snow rendering for a composer card.
 *
 * Public API:
 *   createFrostRenderer(options)
 *   createSnowRenderer(options)
 *
 * Both renderers return:
 *   { resize, refresh, setTheme, setReducedMotion, destroy }
 *
 * createSnowRenderer() also returns puff(count, strength).
 * `refresh()` reads getTextLength() again; `subscribeTextLength(listener)` may
 * optionally be supplied to avoid manual refresh calls. The callback passed to
 * subscribeTextLength must return an unsubscribe function.
 */

const MAX_TEXT_LENGTH = 24;
const FROST_DIAGONAL = 175 * 1.36;
const CACHE_LIMIT = 16;
const INITIAL_FLAKE_COUNT = 34;
const SNOW_CANVAS_HEIGHT = 124;
const SNOW_FRAME_INTERVAL = 33;

const FROST_PALETTES = Object.freeze({
  dark: Object.freeze({
    hazeRgb: '196,224,255',
    hazeAlpha0: 0.13,
    hazeAlpha1: 0.05,
    speckRgb: '230,242,255',
    speckAlphaScale: 1,
    fernRgb: '226,240,255',
    fernAlphaScale: 1,
    rimRgb: '245,250,255',
    rimAlpha: 0,
  }),
  light: Object.freeze({
    hazeRgb: '110,162,218',
    hazeAlpha0: 0.14,
    hazeAlpha1: 0.055,
    speckRgb: '74,128,188',
    speckAlphaScale: 0.85,
    fernRgb: '62,118,182',
    fernAlphaScale: 1.05,
    rimRgb: '170,210,255',
    rimAlpha: 0.16,
  }),
});

const SNOW_PALETTES = Object.freeze({
  dark: Object.freeze({
    flakeRgb: '255,255,255',
    flakeAlphaScale: 1,
    puffRgb: '255,255,255',
    puffAlphaScale: 0.85,
    driftTopRgba: 'rgba(255,255,255,0.98)',
    driftBottomRgba: 'rgba(206,224,246,0.95)',
  }),
  light: Object.freeze({
    flakeRgb: '110,162,218',
    flakeAlphaScale: 0.85,
    puffRgb: '92,152,216',
    puffAlphaScale: 0.78,
    driftTopRgba: 'rgba(235,245,255,0.98)',
    driftBottomRgba: 'rgba(168,204,240,0.92)',
    driftStrokeRgba: 'rgba(92,152,216,0.38)',
  }),
});

const speckCache = new Map();
const fernCache = new Map();

function clamp01(value) {
  return Math.max(0, Math.min(1, value));
}

function createRandom(seed) {
  let state = seed | 0;
  return () => {
    state = (state + 1831565813) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function rememberCacheEntry(cache, key, value) {
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= CACHE_LIMIT) {
    cache.delete(cache.keys().next().value);
  }
  cache.set(key, value);
  return value;
}

function configureCanvas(canvas, width, height) {
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.max(1, Math.round(width * ratio));
  canvas.height = Math.max(1, Math.round(height * ratio));
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;

  const context = canvas.getContext('2d');
  if (context) context.setTransform(ratio, 0, 0, ratio, 0, 0);
  return context;
}

function readTextLength(getTextLength) {
  const value = Number(getTextLength());
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

function frostGrowth(textLength) {
  return 1 - clamp01(textLength / MAX_TEXT_LENGTH) * 0.94;
}

function readBorderRadius(style, property) {
  const value = Number.parseFloat(style[property]);
  return Number.isFinite(value) && value > 0 ? value : 20;
}

function subscribeToTextLength(subscribeTextLength, listener) {
  if (typeof subscribeTextLength !== 'function') return () => {};
  const unsubscribe = subscribeTextLength(listener);
  return typeof unsubscribe === 'function' ? unsubscribe : () => {};
}

function addMediaListener(media, listener) {
  if (typeof media.addEventListener === 'function') {
    media.addEventListener('change', listener);
  } else if (typeof media.addListener === 'function') {
    media.addListener(listener);
  }
}

function removeMediaListener(media, listener) {
  if (typeof media.removeEventListener === 'function') {
    media.removeEventListener('change', listener);
  } else if (typeof media.removeListener === 'function') {
    media.removeListener(listener);
  }
}

function createReducedMotionOption(initialValue, onChange) {
  let value = typeof initialValue === 'boolean' ? initialValue : false;
  let media = null;
  let mediaListener = null;

  if (
    typeof initialValue !== 'boolean'
    && typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
  ) {
    media = window.matchMedia('(prefers-reduced-motion: reduce)');
    value = media.matches;
    mediaListener = () => {
      value = media.matches;
      onChange(value);
    };
    addMediaListener(media, mediaListener);
  }

  function detachMedia() {
    if (media && mediaListener) removeMediaListener(media, mediaListener);
    media = null;
    mediaListener = null;
  }

  return {
    get value() {
      return value;
    },
    set(nextValue) {
      value = Boolean(nextValue);
      detachMedia();
      onChange(value);
    },
    destroy() {
      detachMedia();
    },
  };
}

function observeResize(target, callback) {
  if (typeof ResizeObserver !== 'undefined') {
    const observer = new ResizeObserver(callback);
    observer.observe(target);
    return () => observer.disconnect();
  }

  window.addEventListener('resize', callback);
  return () => window.removeEventListener('resize', callback);
}

function observeIntersection(target, callback, rootMargin = '120px') {
  if (typeof IntersectionObserver === 'undefined') return () => {};

  const observer = new IntersectionObserver(callback, { rootMargin });
  observer.observe(target);
  return () => observer.disconnect();
}

// Frost ---------------------------------------------------------------------

function getFrostField(seed, scale, limit) {
  const scaleKey = `${seed}:${scale.toFixed(3)}`;
  let specks = speckCache.get(scaleKey);

  if (!specks) {
    const random = createRandom(seed);
    const radius = 175 * scale;
    const count = Math.round(1300 * scale);
    specks = [];

    for (let index = 0; index < count; index += 1) {
      const distance = Math.pow(random(), 1.7) * radius;
      const angle = random() * Math.PI / 2;
      const alpha = random();
      const large = random() < 0.08;
      specks.push({
        x: Math.cos(angle) * distance,
        y: Math.sin(angle) * distance,
        distance,
        baseAlpha: 0.05 + alpha * 0.3,
        size: large ? 1.4 : 0.8,
      });
    }

    rememberCacheEntry(speckCache, scaleKey, specks);
  }

  const fieldKey = `${scaleKey}:${limit.toFixed(1)}`;
  let ferns = fernCache.get(fieldKey);

  if (!ferns) {
    const random = createRandom(seed + 99);
    const rawFerns = [];

    for (let offset = limit - 2; offset < 150 * scale; offset += 9 + random() * 7) {
      rawFerns.push({
        x: offset,
        y: 0,
        angle: Math.PI / 2 + (random() - 0.5) * 0.9,
        distance: offset,
      });
    }

    for (let offset = limit - 2; offset < 84 * scale + 12; offset += 9 + random() * 7) {
      rawFerns.push({
        x: 0,
        y: offset,
        angle: (random() - 0.5) * 0.9,
        distance: offset * 1.7,
      });
    }

    for (let index = 0; index < 2; index += 1) {
      const angle = Math.PI + (index + 0.5) / 2 * (Math.PI / 2);
      rawFerns.push({
        x: limit + Math.cos(angle) * limit,
        y: limit + Math.sin(angle) * limit,
        angle: angle + Math.PI + (random() - 0.5) * 0.4,
        distance: 30 * scale,
      });
    }

    ferns = rawFerns.map((fern, index) => {
      const near = 1 - clamp01(fern.distance / (150 * scale));
      const length = (5 + 24 * Math.pow(near, 1.3))
        * Math.pow(scale, 0.5)
        * (0.6 + random() * 0.7);
      return {
        seed: seed * 13 + index * 101,
        x: fern.x,
        y: fern.y,
        angle: fern.angle,
        length,
        near,
        baseAlpha: 0.1 + 0.3 * near,
      };
    });

    rememberCacheEntry(fernCache, fieldKey, ferns);
  }

  return { specks, ferns };
}

function drawFern(context, seed, x, y, angle, length, depth, growth, alpha) {
  if (depth < 0 || length < 2.5 || growth <= 0 || alpha <= 0) return;

  const random = createRandom(seed);
  const steps = Math.max(3, Math.round(length / 4.5));
  const segmentLength = length / steps;

  for (let step = 1; step <= steps; step += 1) {
    angle += (random() - 0.5) * 0.16;
    const progress = step / steps;
    const previousProgress = (step - 1) / steps;
    const lean = random();
    const spread = random();
    const nextX = x + Math.cos(angle) * segmentLength;
    const nextY = y + Math.sin(angle) * segmentLength;

    if (previousProgress < growth) {
      const visible = clamp01((growth - previousProgress) * steps);
      context.globalAlpha = clamp01(alpha * (1 - progress * 0.7));
      context.lineWidth = Math.max(
        0.45,
        (1.05 - depth * 0.28) * (1 - progress * 0.45),
      );
      context.beginPath();
      context.moveTo(x, y);
      context.lineTo(
        x + (nextX - x) * visible,
        y + (nextY - y) * visible,
      );
      context.stroke();

      const canBranch = depth < 1 || (depth < 2 && length > 13);
      if (canBranch && step < steps && visible >= 1) {
        const branchGrowth = clamp01(
          (growth - progress) / (1 - progress + 0.001) * 1.15,
        );
        const branchSeed = (seed * 31 + step * 7) % 2147483000;
        const branchLength = length * 0.36 * (1 - progress * 0.8)
          * (0.7 + lean * 0.6);

        drawFern(
          context,
          branchSeed + 1,
          nextX,
          nextY,
          angle + 0.95,
          branchLength,
          depth + 1,
          branchGrowth,
          alpha * 0.8,
        );
        drawFern(
          context,
          branchSeed + 2,
          nextX,
          nextY,
          angle - 0.95,
          branchLength * (0.6 + spread * 0.6),
          depth + 1,
          branchGrowth,
          alpha * 0.8,
        );
      }
    }

    x = nextX;
    y = nextY;
  }
}

function drawFrostCorner(
  context,
  originX,
  originY,
  scaleX,
  scaleY,
  scale,
  seed,
  growth,
  cornerRadius,
  palette,
) {
  const radius = 175 * growth * (0.25 + 0.75 * scale);
  if (radius <= 1) return;

  const limit = Math.max(1, Math.min(cornerRadius, radius));
  const { specks, ferns } = getFrostField(seed, scale, limit);

  context.save();
  context.translate(originX, originY);
  context.scale(scaleX, scaleY);

  const haze = context.createRadialGradient(0, 0, 0, 0, 0, radius);
  haze.addColorStop(0, `rgba(${palette.hazeRgb},${palette.hazeAlpha0 * growth})`);
  haze.addColorStop(0.45, `rgba(${palette.hazeRgb},${palette.hazeAlpha1 * growth})`);
  haze.addColorStop(1, `rgba(${palette.hazeRgb},0)`);
  context.fillStyle = haze;
  context.fillRect(0, 0, radius, radius);

  const speckAlpha = 0.35 * palette.speckAlphaScale * growth;
  if (speckAlpha > 0.002) {
    const bins = Array.from({ length: 8 }, () => []);
    for (const speck of specks) {
      if (speck.distance > radius) continue;
      const bin = Math.min(7, Math.floor(
        (1 - speck.distance / radius)
        * speck.baseAlpha
        * palette.speckAlphaScale
        * growth
        / speckAlpha
        * 8,
      ));
      bins[bin].push(speck);
    }

    context.fillStyle = `rgb(${palette.speckRgb})`;
    for (let bin = 0; bin < bins.length; bin += 1) {
      if (bins[bin].length === 0) continue;
      context.globalAlpha = clamp01((bin + 0.5) / 8 * speckAlpha);
      for (const speck of bins[bin]) {
        context.fillRect(speck.x, speck.y, speck.size, speck.size);
      }
    }
  }

  context.strokeStyle = `rgb(${palette.fernRgb})`;
  for (const fern of ferns) {
    drawFern(
      context,
      fern.seed,
      fern.x,
      fern.y,
      fern.angle,
      fern.length,
      0,
      clamp01(growth * 1.7 - (1 - fern.near) * 0.7),
      fern.baseAlpha * palette.fernAlphaScale,
    );
  }

  context.globalAlpha = 1;
  const rim = context.createRadialGradient(0, 0, 0, 0, 0, radius * 0.9);
  rim.addColorStop(0, `rgba(${palette.rimRgb},${palette.rimAlpha * growth})`);
  rim.addColorStop(1, `rgba(${palette.rimRgb},0)`);
  context.strokeStyle = rim;
  context.lineWidth = 1.1;
  context.beginPath();
  context.moveTo(radius, 0.15);
  context.lineTo(limit, 0.15);
  context.arc(limit, limit, Math.max(0.5, limit - 0.15), -Math.PI / 2, Math.PI, true);
  context.lineTo(0.15, radius);
  context.stroke();
  context.restore();
}

function drawFrost(context, width, height, growth, topRightRadius, bottomLeftRadius, palette) {
  context.clearRect(0, 0, width, height);
  if (growth < 0.01 || width <= 0 || height <= 0) return;

  const widthScale = Math.min(1, width * 0.92 / FROST_DIAGONAL);
  if (widthScale <= 0) return;

  // Source orientation: upper-right and lower-left, not upper-left/lower-right.
  drawFrostCorner(
    context, width, 0, -1, 1, widthScale, 7, growth, topRightRadius, palette,
  );
  drawFrostCorner(
    context, 0, height, 1, -1, widthScale * 0.36, 23, growth, bottomLeftRadius, palette,
  );
}

/**
 * Create the static/animated frost layer for a composer card.
 *
 * @param {object} options
 * @param {HTMLCanvasElement} options.canvas
 * @param {HTMLElement} options.card Card used for sizing, radii and visibility.
 * @param {() => number} [options.getTextLength]
 * @param {boolean} [options.isDark=false]
 * @param {boolean} [options.reducedMotion] Defaults to the system preference.
 * @param {(listener: (length: number) => void) => (() => void)} [options.subscribeTextLength]
 */
function createFrostRenderer({
  canvas,
  card,
  getTextLength = () => 0,
  isDark = false,
  reducedMotion,
  subscribeTextLength,
} = {}) {
  if (!canvas || typeof canvas.getContext !== 'function') {
    throw new TypeError('createFrostRenderer: canvas is required');
  }
  if (!card) throw new TypeError('createFrostRenderer: card is required');

  let context = canvas.getContext('2d');
  if (!context) throw new Error('createFrostRenderer: 2D canvas context is unavailable');

  let width = 0;
  let height = 0;
  let topRightRadius = 20;
  let bottomLeftRadius = 20;
  let palette = isDark ? FROST_PALETTES.dark : FROST_PALETTES.light;
  let targetGrowth = frostGrowth(readTextLength(getTextLength));
  let currentGrowth = 0;
  let disposed = false;
  let inView = true;
  let frameId = 0;
  let lastTimestamp = 0;

  const motion = createReducedMotionOption(reducedMotion, handleReducedMotionChange);
  currentGrowth = motion.value ? 1 : 0;

  function draw() {
    drawFrost(
      context,
      width,
      height,
      motion.value ? 1 : currentGrowth,
      topRightRadius,
      bottomLeftRadius,
      palette,
    );
  }

  function stopGrowth() {
    if (frameId !== 0) window.cancelAnimationFrame(frameId);
    frameId = 0;
    lastTimestamp = 0;
  }

  function animateGrowth(timestamp) {
    frameId = 0;
    if (disposed || motion.value || document.hidden || !inView) return;

    const delta = lastTimestamp > 0
      ? Math.min(0.05, (timestamp - lastTimestamp) / 1000)
      : 0.016;
    lastTimestamp = timestamp;
    const difference = targetGrowth - currentGrowth;

    if (Math.abs(difference) > 0.003) {
      const easing = Math.min(1, delta * (difference > 0 ? 1.1 : 3.4));
      currentGrowth += difference * easing;
      draw();
      frameId = window.requestAnimationFrame(animateGrowth);
    } else {
      currentGrowth = targetGrowth;
      lastTimestamp = 0;
      draw();
    }
  }

  function requestGrowth() {
    if (disposed || motion.value || document.hidden || !inView || frameId !== 0) return;

    if (Math.abs(targetGrowth - currentGrowth) <= 0.003) {
      if (currentGrowth !== targetGrowth) {
        currentGrowth = targetGrowth;
        draw();
      }
      return;
    }

    lastTimestamp = 0;
    frameId = window.requestAnimationFrame(animateGrowth);
  }

  function updateTextLength(nextLength) {
    targetGrowth = frostGrowth(nextLength);
    if (motion.value) {
      canvas.style.opacity = targetGrowth.toFixed(3);
      draw();
    } else {
      requestGrowth();
    }
  }

  function handleReducedMotionChange(value) {
    if (disposed) return;
    stopGrowth();

    if (value) {
      currentGrowth = 1;
      canvas.style.transition = 'opacity 220ms ease';
      canvas.style.opacity = targetGrowth.toFixed(3);
      draw();
    } else {
      currentGrowth = 0;
      canvas.style.transition = '';
      canvas.style.opacity = '1';
      draw();
      requestGrowth();
    }
  }

  function resize() {
    const bounds = card.getBoundingClientRect();
    const nextWidth = bounds.width;
    const nextHeight = bounds.height;
    if (nextWidth <= 0 || nextHeight <= 0) return;

    const style = window.getComputedStyle(card);
    topRightRadius = readBorderRadius(style, 'borderTopRightRadius');
    bottomLeftRadius = readBorderRadius(style, 'borderBottomLeftRadius');
    width = nextWidth;
    height = nextHeight;
    context = configureCanvas(canvas, width, height) || context;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    draw();
    requestGrowth();
  }

  function handleVisibilityChange() {
    if (document.hidden) stopGrowth();
    else requestGrowth();
  }

  function handleIntersectionChange(entries) {
    const entry = entries[entries.length - 1];
    inView = entry ? entry.isIntersecting : true;
    if (inView) requestGrowth();
    else stopGrowth();
  }

  if (motion.value) {
    canvas.style.transition = 'opacity 220ms ease';
    canvas.style.opacity = targetGrowth.toFixed(3);
  } else {
    canvas.style.transition = '';
    canvas.style.opacity = '1';
  }

  const disconnectResize = observeResize(card, resize);
  const disconnectIntersection = observeIntersection(card, handleIntersectionChange);
  document.addEventListener('visibilitychange', handleVisibilityChange);
  resize();

  const unsubscribeText = subscribeToTextLength(subscribeTextLength, (length) => {
    if (disposed) return;
    const numericLength = Number(length);
    updateTextLength(Number.isFinite(numericLength) ? Math.max(0, numericLength) : 0);
  });

  return {
    resize,
    refresh() {
      if (!disposed) updateTextLength(readTextLength(getTextLength));
    },
    setTheme(nextIsDark) {
      if (disposed) return;
      palette = nextIsDark ? FROST_PALETTES.dark : FROST_PALETTES.light;
      draw();
    },
    setReducedMotion(value) {
      if (!disposed) motion.set(value);
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      unsubscribeText();
      stopGrowth();
      disconnectResize();
      disconnectIntersection();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      motion.destroy();
    },
  };
}

// Snow ----------------------------------------------------------------------

function createSnowSimulation() {
  const random = createRandom(5);
  const flakes = [];
  const puffs = [];
  let width = 0;
  let height = 0;
  let ridge = { x: 0, y: 0, w: 0 };
  let ridgeHeights = new Float32Array(0);
  let edgeOffsets = new Float32Array(0);
  let ridgeDirty = true;
  let ridgePath = null;
  let driftGradient = null;
  let gradientContext = null;
  let gradientPalette = null;
  let gradientBaseline = -1;

  function resetFlake(flake, fromTop) {
    flake.x = random() * width;
    flake.y = fromTop ? -4 : random() * Math.max(1, ridge.y);
    flake.vy = 13 + random() * 16;
    flake.radius = 0.6 + random();
    flake.alpha = 0.35 + random() * 0.5;
    flake.sway = 0.6 + random() * 1.2;
    flake.phase = random() * 6.28;
    return flake;
  }

  function resize(nextWidth, nextHeight, nextRidge) {
    width = nextWidth;
    height = nextHeight;
    ridge = { ...nextRidge };

    const count = Math.max(2, Math.round(ridge.w));
    if (count !== ridgeHeights.length) {
      ridgeHeights = new Float32Array(count);
      edgeOffsets = new Float32Array(count);

      for (let index = 0; index < count; index += 1) {
        const edgeFade = clamp01((Math.min(index, count - 1 - index) - 16) / 22);
        ridgeHeights[index] = Math.max(
          0.3,
          1.6
          + 1.1 * Math.sin(index * 0.045 + 1)
          + 0.7 * Math.sin(index * 0.13 + 4)
          + 0.4 * Math.sin(index * 0.31),
        ) * edgeFade;

        let distanceToEdge = Math.min(index, count - 1 - index);
        if (distanceToEdge >= 26) {
          edgeOffsets[index] = 0;
        } else {
          const inset = 26 - distanceToEdge;
          edgeOffsets[index] = 26 - Math.sqrt(Math.max(0, 676 - inset * inset));
        }
      }
    }

    ridgeDirty = true;
    if (flakes.length === 0 && width > 0 && height > 0) {
      for (let index = 0; index < INITIAL_FLAKE_COUNT; index += 1) {
        flakes.push(resetFlake({
          x: 0,
          y: 0,
          vy: 0,
          radius: 0,
          alpha: 0,
          sway: 0,
          phase: 0,
        }, false));
      }
    }
  }

  function puff(count, strength) {
    const columns = ridgeHeights.length;
    if (columns <= 24) return;

    for (let index = 0; index < columns; index += 1) {
      ridgeHeights[index] *= strength;
    }
    ridgeDirty = true;

    for (let index = 0; index < count; index += 1) {
      const column = 12 + Math.floor(random() * (columns - 24));
      puffs.push({
        x: ridge.x + column,
        y: ridge.y + edgeOffsets[column] - 2,
        vx: (random() - 0.5) * 46,
        vy: -(8 + random() * 30),
        life: 0,
        maxLife: 0.7 + random() * 0.6,
        radius: 0.7 + random() * 0.9,
      });
    }
  }

  function hasActivePuffs() {
    return puffs.length > 0;
  }

  function rebuildRidgePath() {
    const columns = ridgeHeights.length;
    const path = new Path2D();
    path.moveTo(ridge.x + 16, ridge.y + edgeOffsets[16] + 0.6);

    for (let index = 16; index < columns - 16; index += 1) {
      path.lineTo(
        ridge.x + index,
        ridge.y + edgeOffsets[index] - ridgeHeights[index],
      );
    }
    for (let index = columns - 17; index >= 16; index -= 1) {
      path.lineTo(
        ridge.x + index,
        ridge.y + edgeOffsets[index] + 0.6,
      );
    }

    path.closePath();
    ridgePath = path;
    ridgeDirty = false;
  }

  function stepAndDraw(context, time, delta, palette) {
    context.clearRect(0, 0, width, height);
    const columns = ridgeHeights.length;
    if (width <= 0 || height <= 0 || columns <= 32) return;

    if (delta > 0) {
      context.fillStyle = `rgb(${palette.flakeRgb})`;

      for (const flake of flakes) {
        const previousY = flake.y;
        flake.y += flake.vy * delta;
        flake.x += Math.sin(time * flake.sway + flake.phase) * 7 * delta;
        const column = Math.round(flake.x - ridge.x);

        if (column > 8 && column < columns - 8) {
          const surface = ridge.y + edgeOffsets[column] - ridgeHeights[column];
          if (previousY < surface && flake.y >= surface) {
            let changed = false;

            for (let offset = -5; offset <= 5; offset += 1) {
              const neighbor = column + offset;
              if (neighbor < 0 || neighbor >= columns) continue;

              const edgeFade = clamp01(
                (Math.min(neighbor, columns - 1 - neighbor) - 16) / 22,
              );
              const candidate = Math.min(
                5.5 * edgeFade,
                ridgeHeights[neighbor]
                + 0.3 * flake.radius * Math.exp(-(offset * offset) / 8),
              );
              if (candidate > ridgeHeights[neighbor]) {
                ridgeHeights[neighbor] = candidate;
                changed = true;
              }
            }

            if (changed) ridgeDirty = true;
            resetFlake(flake, true);
            continue;
          }
        }

        if (flake.y > height + 4) resetFlake(flake, true);

        const fadeIn = clamp01(flake.y / 22);
        const fadeOut = flake.y > ridge.y + 4
          ? clamp01(1 - (flake.y - (ridge.y + 4)) / 18)
          : 1;
        const alpha = flake.alpha * palette.flakeAlphaScale * fadeIn * fadeOut;
        if (alpha > 0.01) {
          context.globalAlpha = clamp01(alpha);
          context.beginPath();
          context.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2);
          context.fill();
        }
      }
    }

    if (puffs.length > 0) {
      context.fillStyle = `rgb(${palette.puffRgb})`;
      for (let index = puffs.length - 1; index >= 0; index -= 1) {
        const particle = puffs[index];
        particle.life += delta;
        if (particle.life > particle.maxLife) {
          puffs.splice(index, 1);
          continue;
        }

        particle.vy += 70 * delta;
        particle.x += particle.vx * delta;
        particle.y += particle.vy * delta;
        context.globalAlpha = clamp01(
          palette.puffAlphaScale * (1 - particle.life / particle.maxLife),
        );
        context.beginPath();
        context.arc(particle.x, particle.y, particle.radius, 0, Math.PI * 2);
        context.fill();
      }
    }

    context.globalAlpha = 1;

    if (ridgeDirty || !ridgePath) rebuildRidgePath();

    if (
      !driftGradient
      || gradientContext !== context
      || gradientPalette !== palette
      || gradientBaseline !== ridge.y
    ) {
      driftGradient = context.createLinearGradient(0, ridge.y - 6, 0, ridge.y + 3);
      driftGradient.addColorStop(0, palette.driftTopRgba);
      driftGradient.addColorStop(1, palette.driftBottomRgba);
      gradientContext = context;
      gradientPalette = palette;
      gradientBaseline = ridge.y;
    }

    context.fillStyle = driftGradient;
    context.fill(ridgePath);
    if (palette.driftStrokeRgba) {
      context.strokeStyle = palette.driftStrokeRgba;
      context.lineWidth = 0.75;
      context.stroke(ridgePath);
    }
  }

  return { resize, puff, hasActivePuffs, stepAndDraw };
}

/**
 * Create the snow particles, drift ridge and typing-puff layer.
 *
 * @param {object} options
 * @param {HTMLCanvasElement} options.canvas
 * @param {HTMLElement} options.overlay Full-card overlay used for sizing/visibility.
 * @param {() => number} [options.getTextLength]
 * @param {boolean} [options.isDark=false]
 * @param {boolean} [options.reducedMotion] Defaults to the system preference.
 * @param {(listener: (length: number) => void) => (() => void)} [options.subscribeTextLength]
 */
function createSnowRenderer({
  canvas,
  overlay,
  getTextLength = () => 0,
  isDark = false,
  reducedMotion,
  subscribeTextLength,
} = {}) {
  if (!canvas || typeof canvas.getContext !== 'function') {
    throw new TypeError('createSnowRenderer: canvas is required');
  }
  if (!overlay) throw new TypeError('createSnowRenderer: overlay is required');

  let context = canvas.getContext('2d');
  if (!context) throw new Error('createSnowRenderer: 2D canvas context is unavailable');

  const simulation = createSnowSimulation();
  let palette = isDark ? SNOW_PALETTES.dark : SNOW_PALETTES.light;
  let previousLength = readTextLength(getTextLength);
  let lastPuffAt = 0;
  let lastWidth = -1;
  let disposed = false;
  let inView = true;
  let frameId = 0;
  let lastFrameTime = 0;
  let lastDrawTime = 0;

  const motion = createReducedMotionOption(reducedMotion, handleReducedMotionChange);

  function drawStatic() {
    simulation.stepAndDraw(context, 0, 0, palette);
  }

  function stopAnimation() {
    if (frameId !== 0) window.cancelAnimationFrame(frameId);
    frameId = 0;
    lastFrameTime = 0;
    lastDrawTime = 0;
  }

  function animate(timestamp) {
    frameId = 0;
    if (disposed || motion.value || document.hidden || !inView) return;

    const hasPuffs = simulation.hasActivePuffs();
    if (!hasPuffs && lastDrawTime > 0 && timestamp - lastDrawTime < SNOW_FRAME_INTERVAL) {
      frameId = window.requestAnimationFrame(animate);
      return;
    }

    const delta = lastFrameTime > 0
      ? Math.min(0.05, (timestamp - lastFrameTime) / 1000)
      : 0.016;
    lastFrameTime = timestamp;
    lastDrawTime = timestamp;
    simulation.stepAndDraw(context, timestamp / 1000, delta, palette);
    frameId = window.requestAnimationFrame(animate);
  }

  function startAnimation() {
    if (disposed || motion.value || document.hidden || !inView || frameId !== 0) return;
    lastFrameTime = 0;
    lastDrawTime = 0;
    frameId = window.requestAnimationFrame(animate);
  }

  function handleReducedMotionChange(value) {
    if (disposed) return;
    if (value) {
      stopAnimation();
      drawStatic();
    } else {
      startAnimation();
    }
  }

  function resize() {
    const nextWidth = overlay.getBoundingClientRect().width;
    if (nextWidth <= 0) return;

    if (nextWidth === lastWidth) {
      if (motion.value) drawStatic();
      else startAnimation();
      return;
    }

    lastWidth = nextWidth;
    const canvasWidth = nextWidth + 32;
    canvas.style.left = '-16px';
    canvas.style.top = '-101px';
    context = configureCanvas(canvas, canvasWidth, SNOW_CANVAS_HEIGHT) || context;
    simulation.resize(canvasWidth, SNOW_CANVAS_HEIGHT, {
      x: 11,
      y: 96,
      w: nextWidth + 10,
    });
    drawStatic();
    startAnimation();
  }

  function updateTextLength(nextLength) {
    if (nextLength === previousLength) return;

    if (!motion.value && !document.hidden && inView) {
      const now = performance.now();
      if (nextLength === 0 && previousLength >= 2) {
        simulation.puff(22, 0.04);
      } else if (nextLength > 0 && now - lastPuffAt > 90) {
        lastPuffAt = now;
        simulation.puff(5, 0.74);
      }
    }

    previousLength = nextLength;
    if (motion.value) drawStatic();
    else startAnimation();
  }

  function handleVisibilityChange() {
    if (document.hidden) stopAnimation();
    else startAnimation();
  }

  function handleIntersectionChange(entries) {
    const entry = entries[entries.length - 1];
    inView = entry ? entry.isIntersecting : true;
    if (inView) startAnimation();
    else stopAnimation();
  }

  const disconnectResize = observeResize(overlay, resize);
  const disconnectIntersection = observeIntersection(overlay, handleIntersectionChange);
  document.addEventListener('visibilitychange', handleVisibilityChange);
  resize();

  const unsubscribeText = subscribeToTextLength(subscribeTextLength, (length) => {
    if (disposed) return;
    const numericLength = Number(length);
    updateTextLength(Number.isFinite(numericLength) ? Math.max(0, numericLength) : 0);
  });

  return {
    resize,
    refresh() {
      if (!disposed) updateTextLength(readTextLength(getTextLength));
    },
    puff(count = 5, strength = 0.74) {
      if (disposed || motion.value || document.hidden || !inView) return false;
      const amount = Math.max(0, Math.floor(Number(count) || 0));
      const numericStrength = Number(strength);
      simulation.puff(amount, Number.isFinite(numericStrength) ? numericStrength : 0.74);
      startAnimation();
      return true;
    },
    setTheme(nextIsDark) {
      if (disposed) return;
      palette = nextIsDark ? SNOW_PALETTES.dark : SNOW_PALETTES.light;
      drawStatic();
    },
    setReducedMotion(value) {
      if (!disposed) motion.set(value);
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      unsubscribeText();
      stopAnimation();
      disconnectResize();
      disconnectIntersection();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      motion.destroy();
    },
  };
}


    const NS = 'composer-snow'
    const PACKAGE_NAME = 'dsh-composer-snow'
    const DEFAULTS = Object.freeze({
      seasonalOnly: true,
      conversationBackground: '#070708',
      navigationBackground: '#111114',
    })
    const EMPTY_SNAPSHOT = Object.freeze({ status: 'loading', value: undefined })
    const EMPTY_FORM = Object.freeze({
      subscribe: () => () => {},
      getSnapshot: () => EMPTY_SNAPSHOT,
    })

    function inSeason(date = new Date()) {
      const year = date.getFullYear()
      const month = date.getMonth()
      const day = date.getDate()
      return (year === 2026 && month === 11) || (year === 2027 && month === 0 && day === 1)
    }

    function safeColor(value, fallback) {
      return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback
    }

    function useConfigSnapshot(configForm) {
      const subscribe = React.useCallback(
        listener => configForm ? configForm.subscribe(listener) : () => {},
        [configForm],
      )
      const getSnapshot = React.useCallback(
        () => configForm ? configForm.getSnapshot() : EMPTY_SNAPSHOT,
        [configForm],
      )
      return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
    }

    function SeasonalComposer({ children, configForm }) {
      const frameRef = React.useRef(null)
      const snowOverlayRef = React.useRef(null)
      const frostCanvasRef = React.useRef(null)
      const snowCanvasRef = React.useRef(null)
      const [card, setCard] = React.useState(null)
      const [seasonActive, setSeasonActive] = React.useState(inSeason)
      const configState = useConfigSnapshot(configForm)
      const config = configState.value && typeof configState.value === 'object' ? configState.value : {}
      const seasonalOnly = config.seasonalOnly !== false
      const active = !seasonalOnly || seasonActive
      const conversationBackground = safeColor(config.conversationBackground, DEFAULTS.conversationBackground)
      const navigationBackground = safeColor(config.navigationBackground, DEFAULTS.navigationBackground)

      React.useEffect(() => {
        const updateSeason = () => setSeasonActive(inSeason())
        updateSeason()
        const timer = window.setInterval(updateSeason, 60 * 60 * 1000)
        return () => window.clearInterval(timer)
      }, [])

      React.useLayoutEffect(() => {
        const frame = frameRef.current
        if (frame === null) return
        let disposed = false
        let activeCard = null
        const updateCard = () => {
          if (disposed || (activeCard !== null && frame.contains(activeCard))) return
          const next = frame.querySelector('[data-composer-card]')
          if (next === activeCard) return
          activeCard = next
          setCard(next)
        }
        updateCard()
        if (typeof MutationObserver === 'undefined') return
        const observer = new MutationObserver(updateCard)
        observer.observe(frame, { childList: true, subtree: true })
        return () => {
          disposed = true
          observer.disconnect()
        }
      }, [])

      React.useEffect(() => {
        if (card === null || !active) return
        const frostCanvas = frostCanvasRef.current
        const snowCanvas = snowCanvasRef.current
        const snowOverlay = snowOverlayRef.current
        if (frostCanvas === null || snowCanvas === null || snowOverlay === null) return

        const previousIsolation = card.style.isolation
        card.style.isolation = 'isolate'

        const getTextLength = () => {
          const editable = card.querySelector('[data-composer-input], [contenteditable="true"]')
          return editable === null ? 0 : (editable.textContent ?? '').length
        }
        const isDark = () => document.body.hasAttribute('data-ds-dark-theme')
        const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')

        const frost = createFrostRenderer({
          canvas: frostCanvas,
          card,
          getTextLength,
          isDark: isDark(),
          reducedMotion: motionQuery.matches,
        })
        const snow = createSnowRenderer({
          canvas: snowCanvas,
          overlay: snowOverlay,
          getTextLength,
          isDark: isDark(),
          reducedMotion: motionQuery.matches,
        })

        let lastLength = getTextLength()
        const onTextChange = () => {
          const nextLength = getTextLength()
          if (nextLength === lastLength) return
          lastLength = nextLength
          frost.refresh()
          snow.refresh()
        }
        const textObserver = new MutationObserver(onTextChange)
        textObserver.observe(card, { childList: true, characterData: true, subtree: true })

        const themeObserver = new MutationObserver(() => {
          frost.setTheme(isDark())
          snow.setTheme(isDark())
        })
        themeObserver.observe(document.body, {
          attributes: true,
          attributeFilter: ['style', 'class', 'data-ds-dark-theme'],
        })
        themeObserver.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ['style', 'class', 'data-ds-theme-source'],
        })

        const onMotionChange = () => {
          frost.setReducedMotion(motionQuery.matches)
          snow.setReducedMotion(motionQuery.matches)
        }
        if (typeof motionQuery.addEventListener === 'function') {
          motionQuery.addEventListener('change', onMotionChange)
        } else {
          motionQuery.addListener(onMotionChange)
        }

        return () => {
          textObserver.disconnect()
          themeObserver.disconnect()
          if (typeof motionQuery.removeEventListener === 'function') {
            motionQuery.removeEventListener('change', onMotionChange)
          } else {
            motionQuery.removeListener(onMotionChange)
          }
          snow.destroy()
          frost.destroy()
          card.style.isolation = previousIsolation
        }
      }, [card, active])

      return h('div', { ref: frameRef, style: { display: 'contents' } }, children,
        card === null || !active ? null : ReactDOM.createPortal(h(React.Fragment, null,
          h('div', {
            'data-composer-frost-overlay': '',
            'aria-hidden': 'true',
            style: {
              position: 'absolute',
              inset: 0,
              zIndex: -1,
              overflow: 'hidden',
              borderRadius: 'inherit',
              pointerEvents: 'none',
            },
          }, h('canvas', {
            ref: frostCanvasRef,
            'aria-hidden': 'true',
            style: { position: 'absolute', left: 0, top: 0, display: 'block', pointerEvents: 'none' },
          })),
          h('div', {
            ref: snowOverlayRef,
            'data-composer-snow-overlay': '',
            style: { position: 'absolute', inset: 0, zIndex: 2, pointerEvents: 'none', contain: 'layout' },
          }, h('canvas', {
            ref: snowCanvasRef,
            'aria-hidden': 'true',
            style: { position: 'absolute', display: 'block', pointerEvents: 'none' },
          })),
          h('style', null, `
            body[data-ds-dark-theme] { --dsw-specific-sidebar-fill: ${navigationBackground} !important; }
            body[data-ds-dark-theme] header[data-window-drag]:has([data-conversation-header-leading]) { background: ${navigationBackground} !important; }
            body[data-ds-dark-theme] [data-conversation-content], body[data-ds-dark-theme] [data-composer-seat] { background: ${conversationBackground} !important; }
            body[data-ds-dark-theme] [data-composer-card] { background: #0b0b0e !important; outline: 1px solid rgba(245,250,255,0.55); outline-offset: -1px; }
          `),
        ), card),
      )
    }

    function ComposerSnowConfig({ view, form, configForm, t }) {
      const activeForm = configForm ?? form
      const injectedState = useConfigSnapshot(configForm)
      const state = configForm ? injectedState : form?.state
      const value = state?.value && typeof state.value === 'object' ? state.value : {}
      const [draft, setDraft] = React.useState(() => ({ ...DEFAULTS, ...value }))
      const [saveFailed, setSaveFailed] = React.useState(false)
      const timers = React.useRef(new Map())
      const mounted = React.useRef(true)

      React.useEffect(() => {
        mounted.current = true
        const pending = timers.current
        return () => {
          mounted.current = false
          for (const timer of pending.values()) window.clearTimeout(timer)
          pending.clear()
        }
      }, [activeForm])

      React.useEffect(() => {
        if (state?.status === 'ready') {
          setDraft({ ...DEFAULTS, ...value })
          setSaveFailed(false)
        }
      }, [state?.status])

      React.useEffect(() => {
        const refreshFromHost = () => {
          if (state?.status === 'ready') setDraft({ ...DEFAULTS, ...value })
        }
        window.addEventListener('focus', refreshFromHost)
        return () => window.removeEventListener('focus', refreshFromHost)
      }, [state?.status, state?.revision])

      if (view !== 'page' || activeForm === undefined || state?.status !== 'ready') return null

      const disabled = !state.writable
      const persist = (field, nextValue) => {
        setSaveFailed(false)
        void activeForm.mutate([{ op: 'set', path: [field], value: nextValue }])
          .then(ok => { if (mounted.current) setSaveFailed(!ok) })
          .catch(() => { if (mounted.current) setSaveFailed(true) })
      }
      const update = (field, nextValue, debounce = false) => {
        setDraft(current => ({ ...current, [field]: nextValue }))
        const pending = timers.current.get(field)
        if (pending !== undefined) window.clearTimeout(pending)
        if (debounce) {
          const timer = window.setTimeout(() => {
            timers.current.delete(field)
            persist(field, nextValue)
          }, 250)
          timers.current.set(field, timer)
        } else {
          timers.current.delete(field)
          persist(field, nextValue)
        }
      }
      const rowStyle = {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 16,
        minHeight: 34,
      }
      const labelStyle = {
        color: 'var(--dsw-alias-label-secondary)',
        fontSize: 13,
        lineHeight: '20px',
      }
      const colorControlStyle = {
        display: 'flex',
        alignItems: 'center',
        gap: 8,
      }
      const colorInputStyle = {
        width: 34,
        height: 26,
        padding: 2,
        border: '1px solid var(--dsw-alias-border-l2)',
        borderRadius: 'var(--dsw-radius-sm)',
        background: 'transparent',
        cursor: disabled ? 'default' : 'pointer',
      }
      const hexStyle = {
        minWidth: 66,
        color: 'var(--dsw-alias-label-tertiary)',
        font: '12px/20px var(--dsw-font-family-mono, monospace)',
        textAlign: 'right',
      }

      return h('div', {
        style: {
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          padding: '8px 0 12px',
        },
      },
        h('label', { style: rowStyle },
          h('span', { style: labelStyle }, t('seasonalOnly')),
          h('input', {
            type: 'checkbox',
            checked: draft.seasonalOnly !== false,
            disabled,
            onChange: event => update('seasonalOnly', event.target.checked),
            style: {
              width: 16,
              height: 16,
              margin: 0,
              accentColor: 'var(--dsw-alias-state-business-primary)',
              cursor: disabled ? 'default' : 'pointer',
            },
          }),
        ),
        h('label', { style: rowStyle },
          h('span', { style: labelStyle }, t('conversationBackground')),
          h('span', { style: colorControlStyle },
            h('input', {
              type: 'color',
              value: safeColor(draft.conversationBackground, DEFAULTS.conversationBackground),
              disabled,
              onChange: event => update('conversationBackground', event.target.value, true),
              style: colorInputStyle,
              'aria-label': t('conversationBackground'),
            }),
            h('span', { style: hexStyle }, safeColor(draft.conversationBackground, DEFAULTS.conversationBackground)),
          ),
        ),
        h('label', { style: rowStyle },
          h('span', { style: labelStyle }, t('navigationBackground')),
          h('span', { style: colorControlStyle },
            h('input', {
              type: 'color',
              value: safeColor(draft.navigationBackground, DEFAULTS.navigationBackground),
              disabled,
              onChange: event => update('navigationBackground', event.target.value, true),
              style: colorInputStyle,
              'aria-label': t('navigationBackground'),
            }),
            h('span', { style: hexStyle }, safeColor(draft.navigationBackground, DEFAULTS.navigationBackground)),
          ),
        ),
        h('div', {
          role: 'status',
          'aria-live': 'polite',
          style: {
            color: saveFailed ? 'var(--dsw-alias-state-error, #de5555)' : 'var(--dsw-alias-label-tertiary)',
            fontSize: 11,
            lineHeight: '16px',
          },
        }, t(saveFailed ? 'saveFailed' : 'autoSave')),
      )
    }

    function ComposerSnowDetailStyle({ subject }) {
      if (subject?.kind !== 'bundle' || subject.pkg.name !== PACKAGE_NAME) return null
      return h('style', null, `[data-plugin-detail=${JSON.stringify(PACKAGE_NAME)}] [data-plugin-rows] { display: none !important; }`)
    }

    return {
      inject: ['slots', 'locale', 'configForms'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, {
          en: {
            seasonalOnly: 'Seasonal window only',
            settings: 'Settings',
            conversationBackground: 'Conversation background',
            navigationBackground: 'Sidebar and top bar',
            autoSave: 'Changes save automatically',
            saveFailed: 'Could not save. Please try again.',
          },
          zh: {
            seasonalOnly: '仅在季节窗口启用',
            settings: '设置',
            conversationBackground: '对话区域背景',
            navigationBackground: '侧栏与顶栏',
            autoSave: '修改后自动保存',
            saveFailed: '保存失败，请重试。',
          },
        }), 'composer-snow: locale')
        ctx.slots.inject('plugins.detail.section', () => ctx.slots.register({
          name: 'plugins.detail.section',
          id: 'composer-snow-detail-style',
          order: 100,
        }, ComposerSnowDetailStyle))
        ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
          name: 'plugins.bundle.config',
          key: PACKAGE_NAME,
          locale: NS,
          inject: () => ({ configForm: ctx.configForms.get('composer-snow') }),
        }, ComposerSnowConfig))
        ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
          name: 'plugins.row.config',
          key: `${PACKAGE_NAME}#composer-snow`,
          locale: NS,
        }, ComposerSnowConfig))
        ctx.slots.inject('conversation.hero.frame', () => ctx.slots.register({
          name: 'conversation.hero.frame',
          id: 'composer-snow',
          order: 50,
          inject: () => ({ configForm: ctx.configForms.get('composer-snow') }),
        }, SeasonalComposer))
      },
    }
  },
})
