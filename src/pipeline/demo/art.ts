import 'server-only';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import sharp from 'sharp';

import { IMAGE_SIZES } from '@/core/storage/images';
import { storage } from '@/core/storage';
import type { Art } from './data';

/**
 * Pictures for the fictional demo menu. Each dish has an openly licensed photo (credits in photos/credits.json and on
 * /credits, D-56); the drawings below remain for any dish without one. Crockery in the drawings is Multani blue pottery.
 */
function shade(hex: string, t: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.round(t < 0 ? c * (1 + t) : c + (255 - c) * t);
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => f(c).toString(16).padStart(2, '0')).join('')}`;
}

function hue(hex: string): { h: number; s: number } {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => c / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (!d) return { h: 35, s: 0 };
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  const l = (max + min) / 2;
  return { h: (h * 60 + 360) % 360, s: d / (1 - Math.abs(2 * l - 1)) };
}

/** Same dish, same drawing: a small seeded generator instead of Math.random. */
function seeded(key: string) {
  let s = 2166136261;
  for (const c of key) s = Math.imul(s ^ c.charCodeAt(0), 16777619);
  return (min: number, max: number): number => {
    s = Math.imul(s ^ (s >>> 15), 2246822507) ^ Math.imul(s ^ (s >>> 13), 3266489909);
    return min + ((s >>> 0) / 4294967295) * (max - min);
  };
}
type Rand = ReturnType<typeof seeded>;

const BLUE = '#1f58b8';
const TURQ = '#17a79c';
const times = (n: number, f: (i: number) => string): string => Array.from({ length: n }, (_, i) => f(i)).join('');
const shadow = (cx: number, cy: number, rx: number, ry: number, o = 0.34) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#1a0d05" opacity="${o}" filter="url(#blur)"/>`;
const leaf = (x: number, y: number, r: number, size = 1, c = '#3f9a3d') => `<g transform="translate(${x} ${y}) rotate(${r}) scale(${size})"><path d="M0 0q10-18 28-14q4 18-14 24q-10 2-14-10z" fill="${c}"/><path d="M2 2q10-6 22-12" stroke="${shade(c, -0.35)}" stroke-width="1.6" fill="none"/></g>`;
const steam = (x: number, y: number) => `<g fill="none" stroke="#fff" stroke-width="15" stroke-linecap="round" opacity=".62" filter="url(#soft)"><path d="M${x - 58} ${y}q-30-36 0-72t4-70"/><path d="M${x} ${y - 8}q-30-36 0-76t4-74"/><path d="M${x + 58} ${y}q-30-36 0-72t4-70"/></g>`;

/** A pottery plate from above: rim pattern in blue, food in the middle. */
function plateBase(r: Rand): string {
  const petals = times(28, (i) => `<path d="M0-224q8 14 0 26q-8-12 0-26z" fill="${i % 2 ? BLUE : TURQ}" transform="rotate(${(i * 360) / 28})"/>`);
  return `${shadow(312, 352, 238, 226, 0.4)}<circle cx="300" cy="310" r="242" fill="url(#plate)"/><circle cx="300" cy="310" r="242" fill="none" stroke="${BLUE}" stroke-width="6"/><g transform="translate(300 310) rotate(${r(0, 12).toFixed(1)})">${petals}</g><circle cx="300" cy="310" r="186" fill="#e4ecea"/><circle cx="300" cy="306" r="182" fill="#fff"/>`;
}
function blob(cx: number, cy: number, rad: number, r: Rand, wobble = 0.1): string {
  const pts = Array.from({ length: 12 }, (_, i) => {
    const a = (i / 12) * Math.PI * 2;
    const k = rad * (1 + r(-wobble, wobble));
    return [cx + Math.cos(a) * k, cy + Math.sin(a) * k];
  });
  let d = '';
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % 12];
    const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    d += i === 0 ? `M${m[0].toFixed(0)} ${m[1].toFixed(0)}` : '';
    const n = pts[(i + 2) % 12];
    const e = [(q[0] + n[0]) / 2, (q[1] + n[1]) / 2];
    d += `Q${q[0].toFixed(0)} ${q[1].toFixed(0)} ${e[0].toFixed(0)} ${e[1].toFixed(0)}`;
  });
  return d + 'z';
}
const ring = (r: Rand, min: number, max: number) => {
  const a = r(0, Math.PI * 2);
  const d = Math.sqrt(r(min * min, max * max));
  return [300 + Math.cos(a) * d, 310 + Math.sin(a) * d] as const;
};
const greens = (r: Rand, n: number, reach: number) => times(n, () => { const [x, y] = ring(r, 10, reach); return leaf(x, y, r(0, 360), r(0.7, 1.2), r(0, 1) > 0.5 ? '#3f9a3d' : '#66b545'); });
const chunk = (x: number, y: number, w: number, c: string, rot: number) => `<g transform="translate(${x.toFixed(0)} ${y.toFixed(0)}) rotate(${rot.toFixed(0)})"><ellipse cx="3" cy="9" rx="${w}" ry="${w * 0.72}" fill="#000" opacity=".22"/><ellipse rx="${w}" ry="${w * 0.74}" fill="${c}"/><ellipse cx="${-w * 0.28}" cy="${-w * 0.28}" rx="${w * 0.46}" ry="${w * 0.24}" fill="#fff" opacity=".28"/></g>`;

