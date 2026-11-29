import qrcode from "qrcode-generator";
import { useMemo } from "react";

/**
 * A QR code for a link, drawn as one SVG path. Used to hand the homeowner's link to a phone without sending a
 * message: the person scans it from the consultant's screen.
 */
export function QrCode({ value, label, className = "size-44" }: { value: string; label: string; className?: string }) {
  const { size, path } = useMemo(() => {
    const code = qrcode(0, "M");
    code.addData(value);
    code.make();
    const count = code.getModuleCount();
    let d = "";
    for (let row = 0; row < count; row += 1) {
      for (let column = 0; column < count; column += 1) {
        if (code.isDark(row, column)) d += `M${column} ${row}h1v1h-1z`;
      }
    }
    return { size: count, path: d };
  }, [value]);
  // Four modules of white around the code: scanners need the quiet zone, also on a dark page.
  return (
    <svg role="img" aria-label={label} viewBox={`-4 -4 ${size + 8} ${size + 8}`} shapeRendering="crispEdges" className={`${className} rounded-lg bg-white`}>
      <path d={path} fill="#000" />
    </svg>
  );
}
