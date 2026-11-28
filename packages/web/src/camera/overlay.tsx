/**
 * The outline drawn over the live video, one simple shape per target type. Everything outside the outline is
 * dimmed a little, so the consultant sees at a glance where the target belongs.
 * The drawing space is 100 wide and 160 tall and is fitted into the screen without distortion.
 */
import type { OverlayShape } from "@onsite/shared";
import type { ReactNode } from "react";

type ShapeDrawing = {
  /** Closed outline, also the hole in the dimmed area. */
  outline: string;
  /** True when only the corners of the outline are drawn (wide shots with no fixed form). */
  cornersOnly?: boolean;
  /** Thin extra lines that make the shape recognisable. */
  details?: ReactNode;
  label: string;
};

function roundedRect(x: number, y: number, w: number, h: number, r: number): string {
  return `M${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h - r}Q${x + w} ${y + h} ${x + w - r} ${y + h}H${x + r}Q${x} ${y + h} ${x} ${y + h - r}V${y + r}Q${x} ${y} ${x + r} ${y}Z`;
}

function corners(x: number, y: number, w: number, h: number, len = 9): string {
  const r = x + w;
  const b = y + h;
  return `M${x} ${y + len}V${y}H${x + len}M${r - len} ${y}H${r}V${y + len}M${r} ${b - len}V${b}H${r - len}M${x + len} ${b}H${x}V${b - len}`;
}

const SHAPES: Record<OverlayShape, ShapeDrawing> = {
  cabinet: {
    label: "Fit the whole open cabinet in the outline",
    outline: roundedRect(14, 20, 72, 108, 2),
    details: (
      <>
        <path d="M14 56H86M14 92H86" />
        <rect x="22" y="28" width="16" height="20" rx="1" />
        <rect x="42" y="28" width="16" height="20" rx="1" />
      </>
    ),
  },
  meter_display: {
    label: "Fill the outline with the meter, numbers readable",
    outline: roundedRect(12, 46, 76, 54, 4),
    details: (
      <>
        <rect x="24" y="56" width="52" height="15" rx="1.5" />
        <path d="M24 82H52M24 88H44" />
      </>
    ),
  },
  service_box: {
    label: "Fit the whole connection box in the outline",
    outline: roundedRect(24, 38, 52, 66, 3),
    details: <path d="M38 104V116M50 104V116M62 104V116M24 58H76" />,
  },
  nameplate: {
    label: "Fill the outline with the nameplate, text readable",
    outline: roundedRect(8, 50, 84, 46, 2),
    details: (
      <>
        <circle cx="13" cy="55" r="1.2" />
        <circle cx="87" cy="55" r="1.2" />
        <circle cx="13" cy="91" r="1.2" />
        <circle cx="87" cy="91" r="1.2" />
        <path d="M20 64H64M20 73H80M20 82H56" />
      </>
    ),
  },
  roof_tile: {
    label: "One tile, close up, inside the outline",
    outline: "M22 40H78V100Q64 112 50 100Q36 88 22 100Z",
    details: <path d="M22 52H78" />,
  },
  wall_area: {
    label: "Show the whole area with some surroundings",
    outline: roundedRect(6, 14, 88, 118, 0),
    cornersOnly: true,
    details: <path d={corners(6, 14, 88, 118, 12)} />,
  },
  frame: {
    label: "Fit the subject inside the frame",
    outline: roundedRect(10, 24, 80, 98, 0),
    cornersOnly: true,
    details: <path d={corners(10, 24, 80, 98)} />,
  },
};

export function overlayLabel(shape: OverlayShape): string {
  return SHAPES[shape].label;
}

export function CameraOverlay({ shape, ok }: { shape: OverlayShape; ok: boolean }) {
  const drawing = SHAPES[shape];
  const color = ok ? "#34d399" : "#ffffff";
  return (
    <svg
      data-testid="camera-overlay"
      data-shape={shape}
      className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
      viewBox="0 0 100 160"
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
    >
      <path d={`M-1000 -1000H1100V1160H-1000Z ${drawing.outline}`} fill="rgba(0,0,0,0.38)" fillRule="evenodd" />
      <g fill="none" stroke={color} strokeLinecap="round" strokeLinejoin="round" style={{ transition: "stroke 150ms" }}>
        {!drawing.cornersOnly && <path d={drawing.outline} strokeWidth="3" vectorEffect="non-scaling-stroke" />}
        {/* Stroke widths and dashes are in screen pixels, whatever the size of the drawing. */}
        <g
          className="[&>*]:[vector-effect:non-scaling-stroke]"
          strokeWidth={drawing.cornersOnly ? 4 : 1.5}
          strokeDasharray={drawing.cornersOnly ? undefined : "6 6"}
          opacity={drawing.cornersOnly ? 1 : 0.6}
        >
          {drawing.details}
        </g>
      </g>
    </svg>
  );
}