const RICE = new Set(['biryani']);
const PASTA = new Set(['alfredo', 'arrabbiata', 'tikka-pasta', 'mac']);
const KABAB = new Set(['tikka']);
const COLD = new Set(['kheer', 'ice-cream', 'falooda']);
const SWEET = new Set(['kheer', 'ice-cream', 'gulab-jamun', 'gajar']);
const nuts = (x: number, y: number, r: Rand) => `<ellipse cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" rx="${r(7, 12).toFixed(0)}" ry="${r(4, 6).toFixed(0)}" fill="${['#a9c94f', '#86ab3c', '#f3dfb0'][Math.floor(r(0, 3))]}" transform="rotate(${r(0, 180).toFixed(0)} ${x.toFixed(0)} ${y.toFixed(0)})"/>`;

const shapes: Record<Art, (c: string, r: Rand, key: string) => string> = {
  cup: (c) =>
    `${shadow(306, 470, 210, 40)}<ellipse cx="300" cy="452" rx="212" ry="46" fill="url(#plate)"/><ellipse cx="300" cy="446" rx="206" ry="42" fill="none" stroke="${BLUE}" stroke-width="5" stroke-dasharray="14 9"/><ellipse cx="300" cy="440" rx="120" ry="22" fill="#cfdad7"/>
    <path d="M420 272q92-12 84 62t-114 74" fill="none" stroke="#dfe8e5" stroke-width="30" stroke-linecap="round"/><path d="M420 268q92-12 84 62t-114 74" fill="none" stroke="#fff" stroke-width="20" stroke-linecap="round"/>
    <path d="M160 236h280l-26 160q-10 52-70 52h-88q-60 0-70-52z" fill="url(#china)"/><path d="M167 282h266l-10 58H177z" fill="${BLUE}" opacity=".92"/>${times(9, (i) => `<path d="M${187 + i * 28.5} 284l12 27-12 27-12-27z" fill="${i % 2 ? '#ffc94d' : '#bfeee6'}"/>`)}
    <ellipse cx="300" cy="236" rx="141" ry="38" fill="#fff"/><ellipse cx="300" cy="238" rx="128" ry="31" fill="${shade(c, -0.35)}"/><ellipse cx="300" cy="241" rx="125" ry="28" fill="url(#liquid)"/><path d="M214 240q44-22 86-2t86-4" fill="none" stroke="${shade(c, 0.5)}" stroke-width="8" stroke-linecap="round" opacity=".85"/><path d="M250 256q40 8 84-2" fill="none" stroke="${shade(c, 0.35)}" stroke-width="5" stroke-linecap="round" opacity=".7"/>
    <path d="M186 300q4 80 24 118" stroke="#fff" stroke-width="10" opacity=".5" fill="none" stroke-linecap="round"/>${steam(300, 186)}`,
  glass: (c, r) =>
    `${shadow(306, 528, 120, 24)}<path d="M344 66l-42 170" stroke="#fff" stroke-width="22" stroke-linecap="round"/><path d="M344 66l-42 170" stroke="${BLUE}" stroke-width="22" stroke-linecap="round" stroke-dasharray="18 18"/>
    <path d="M182 136h236l-34 356q-4 34-36 34h-96q-32 0-36-34z" fill="#fff" opacity=".42"/><path d="M193 196h214l-28 290q-3 26-28 26h-102q-25 0-28-26z" fill="url(#liquid)"/>
    <ellipse cx="300" cy="196" rx="107" ry="24" fill="${shade(c, 0.45)}"/>${times(3, (i) => `<rect x="${226 + i * 52}" y="${178 + (i % 2) * 14}" width="46" height="44" rx="9" fill="#fff" opacity=".55" transform="rotate(${r(-22, 22).toFixed(0)} ${250 + i * 52} 200)"/>`)}
    ${times(16, () => `<circle cx="${r(220, 380).toFixed(0)}" cy="${r(250, 490).toFixed(0)}" r="${r(3, 10).toFixed(1)}" fill="#fff" opacity="${r(0.25, 0.6).toFixed(2)}"/>`)}<path d="M212 220l26 260" stroke="#fff" stroke-width="16" opacity=".5" stroke-linecap="round"/><path d="M182 136h236" stroke="#fff" stroke-width="8" opacity=".8" stroke-linecap="round"/>
    <g transform="translate(404 150) rotate(18)"><circle r="54" fill="#ffd35a"/><circle r="45" fill="#fff3c4"/>${times(8, (i) => `<path d="M0 0L-13-38q13-8 26 0z" fill="#ffc02e" transform="rotate(${i * 45})"/>`)}</g>${leaf(236, 150, -60, 2.1)}${leaf(256, 146, -110, 1.7, '#66b545')}${leaf(222, 168, -150, 1.6)}`,
  plate: (c, r, key) => {
    const base = plateBase(r);
    if (RICE.has(key)) {
      const grains = times(230, () => { const [x, y] = ring(r, 0, 138); return `<rect x="-11" y="-3.2" width="22" height="6.4" rx="3.2" fill="${['#fff6da', '#ffd976', '#f7b733', '#fffaf0'][Math.floor(r(0, 4))]}" transform="translate(${x.toFixed(0)} ${y.toFixed(0)}) rotate(${r(0, 180).toFixed(0)})"/>`; });
      return `${base}<path d="${blob(300, 310, 150, r, 0.06)}" fill="#e9a52c"/>${grains}${chunk(252, 272, 46, '#a5551f', 20)}${chunk(352, 330, 52, '#8f4416', -30)}${chunk(280, 372, 38, '#b5652a', 60)}${times(7, () => { const [x, y] = ring(r, 30, 120); return `<path d="M${x.toFixed(0)} ${y.toFixed(0)}q16-14 34 0" stroke="#7a3d12" stroke-width="6" fill="none" stroke-linecap="round"/>`; })}${greens(r, 9, 130)}<g transform="translate(374 244) rotate(24)"><path d="M-46 0a46 46 0 0 1 92 0z" fill="#ffd94f"/><path d="M-36 0a36 36 0 0 1 72 0z" fill="#fff3b8"/></g>`;
    }
    if (PASTA.has(key)) {
      const strands = times(46, () => { const [x, y] = ring(r, 0, 112); const rot = r(0, 360); return `<path d="M-52 0q26-34 52 0t52 0" fill="none" stroke="${shade(c, r(0.1, 0.55))}" stroke-width="13" stroke-linecap="round" transform="translate(${x.toFixed(0)} ${y.toFixed(0)}) rotate(${rot.toFixed(0)})"/>`; });
      return `${base}<path d="${blob(300, 310, 148, r, 0.08)}" fill="${shade(c, -0.18)}"/>${strands}${times(5, () => { const [x, y] = ring(r, 20, 100); return chunk(x, y, r(20, 30), shade(c, -0.3), r(0, 180)); })}${times(5, () => { const [x, y] = ring(r, 20, 110); return `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="17" fill="#d83c2a"/><circle cx="${(x - 5).toFixed(0)}" cy="${(y - 5).toFixed(0)}" r="6" fill="#ff8a6e"/>`; })}${leaf(292, 296, -50, 2.4)}${leaf(306, 300, 40, 2.2, '#66b545')}${leaf(296, 310, 150, 2)}`;
    }
    if (KABAB.has(key)) {
      return `${base}<path d="${blob(300, 320, 140, r, 0.08)}" fill="#f2e2bd"/>${times(4, (i) => `<g transform="translate(300 ${236 + i * 50}) rotate(-16)"><rect x="-128" y="-12" width="256" height="40" rx="20" fill="#000" opacity=".22"/><rect x="-128" y="-20" width="256" height="40" rx="20" fill="#7c3a17"/>${times(6, (k) => `<path d="M${-104 + k * 40}-16q14 16 0 32" stroke="#4d1f0a" stroke-width="7" fill="none" stroke-linecap="round"/>`)}<rect x="-112" y="-15" width="210" height="9" rx="4.500" fill="#fff" opacity=".2"/></g>`)}${times(6, () => { const [x, y] = ring(r, 110, 150); return `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="26" fill="none" stroke="#c9668f" stroke-width="8"/>`; })}${greens(r, 8, 140)}`;
    }
    return `${base}<path d="${blob(300, 310, 150, r)}" fill="${shade(c, -0.22)}"/><path d="${blob(298, 304, 138, r)}" fill="url(#liquid)"/>${times(9, () => { const [x, y] = ring(r, 0, 105); return chunk(x, y, r(18, 36), shade(c, r(-0.4, 0.15)), r(0, 180)); })}<path d="M206 280q60-74 130-40t92 46" fill="none" stroke="${shade(c, 0.55)}" stroke-width="12" stroke-linecap="round" opacity=".7"/>${greens(r, 10, 120)}`;
  },
  burger: (c, r) =>
    `${shadow(306, 520, 220, 34)}<ellipse cx="300" cy="506" rx="226" ry="36" fill="#8b5a2b"/><ellipse cx="300" cy="498" rx="226" ry="34" fill="#b97a3f"/>
    <path d="M122 416h356v34q0 50-64 50H186q-64 0-64-50z" fill="url(#bun)"/><path d="M122 416h356v12H122z" fill="#ffe2ad"/>
    <path d="M110 404q40-26 72 0t72 0 72 0 72 0 92-2q10 22-12 26H120q-20-4-10-24z" fill="#57a83a"/><path d="M110 404q40-26 72 0t72 0 72 0 72 0 92-2" fill="none" stroke="#8fd05c" stroke-width="7"/>
    <rect x="122" y="346" width="356" height="58" rx="26" fill="#5a2c12"/><rect x="122" y="346" width="356" height="26" rx="13" fill="#7d4320"/>${times(16, () => `<ellipse cx="${r(150, 450).toFixed(0)}" cy="${r(358, 394).toFixed(0)}" rx="${r(5, 12).toFixed(0)}" ry="5" fill="#3d1a08" opacity=".6"/>`)}
    <path d="M112 338h376l-20 18-34 2-30 40-34-40-120-2-26 22-26-22-70 0z" fill="#ffbf2e"/><path d="M112 338h376l-6 8H118z" fill="#ffe08a"/>
    ${times(4, (i) => `<rect x="${132 + i * 86}" y="304" width="82" height="32" rx="14" fill="#e03f2b"/><rect x="${138 + i * 86}" y="307" width="70" height="9" rx="4" fill="#ff8d74"/>`)}
    <path d="M108 300q36 30 70 4t66 6 66-6 66 6 64-4 54-2q6-20-20-24H128q-26 4-20 20z" fill="#6cb84a"/>
    <path d="M120 288q4-168 180-168t180 168z" fill="url(#bun)"/><path d="M150 252q12-96 104-112" stroke="#fff" stroke-width="18" fill="none" stroke-linecap="round" opacity=".42"/>${times(24, () => { const a = r(-1.35, 1.35); const k = r(0.35, 0.92); return `<ellipse cx="${(300 + Math.sin(a) * 158 * k).toFixed(0)}" cy="${(284 - Math.cos(a) * 152 * k).toFixed(0)}" rx="9" ry="5" fill="#fff4d6" transform="rotate(${r(-40, 40).toFixed(0)} ${(300 + Math.sin(a) * 158 * k).toFixed(0)} ${(284 - Math.cos(a) * 152 * k).toFixed(0)})"/>`; })}
    <path d="M300 130V54" stroke="#c99a5b" stroke-width="8" stroke-linecap="round"/><path d="M304 58h70l-20 18 20 18h-70z" fill="${c === '#000000' ? TURQ : BLUE}"/>`,
  bowl: (c, r, key) =>
    `${shadow(306, 486, 214, 46)}<path d="M80 270h440q-6 226-220 226T80 270z" fill="url(#china)"/><path d="M92 326h416q-8 26-20 48H112q-12-22-20-48z" fill="${BLUE}" opacity=".92"/>${times(11, (i) => `<path d="M${124 + i * 35} 330l11 21-11 21-11-21z" fill="${i % 2 ? '#ffc94d' : '#bfeee6'}"/>`)}<ellipse cx="300" cy="270" rx="221" ry="84" fill="#fff"/><ellipse cx="300" cy="272" rx="203" ry="70" fill="${shade(c, -0.4)}"/><ellipse cx="300" cy="278" rx="199" ry="64" fill="url(#liquid)"/>
    ${times(8, () => { const a = r(0, 6.28); const d = r(0.1, 0.75); return chunk(300 + Math.cos(a) * 180 * d, 276 + Math.sin(a) * 54 * d, r(15, 26), shade(c, r(-0.38, 0.22)), r(0, 180)); })}<path d="M170 268q66-40 130-8t128-10" fill="none" stroke="${shade(c, 0.6)}" stroke-width="12" stroke-linecap="round" opacity=".8"/>${times(SWEET.has(key) ? 18 : 8, () => { const a = r(0, 6.28); const d = r(0.1, 0.8); const x = 300 + Math.cos(a) * 170 * d; const y = 272 + Math.sin(a) * 50 * d; return SWEET.has(key) ? nuts(x, y, r) : leaf(x, y, r(0, 360), r(0.8, 1.3), r(0, 1) > 0.5 ? '#3f9a3d' : '#66b545'); })}${COLD.has(key) ? '' : steam(300, 190)}`,
  karahi: (c, r) =>
    `<rect x="40" y="420" width="520" height="110" rx="26" fill="#8b5a2b"/><rect x="40" y="414" width="520" height="96" rx="26" fill="#b97a3f"/><path d="M64 446h470M70 482h460" stroke="#8b5a2b" stroke-width="6" opacity=".5" stroke-linecap="round"/>${shadow(300, 450, 200, 30, 0.45)}
    <path d="M60 262q-34-70 40-58M540 262q34-70-40-58" fill="none" stroke="#1d2426" stroke-width="30" stroke-linecap="round"/><path d="M78 268h444q-12 206-222 206T78 268z" fill="#262e31"/><path d="M110 330q30 110 130 130" stroke="#5c696d" stroke-width="12" fill="none" stroke-linecap="round" opacity=".7"/><ellipse cx="300" cy="266" rx="224" ry="92" fill="#3b4549"/><ellipse cx="300" cy="268" rx="202" ry="76" fill="${shade(c, -0.45)}"/><ellipse cx="300" cy="274" rx="198" ry="70" fill="url(#liquid)"/>
    ${times(11, () => { const a = r(0, 6.28); const d = r(0.1, 0.8); return chunk(300 + Math.cos(a) * 178 * d, 272 + Math.sin(a) * 58 * d, r(20, 36), shade(c, r(-0.45, 0.05)), r(-30, 30)); })}${times(14, () => `<circle cx="${r(150, 450).toFixed(0)}" cy="${r(230, 318).toFixed(0)}" r="${r(4, 9).toFixed(0)}" fill="#ffb13a" opacity=".75"/>`)}
    ${times(9, () => `<path d="M0 0l34-6" stroke="#ffe9a8" stroke-width="6" stroke-linecap="round" transform="translate(${r(200, 380).toFixed(0)} ${r(236, 300).toFixed(0)}) rotate(${r(0, 180).toFixed(0)})"/>`)}<path d="M240 236q40-34 92-6" stroke="#3f9a3d" stroke-width="16" fill="none" stroke-linecap="round"/><path d="M352 300q44 10 70-24" stroke="#57b046" stroke-width="15" fill="none" stroke-linecap="round"/>${greens(r, 6, 80)}${steam(300, 176)}`,
  toast: (c, r) =>
    `${shadow(306, 486, 232, 36)}<ellipse cx="300" cy="466" rx="240" ry="52" fill="url(#plate)"/><ellipse cx="300" cy="460" rx="232" ry="46" fill="none" stroke="${BLUE}" stroke-width="5" stroke-dasharray="16 10"/>
    ${times(7, (i) => `<rect x="${420 + (i % 3) * 22}" y="${300 + i * 8}" width="17" height="128" rx="6" fill="${i % 2 ? '#ffd05c' : '#f6b733'}" transform="rotate(${r(-16, 18).toFixed(0)} ${430 + (i % 3) * 22} 380)"/>`)}
    <path d="M96 440l150-262q10-16 24 0l150 262z" fill="#8c5420"/><path d="M112 428l138-238q8-12 18 0l138 238z" fill="${c}"/><path d="M134 414l118-200q7-11 14 0l118 200z" fill="${shade(c, 0.5)}"/>
    <path d="M150 398h216l18 24H132z" fill="#57a83a"/><path d="M166 372h184l14 24H152z" fill="#e8452f"/><path d="M180 346h156l14 24H166z" fill="#ffc23a"/><path d="M194 320h128l14 24H180z" fill="#f3d9c0"/><path d="M208 294h100l14 24H194z" fill="#6cb84a"/>
    <path d="M258 196V100" stroke="#c99a5b" stroke-width="8" stroke-linecap="round"/><ellipse cx="258" cy="104" rx="24" ry="28" fill="#7fa33a"/><circle cx="258" cy="104" r="9" fill="#d8362a"/><circle cx="250" cy="94" r="7" fill="#fff" opacity=".5"/>`,
  cake: (c, r) =>
    `${shadow(306, 484, 232, 36)}<ellipse cx="300" cy="466" rx="240" ry="52" fill="url(#plate)"/><ellipse cx="300" cy="460" rx="232" ry="46" fill="none" stroke="${BLUE}" stroke-width="5" stroke-dasharray="16 10"/>
    <path d="M112 246l222-72 152 82v148q0 32-34 38l-264 24q-76 6-76-46z" fill="${shade(c, -0.12)}"/><path d="M112 246l222-72 152 82-214 70z" fill="${shade(c, 0.35)}"/><path d="M272 326l214-70v148q0 32-34 38l-180 16z" fill="${c}"/><path d="M112 246l160 80v132l-84 8q-76 6-76-46z" fill="${shade(c, -0.22)}"/>
    <path d="M112 318l160 78 214-66" fill="none" stroke="#fff4e2" stroke-width="20"/><path d="M112 246l160 80 214-70 0 18q-8 34-22 34t-18-30q-10 60-30 60t-24-50q-12 46-30 46t-20-40q-10 60-28 60t-22-60q-20 40-38 20t-30-30q-14 46-32 34t-34-38q-18 34-46 20z" fill="#8a1f3c" opacity=".92"/><path d="M134 246l200-62 120 66" stroke="#fff" stroke-width="7" fill="none" opacity=".35"/>
    ${times(5, (i) => `<g transform="translate(${226 + i * 42} ${222 + (i % 2) * 22})"><circle r="23" fill="#c2213f"/><circle cx="-7" cy="-8" r="7" fill="#ff9bb0"/></g>`)}${leaf(310, 196, -70, 1.9)}${leaf(328, 200, 10, 1.5, '#66b545')}${times(10, () => `<circle cx="${r(110, 490).toFixed(0)}" cy="${r(462, 492).toFixed(0)}" r="${r(3, 6).toFixed(0)}" fill="${shade(c, 0.1)}"/>`)}`,
  wrap: (c, r) =>
    `${shadow(306, 470, 230, 40)}<path d="M70 360l470-96 14 150q-120 78-260 74T82 452z" fill="#fff" opacity=".95"/><path d="M82 452l14-70M554 414l-30-110" stroke="#dbe5e2" stroke-width="6"/>
    ${[0, 1]
      .map(
        (k) => `<g transform="translate(${k * 60 - 40} ${k * 84 - 36}) rotate(-16 300 320)"><rect x="106" y="262" width="350" height="128" rx="62" fill="#b98542"/><rect x="106" y="252" width="350" height="128" rx="62" fill="#efd3a0"/>${times(12, () => `<ellipse cx="${r(140, 410).toFixed(0)}" cy="${r(272, 360).toFixed(0)}" rx="${r(9, 22).toFixed(0)}" ry="${r(5, 11).toFixed(0)}" fill="#b5762f" opacity=".55"/>`)}<path d="M130 286q120-26 270-8" stroke="#fff" stroke-width="12" opacity=".45" fill="none" stroke-linecap="round"/><ellipse cx="442" cy="316" rx="46" ry="66" fill="#f7e6c4"/><ellipse cx="444" cy="316" rx="37" ry="56" fill="${shade(c, -0.1)}"/><circle cx="434" cy="288" r="17" fill="#6cb84a"/><circle cx="458" cy="310" r="18" fill="#e03f2b"/><circle cx="432" cy="332" r="16" fill="#fff4da"/><circle cx="454" cy="346" r="12" fill="#57a83a"/><circle cx="446" cy="318" r="10" fill="#c9668f"/></g>`,
      )
      .join('')}${leaf(120, 420, -20, 2)}${leaf(146, 430, 30, 1.6, '#66b545')}`,
  egg: (c, r) =>
    `${plateBase(r)}<g transform="rotate(14 420 400)"><rect x="352" y="318" width="132" height="140" rx="24" fill="#8c5420"/><rect x="360" y="322" width="116" height="126" rx="18" fill="#f2c27a"/><path d="M378 344h80M378 372h80M378 400h80" stroke="#c98a3c" stroke-width="8" stroke-linecap="round"/><rect x="396" y="350" width="36" height="30" rx="6" fill="#ffe488"/></g>
    <path d="${blob(262, 282, 122, r, 0.16)}" fill="#000" opacity=".12" transform="translate(6 10)"/><path d="${blob(260, 280, 122, r, 0.16)}" fill="#fffdf7"/><circle cx="236" cy="262" r="46" fill="${shade(c, -0.12)}"/><circle cx="234" cy="258" r="43" fill="url(#liquid)"/><circle cx="220" cy="242" r="12" fill="#fff" opacity=".8"/><circle cx="318" cy="318" r="42" fill="${shade(c, -0.12)}"/><circle cx="316" cy="314" r="39" fill="url(#liquid)"/><circle cx="303" cy="300" r="11" fill="#fff" opacity=".8"/>
    ${times(26, () => { const [x, y] = ring(r, 0, 120); return `<circle cx="${(x - 40).toFixed(0)}" cy="${(y - 30).toFixed(0)}" r="2.600" fill="#3b2a1a" opacity=".7"/>`; })}${times(3, (i) => `<g transform="translate(${184 + i * 46} ${424 - i * 10})"><circle r="30" fill="#d8362a"/><circle r="23" fill="#f2604e"/><path d="M0-17v34M-15-8l30 16M-15 8l30-16" stroke="#ffd9c9" stroke-width="5"/></g>`)}${greens(r, 4, 130)}`,
};

