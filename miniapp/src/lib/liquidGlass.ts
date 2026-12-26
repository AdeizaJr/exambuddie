/**
 * Canvas-baked Liquid Glass refraction & specular highlight generator.
 *
 * Computes a rounded-rectangle signed-distance bevel to produce:
 * 1. A displacement map (R = X, G = Y, 128 = neutral) for SVG <feDisplacementMap>.
 * 2. A directional specular rim-light overlay for glossy glass edges.
 */

export interface GlassMapOptions {
  width: number;
  height: number;
  /** Corner radius in px (clamped to min(width, height) / 2). */
  radius?: number;
  /** Bevel thickness in px where optical refraction occurs. */
  depth?: number;
  /** Light source angle in degrees (default -45 = top-left). */
  lightAngle?: number;
}

export interface BakedGlassMaps {
  displacementUrl: string;
  specularUrl: string;
}

const mapCache = new Map<string, BakedGlassMaps>();
const MAX_CACHE_ENTRIES = 24;

/** Signed distance to a rounded rectangle centered at (0, 0). Negative inside. */
function sdRoundedRect(
  px: number,
  py: number,
  halfW: number,
  halfH: number,
  r: number,
): number {
  const qx = Math.abs(px) - (halfW - r);
  const qy = Math.abs(py) - (halfH - r);
  const outX = Math.max(qx, 0);
  const outY = Math.max(qy, 0);
  return Math.hypot(outX, outY) + Math.min(Math.max(qx, qy), 0) - r;
}

/**
 * Generates and caches PNG data URLs for the displacement and specular maps
 * matching the element's exact dimensions.
 */
export function bakeLiquidGlassMaps({
  width,
  height,
  radius = 999,
  depth = 16,
  lightAngle = -45,
}: GlassMapOptions): BakedGlassMaps | null {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const r = Math.min(radius, Math.min(w, h) / 2);
  const d = Math.max(2, Math.min(depth, Math.min(w, h) / 2));

  const key = `${w}x${h}:${r.toFixed(1)}:${d.toFixed(1)}:${lightAngle}`;
  const cached = mapCache.get(key);
  if (cached) return cached;

  if (typeof document === 'undefined') return null;

  const dispCanvas = document.createElement('canvas');
  dispCanvas.width = w;
  dispCanvas.height = h;
  const dispCtx = dispCanvas.getContext('2d');

  const specCanvas = document.createElement('canvas');
  specCanvas.width = w;
  specCanvas.height = h;
  const specCtx = specCanvas.getContext('2d');

  if (!dispCtx || !specCtx) return null;

  const dispImg = dispCtx.createImageData(w, h);
  const specImg = specCtx.createImageData(w, h);
  const dispData = dispImg.data;
  const specData = specImg.data;

  const halfW = w / 2;
  const halfH = h / 2;
  const rad = (lightAngle * Math.PI) / 180;
  const lx = Math.cos(rad);
  const ly = Math.sin(rad);

  for (let y = 0; y < h; y++) {
    const py = y + 0.5 - halfH;
    for (let x = 0; x < w; x++) {
      const px = x + 0.5 - halfW;
      const idx = (y * w + x) * 4;

      const dist = sdRoundedRect(px, py, halfW, halfH, r);

      // Default neutral displacement (128, 128) & transparent specular
      let dx = 0;
      let dy = 0;
      let specR = 255;
      let specG = 255;
      let specB = 255;
      let specA = 0;

      if (dist < 0 && dist > -d) {
        // Normalized bevel progress: 0 at outer edge -> 1 at flat interior
        const t = -dist / d;
        // Smooth convex lens slope (strongest bend near the outer rim)
        const slope = Math.cos((t * Math.PI) / 2);

        // Compute SDF gradient via central differences
        const eps = 0.75;
        const gx =
          sdRoundedRect(px + eps, py, halfW, halfH, r) -
          sdRoundedRect(px - eps, py, halfW, halfH, r);
        const gy =
          sdRoundedRect(px, py + eps, halfW, halfH, r) -
          sdRoundedRect(px, py - eps, halfW, halfH, r);
        const gLen = Math.hypot(gx, gy) || 1;
        const nx = gx / gLen;
        const ny = gy / gLen;

        // Bend rays outward along the curved bevel normal
        dx = nx * slope;
        dy = ny * slope;

        // Directional specular rim highlight + subtle opposite bounce light
        const dot = nx * lx + ny * ly;
        const rimSharp = Math.pow(Math.max(0, 1 - t * 2.2), 1.6);
        const primaryHighlight = Math.max(0, dot) * rimSharp * 0.72;
        const bounceHighlight = Math.max(0, -dot) * rimSharp * 0.24;
        const edgeSheen = Math.pow(Math.max(0, 1 - t * 4.5), 2) * 0.35;

        const alpha = Math.min(1, primaryHighlight + bounceHighlight + edgeSheen);
        specA = Math.round(alpha * 255);
      } else if (dist >= 0) {
        // Outside rounded rect
        specR = 0;
        specG = 0;
        specB = 0;
        specA = 0;
      }

      dispData[idx] = Math.round(128 + dx * 127);
      dispData[idx + 1] = Math.round(128 + dy * 127);
      dispData[idx + 2] = 128;
      dispData[idx + 3] = 255;

      specData[idx] = specR;
      specData[idx + 1] = specG;
      specData[idx + 2] = specB;
      specData[idx + 3] = specA;
    }
  }

  dispCtx.putImageData(dispImg, 0, 0);
  specCtx.putImageData(specImg, 0, 0);

  const result: BakedGlassMaps = {
    displacementUrl: dispCanvas.toDataURL('image/png'),
    specularUrl: specCanvas.toDataURL('image/png'),
  };

  if (mapCache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = mapCache.keys().next().value;
    if (firstKey !== undefined) mapCache.delete(firstKey);
  }
  mapCache.set(key, result);

  return result;
}

/**
 * Checks whether the current browser supports SVG filter references in `backdrop-filter`
 * (true in Chromium/Blink; false in Safari/WebKit and Firefox).
 */
export function supportsSvgBackdropFilter(): boolean {
  if (typeof window === 'undefined' || typeof CSS === 'undefined') return false;
  const ua = navigator.userAgent;
  const isSafari = /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|Edg|Android/i.test(ua);
  const isFirefox = /Firefox|FxiOS/i.test(ua);
  if (isSafari || isFirefox) return false;

  return (
    CSS.supports('backdrop-filter', 'url(#liquid-glass-test)') ||
    CSS.supports('-webkit-backdrop-filter', 'url(#liquid-glass-test)')
  );
}
