// Icons for inventory items, as SVG markup (64x64 view box) so they stay crisp
// at any size and need no image files. Colors follow the shells on the beach.

function ribs(count: number, hinge: [number, number], radius: number, from: number, to: number): string {
  const [hx, hy] = hinge;
  let lines = "";
  for (let i = 0; i < count; i++) {
    const angle = from + ((to - from) * (i + 0.5)) / count;
    const x = hx + Math.cos(angle) * radius;
    const y = hy - Math.sin(angle) * radius;
    lines += `<line x1="${hx}" y1="${hy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"/>`;
  }
  return lines;
}

const ICONS: Record<string, string> = {
  cockle: `
    <clipPath id="cockle-outline"><path d="M32 55 C12 52 5 30 16 15 C24 5 40 5 48 15 C59 30 52 52 32 55 Z"/></clipPath>
    <path d="M32 55 C12 52 5 30 16 15 C24 5 40 5 48 15 C59 30 52 52 32 55 Z" fill="#f2a65a"/>
    <g stroke="#c4622d" stroke-width="1.6" opacity="0.8" clip-path="url(#cockle-outline)">${ribs(9, [32, 53], 50, 0.35, Math.PI - 0.35)}</g>
    <path d="M32 55 C12 52 5 30 16 15 C24 5 40 5 48 15 C59 30 52 52 32 55 Z" fill="none" stroke="#b3561f" stroke-width="2.5"/>
    <ellipse cx="32" cy="51" rx="6" ry="4" fill="#c4622d"/>`,
  clam: `
    <ellipse cx="32" cy="33" rx="25" ry="19" fill="#d9d2e3" stroke="#6f6190" stroke-width="2.5"/>
    <g fill="none" stroke="#8a7aa6" stroke-width="1.6" opacity="0.8">
      <ellipse cx="32" cy="38" rx="19" ry="13"/><ellipse cx="32" cy="42" rx="12" ry="8"/><ellipse cx="32" cy="45" rx="6" ry="4"/>
    </g>
    <path d="M26 17 Q32 10 38 17" fill="#8a7aa6"/>`,
  scallop: `
    <path d="M22 52 L42 52 L45 59 L19 59 Z" fill="#f2c4c4" stroke="#b3566a" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="M32 54 L9 22 Q32 -2 55 22 Z" fill="#f4b6a5" stroke="#b3566a" stroke-width="2.5" stroke-linejoin="round"/>
    <g stroke="#c97a86" stroke-width="2">${ribs(8, [32, 54], 40, 0.95, Math.PI - 0.95)}</g>`,
  mussel: `
    <path d="M13 52 C6 42 28 8 50 9 C59 10 58 22 47 32 C36 43 22 58 13 52 Z" fill="#2a3448" stroke="#151b28" stroke-width="2.5"/>
    <path d="M18 46 C20 36 34 18 48 15" fill="none" stroke="#5a7099" stroke-width="2.5" stroke-linecap="round"/>
    <path d="M24 46 C30 40 40 30 50 20" fill="none" stroke="#3b4a69" stroke-width="1.6" stroke-linecap="round"/>`,
};

/** SVG markup for an item's icon, or a plain bubble for items without one. */
export function itemIcon(id: string): string {
  const body = ICONS[id] ?? `<circle cx="32" cy="32" r="20" fill="#e7d8b8" stroke="#a88f64" stroke-width="2.5"/>`;
  return `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${body}</svg>`;
}