export function artSvg(art: Art, color: string, background: string, key = art as string): string {
  const r = seeded(key);
  const b = hue(background).s > 0.12 ? hue(background).h : hue(color).h;
  const h = Math.round(b + r(-6, 6));
  const star = 'M36 12l7 9.500 11.500-1.500-1.500 11.500 9.500 7-9.500 7 1.500 11.500-11.500-1.500-7 9.500-7-9.500-11.500 1.500 1.500-11.500-9.500-7 9.500-7-1.500-11.500 11.500 1.500z';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600"><defs>
    <radialGradient id="bg" cx="34%" cy="24%" r="95%"><stop offset="0" stop-color="hsl(${h} 92% 80%)"/><stop offset=".55" stop-color="hsl(${h} 82% 65%)"/><stop offset="1" stop-color="hsl(${h - 8} 74% 50%)"/></radialGradient>
    <pattern id="stars" width="72" height="72" patternUnits="userSpaceOnUse"><path d="${star}M0 0l18 20M72 0L54 20M0 72l18-20M72 72L54 52" fill="none" stroke="#fff" stroke-opacity=".26" stroke-width="2"/></pattern>
    <radialGradient id="plate" cx="38%" cy="30%" r="80%"><stop offset="0" stop-color="#fff"/><stop offset=".7" stop-color="#f1f6f4"/><stop offset="1" stop-color="#c9d7d3"/></radialGradient>
    <linearGradient id="china" x1="0" x2="1"><stop offset="0" stop-color="#e6eeec"/><stop offset=".3" stop-color="#fff"/><stop offset=".72" stop-color="#eef4f2"/><stop offset="1" stop-color="#b9cbc6"/></linearGradient>
    <radialGradient id="liquid" cx="40%" cy="30%" r="80%"><stop offset="0" stop-color="${shade(color, 0.38)}"/><stop offset=".55" stop-color="${color}"/><stop offset="1" stop-color="${shade(color, -0.24)}"/></radialGradient>
    <linearGradient id="bun" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6b65a"/><stop offset=".6" stop-color="#e0903a"/><stop offset="1" stop-color="#b8661f"/></linearGradient>
    <filter id="blur" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="16"/></filter><filter id="soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="7"/></filter>
  </defs><rect width="600" height="600" fill="url(#bg)"/><rect width="600" height="600" fill="url(#stars)"/><circle cx="300" cy="310" r="280" fill="#fff" opacity=".13"/>${shapes[art](color, r, key)}</svg>`;
}

/** The demo photo for a dish, if there is one. Kept beside this file so the reset in /demo finds it on the server too. */
export function demoPhoto(key: string): Buffer | null {
  const file = path.join(process.cwd(), 'src/pipeline/demo/photos', `${key}.webp`);
  return existsSync(file) ? readFileSync(file) : null;
}

/** Writes the three public sizes and returns the base path the menu stores. Stable path, so a reset reuses it. */
export async function writeArt(orgId: string, key: string, art: Art, color: string, background: string): Promise<string> {
  const base = `org/${orgId}/menu/demo-${key}`;
  const photo = demoPhoto(key);
  const svg = Buffer.from(artSvg(art, color, background, key));
  const size = photo ? await sharp(photo).metadata() : null;
  for (const width of IMAGE_SIZES) {
    // The photos are kept as 1080 px WebP, the largest size we serve: that one is copied, not encoded again (D-91).
    const ready = photo && size?.format === 'webp' && size.width === width && size.height === width;
    const out = ready ? photo : await (photo ? sharp(photo) : sharp(svg, { density: 144 })).resize(width, width).webp({ quality: 80 }).toBuffer();
    await storage().write('menu', `${base}-${width}.webp`, out, 'image/webp');
  }
  return base;
}

/** Placeholder payment image that nobody could mistake for a real one (§20.1). */
export async function writeDemoPaymentQr(orgId: string, qrDataUrl: string): Promise<string> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 800 960"><rect width="800" height="960" fill="#fff"/><rect width="800" height="130" fill="#b91c1c"/><text x="400" y="86" font-family="Arial, sans-serif" font-size="58" font-weight="700" fill="#fff" text-anchor="middle">DEMO — DO NOT PAY</text><image x="80" y="160" width="640" height="640" xlink:href="${qrDataUrl}"/><rect y="830" width="800" height="130" fill="#b91c1c"/><text x="400" y="916" font-family="Arial, sans-serif" font-size="58" font-weight="700" fill="#fff" text-anchor="middle">DEMO — DO NOT PAY</text></svg>`;
  const path = `org/${orgId}/payment-qr/demo.png`;
  await storage().write('private', path, await sharp(Buffer.from(svg)).png().toBuffer(), 'image/png');
  return path;
}

