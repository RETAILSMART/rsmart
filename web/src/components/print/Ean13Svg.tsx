/** Mã vạch EAN-13 dạng SVG (in tem): vạch liền khối, vạch bảo vệ dài hơn, chữ số bên dưới; co giãn theo chiều rộng. */
import { EAN13_QUIET, ean13Modules, isGuardModule } from '../../domain/ean13.ts'

export function Ean13Svg({ code, heightMm, widthMm }: { code: string; heightMm: number; widthMm: number }) {
  const m = ean13Modules(code)
  const total = EAN13_QUIET.trai + m.length + EAN13_QUIET.phai
  // Chữ số cao ~2 mm trên tem 11 mm: thu ngân gõ tay được khi máy quét không đọc
  const barH = 46
  const guardH = 51
  const textY = 65
  const rects: Array<{ x: number; w: number; guard: boolean }> = []
  for (let i = 0; i < m.length; i++) {
    if (m[i] !== '1') continue
    const last = rects.at(-1)
    const x = EAN13_QUIET.trai + i
    if (last && last.x + last.w === x && last.guard === isGuardModule(i)) last.w++
    else rects.push({ x, w: 1, guard: isGuardModule(i) })
  }
  // Mỗi nhóm 6 số nằm gọn trong 42 mô-đun của nhóm đó (như mã in trên bao bì), không dính nhau ở vạch giữa
  const digit = (s: string, x: number, anchor: 'start' | 'middle' | 'end' = 'middle', fit?: number) => (
    <text
      x={x}
      y={textY}
      fontSize={14}
      fontFamily="monospace"
      textAnchor={anchor}
      {...(fit ? { textLength: fit, lengthAdjust: 'spacingAndGlyphs' } : {})}
    >
      {s}
    </text>
  )
  return (
    <svg
      viewBox={`0 0 ${total} ${textY + 2}`}
      width={`${widthMm}mm`}
      height={`${heightMm}mm`}
      preserveAspectRatio="none"
      shapeRendering="crispEdges"
      role="img"
      aria-label={`Mã vạch ${code}`}
    >
      <rect x={0} y={0} width={total} height={textY + 2} fill="#fff" />
      {rects.map((r) => (
        <rect key={r.x} x={r.x} y={0} width={r.w} height={r.guard ? guardH : barH} fill="#000" />
      ))}
      {digit(code[0] as string, EAN13_QUIET.trai - 2, 'end')}
      {digit(code.slice(1, 7), EAN13_QUIET.trai + 3 + 21, 'middle', 38)}
      {digit(code.slice(7), EAN13_QUIET.trai + 50 + 21, 'middle', 38)}
    </svg>
  )
}
