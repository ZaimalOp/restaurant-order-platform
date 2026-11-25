import 'server-only';
import sharp from 'sharp';

import { IMAGE_SIZES } from '@/core/storage/images';
import { storage } from '@/core/storage';
import type { Art } from './data';

/** Flat drawings for the fictional demo menu: no stock photos, nothing borrowed. */
function shade(hex: string, t: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.round(t < 0 ? c * (1 + t) : c + (255 - c) * t);
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => f(c).toString(16).padStart(2, '0')).join('')}`;
}

const shapes: Record<Art, (c: string) => string> = {
  cup: (c) => `<ellipse cx="300" cy="455" rx="190" ry="34" fill="#fff"/><ellipse cx="300" cy="452" rx="165" ry="26" fill="#e9eeec"/>
    <path d="M170 250h260l-28 160q-10 46-62 46h-80q-52 0-62-46z" fill="#fff"/><path d="M425 285q78-8 70 56t-92 60" fill="none" stroke="#fff" stroke-width="24" stroke-linecap="round"/>
    <ellipse cx="300" cy="250" rx="130" ry="34" fill="${shade(c, -0.15)}"/><ellipse cx="300" cy="248" rx="116" ry="27" fill="${c}"/><path d="M230 244q40-14 70 2t70-4" fill="none" stroke="${shade(c, 0.35)}" stroke-width="7" stroke-linecap="round"/>
    <g fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" opacity=".75"><path d="M250 190q-22-30 0-60t0-60"/><path d="M310 190q-22-30 0-60t0-60"/><path d="M370 190q-22-30 0-60t0-60"/></g>`,
  glass: (c) => `<ellipse cx="300" cy="512" rx="120" ry="20" fill="#000" opacity=".1"/><path d="M190 130h220l-34 360q-4 22-28 22h-96q-24 0-28-22z" fill="#fff" opacity=".85"/><path d="M200 210h200l-27 272q-3 16-20 16h-106q-17 0-20-16z" fill="${c}"/>
    <ellipse cx="300" cy="210" rx="100" ry="20" fill="${shade(c, 0.25)}"/><path d="M330 70l-30 150" stroke="${shade(c, -0.4)}" stroke-width="14" stroke-linecap="round"/><circle cx="250" cy="290" r="14" fill="${shade(c, 0.45)}"/><circle cx="340" cy="350" r="18" fill="${shade(c, 0.4)}"/><circle cx="280" cy="420" r="11" fill="${shade(c, 0.45)}"/>`,
  plate: (c) => `<ellipse cx="300" cy="330" rx="232" ry="166" fill="#fff"/><ellipse cx="300" cy="326" rx="188" ry="128" fill="#eef2f0"/><ellipse cx="300" cy="312" rx="146" ry="92" fill="${c}"/><path d="M190 300q50-70 110-50t110 30" fill="none" stroke="${shade(c, 0.3)}" stroke-width="16" stroke-linecap="round"/><circle cx="250" cy="330" r="17" fill="${shade(c, -0.3)}"/><circle cx="345" cy="340" r="14" fill="${shade(c, -0.3)}"/><circle cx="310" cy="290" r="12" fill="#5f8f3c"/><circle cx="375" cy="300" r="10" fill="#5f8f3c"/><circle cx="225" cy="295" r="9" fill="#5f8f3c"/>`,
  burger: (c) => `<ellipse cx="300" cy="505" rx="190" ry="22" fill="#000" opacity=".1"/><path d="M130 270q10-140 170-140t170 140z" fill="${shade(c, 0.12)}"/><g fill="#fff6e0"><ellipse cx="230" cy="190" rx="11" ry="7"/><ellipse cx="300" cy="165" rx="11" ry="7"/><ellipse cx="370" cy="195" rx="11" ry="7"/><ellipse cx="270" cy="225" rx="10" ry="6"/><ellipse cx="340" cy="230" rx="10" ry="6"/></g>
    <path d="M118 286q30 30 60 6t60 6 60-4 60 6 60-6 66-2v24H118z" fill="#7fae4a"/><rect x="122" y="308" width="356" height="62" rx="28" fill="#5f3520"/><path d="M130 366l60 0 40 40 40-40h200v14H130z" fill="#f3b73b"/><rect x="128" y="380" width="344" height="26" rx="10" fill="#d6493a"/><path d="M130 404h340v34q0 52-60 52H190q-60 0-60-52z" fill="${shade(c, 0.05)}"/>`,
  bowl: (c) => `<ellipse cx="300" cy="500" rx="150" ry="20" fill="#000" opacity=".1"/><path d="M92 268h416q-8 220-208 220T92 268z" fill="#fff"/><path d="M120 330q30 140 180 140t180-140" fill="none" stroke="#dfe7e4" stroke-width="10"/><ellipse cx="300" cy="268" rx="208" ry="64" fill="#e9eeec"/><ellipse cx="300" cy="264" rx="184" ry="52" fill="${c}"/><path d="M190 258q50-28 110-6t110-8" fill="none" stroke="${shade(c, 0.3)}" stroke-width="12" stroke-linecap="round"/><circle cx="245" cy="275" r="13" fill="${shade(c, -0.28)}"/><circle cx="360" cy="268" r="15" fill="${shade(c, -0.28)}"/><circle cx="300" cy="250" r="9" fill="#5f8f3c"/><circle cx="330" cy="285" r="8" fill="#5f8f3c"/>`,
  karahi: (c) => `<ellipse cx="300" cy="470" rx="170" ry="22" fill="#000" opacity=".14"/><path d="M96 290h408q-14 176-204 176T96 290z" fill="#33393b"/><path d="M60 270q0-30 40-26M540 270q0-30-40-26" fill="none" stroke="#33393b" stroke-width="22" stroke-linecap="round"/><ellipse cx="300" cy="286" rx="206" ry="72" fill="#454d50"/><ellipse cx="300" cy="284" rx="180" ry="58" fill="${c}"/><circle cx="225" cy="280" r="30" fill="${shade(c, -0.3)}"/><circle cx="330" cy="296" r="36" fill="${shade(c, -0.35)}"/><circle cx="395" cy="270" r="25" fill="${shade(c, -0.3)}"/><path d="M250 252q30-22 56 0" stroke="#6fa544" stroke-width="12" fill="none" stroke-linecap="round"/><path d="M280 312l40-8M360 246l26 16" stroke="#f0d08b" stroke-width="9" stroke-linecap="round"/>`,
  toast: (c) => `<ellipse cx="300" cy="470" rx="200" ry="28" fill="#fff"/><path d="M140 410l150-240q10-16 24 0l146 240z" fill="${c}"/><path d="M168 396l126-200q8-12 18 0l120 200z" fill="${shade(c, 0.45)}"/><path d="M196 360h208l16 28H180z" fill="#7fae4a"/><path d="M214 330h172l14 26H200z" fill="#f6c75a"/><path d="M234 298h132l14 26H220z" fill="#d6493a"/>`,
  cake: (c) => `<ellipse cx="300" cy="470" rx="210" ry="34" fill="#fff"/><path d="M130 250l200-70 140 80v150q0 30-30 34L180 450q-50 4-50-40z" fill="${c}"/><path d="M130 250l200-70 140 80-190 60z" fill="${shade(c, 0.28)}"/><path d="M130 330l150 50 190-50" fill="none" stroke="${shade(c, 0.5)}" stroke-width="16"/><circle cx="320" cy="205" r="26" fill="#c9283e"/><path d="M322 182q10-24 30-26" stroke="#4c7a36" stroke-width="7" fill="none" stroke-linecap="round"/>`,
  wrap: (c) => `<ellipse cx="300" cy="480" rx="200" ry="24" fill="#fff"/><g transform="rotate(-18 300 320)"><rect x="120" y="250" width="360" height="130" rx="64" fill="#e9cf9d"/><path d="M150 262q60 60 0 108M210 254q60 60 0 122M270 252q60 60 0 126" stroke="#cfa867" stroke-width="8" fill="none"/><ellipse cx="452" cy="315" rx="40" ry="62" fill="${c}"/><circle cx="446" cy="295" r="14" fill="#7fae4a"/><circle cx="462" cy="330" r="13" fill="#d6493a"/><circle cx="440" cy="345" r="10" fill="#fff4da"/></g>`,
  egg: (c) => `<ellipse cx="300" cy="330" rx="232" ry="166" fill="#e9eeec"/><ellipse cx="300" cy="322" rx="206" ry="142" fill="#fff"/><path d="M180 320q-10-90 90-92t120 60 10 110-130 40-90-118z" fill="#fffdf6" stroke="#f1ead8" stroke-width="6"/><circle cx="290" cy="315" r="52" fill="${c}"/><circle cx="275" cy="298" r="14" fill="${shade(c, 0.5)}"/><path d="M370 400q60-20 80-80" stroke="#c98a3c" stroke-width="34" stroke-linecap="round"/>`,
};