export async function writeLogo(orgId: string): Promise<string> {
  const star = (k: number) => Array.from({ length: 16 }, (_, i) => { const a = (i * Math.PI) / 8 - Math.PI / 2; const d = i % 2 ? k * 0.72 : k; return `${i ? 'L' : 'M'}${(300 + Math.cos(a) * d).toFixed(1)} ${(300 + Math.sin(a) * d).toFixed(1)}`; }).join('') + 'z';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600"><defs><radialGradient id="g" cx="35%" cy="25%" r="95%"><stop offset="0" stop-color="#4c9dff"/><stop offset=".6" stop-color="#1766d6"/><stop offset="1" stop-color="#0f4fb4"/></radialGradient></defs><rect width="600" height="600" rx="140" fill="url(#g)"/><path d="${star(226)}" fill="none" stroke="#cfe2ff" stroke-width="12" opacity=".55"/><path d="${star(176)}" fill="#ffb224"/><path d="${star(112)}" fill="#0f4fb4"/><circle cx="300" cy="300" r="42" fill="#f3f7ff"/></svg>`;
  const base = `org/${orgId}/menu/demo-logo`;
  for (const width of IMAGE_SIZES) await storage().write('menu', `${base}-${width}.webp`, await sharp(Buffer.from(svg)).resize(width, width).webp().toBuffer(), 'image/webp');
  return base;
}
