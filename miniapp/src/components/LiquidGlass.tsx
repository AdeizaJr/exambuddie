import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import {
  bakeLiquidGlassMaps,
  supportsSvgBackdropFilter,
  type BakedGlassMaps,
} from '../lib/liquidGlass';

export interface LiquidGlassProps {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  /** Corner radius in px (use 999 for a full pill). */
  radius?: number;
  /** Bevel width in px where refraction occurs. */
  depth?: number;
  /** Backdrop blur amount in px. */
  frost?: number;
  /** Refraction displacement strength in px (Chromium SVG filter). */
  refraction?: number;
  /** Light source angle in degrees. */
  lightAngle?: number;
}

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia(query).matches : false,
  );

  useEffect(() => {
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange();
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [query]);

  return matches;
}

export default function LiquidGlass({
  children,
  className = '',
  style,
  radius = 999,
  depth = 16,
  frost = 8,
  refraction = 24,
  lightAngle = -45,
}: LiquidGlassProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const rawId = useId();
  const filterId = `lg-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const reducedTransparency = useMediaQuery('(prefers-reduced-transparency: reduce)');
  const svgSupported = useMemo(() => supportsSvgBackdropFilter(), []);

  const [size, setSize] = useState<{ width: number; height: number }>({
    width: 0,
    height: 0,
  });

  useEffect(() => {
    const el = containerRef.current;
    if (!el || reducedTransparency) return;

    let rafId = 0;
    const measure = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        const rect = el.getBoundingClientRect();
        const w = Math.round(rect.width);
        const h = Math.round(rect.height);
        setSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
      });
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [reducedTransparency]);

  const maps: BakedGlassMaps | null = useMemo(() => {
    if (reducedTransparency || size.width < 4 || size.height < 4) return null;
    return bakeLiquidGlassMaps({
      width: size.width,
      height: size.height,
      radius,
      depth,
      lightAngle,
    });
  }, [reducedTransparency, size.width, size.height, radius, depth, lightAngle]);

  const backdropValue = reducedTransparency
    ? 'none'
    : svgSupported && maps
      ? `url(#${filterId}) blur(${frost}px) saturate(165%)`
      : `blur(${Math.max(12, frost * 2)}px) saturate(180%)`;

  return (
    <div
      ref={containerRef}
      className={`liquid-glass-surface relative overflow-hidden ${className}`}
      style={{
        backdropFilter: backdropValue,
        WebkitBackdropFilter: backdropValue,
        ...style,
      }}
    >
      {svgSupported && maps && !reducedTransparency && (
        <svg
          width="0"
          height="0"
          aria-hidden="true"
          className="pointer-events-none absolute h-0 w-0"
        >
          <defs>
            <filter
              id={filterId}
              x="0%"
              y="0%"
              width="100%"
              height="100%"
              colorInterpolationFilters="sRGB"
            >
              <feImage
                href={maps.displacementUrl}
                x="0"
                y="0"
                width={size.width}
                height={size.height}
                preserveAspectRatio="none"
                result="dispMap"
              />
              <feDisplacementMap
                in="SourceGraphic"
                in2="dispMap"
                scale={refraction}
                xChannelSelector="R"
                yChannelSelector="G"
              />
            </filter>
          </defs>
        </svg>
      )}

      {maps && !reducedTransparency && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage: `url(${maps.specularUrl})`,
            backgroundSize: '100% 100%',
            backgroundRepeat: 'no-repeat',
          }}
        />
      )}

      <div className="relative z-10 flex w-full items-center">{children}</div>
    </div>
  );
}