export function artSvg(art: Art, color: string, background: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600"><rect width="600" height="600" fill="${background}"/><circle cx="300" cy="310" r="268" fill="${shade(background, -0.05)}"/>${shapes[art](color)}</svg>`;
}

/** Writes the three public sizes and returns the base path the menu stores. Stable path, so a reset reuses it. */
export async function writeArt(orgId: string, key: string, art: Art, color: string, background: string): Promise<string> {
  const base = `org/${orgId}/menu/demo-${key}`;
  const svg = Buffer.from(artSvg(art, color, background));
  for (const width of IMAGE_SIZES) {
    const out = await sharp(svg, { density: 144 }).resize(width, width).webp({ quality: 80 }).toBuffer();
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
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600"><rect width="600" height="600" rx="120" fill="#0b6e6e"/><g fill="none" stroke="#f4d58d" stroke-width="20"><path d="M300 90l150 90v180l-150 150-150-150V180z"/><path d="M300 170l90 54v112l-90 90-90-90V224z"/></g><circle cx="300" cy="280" r="42" fill="#f4d58d"/></svg>`;
  const base = `org/${orgId}/menu/demo-logo`;
  for (const width of IMAGE_SIZES) await storage().write('menu', `${base}-${width}.webp`, await sharp(Buffer.from(svg)).resize(width, width).webp().toBuffer(), 'image/webp');
  return base;
}
