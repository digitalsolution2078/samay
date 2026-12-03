/**
 * Employee ID card templates. One pure renderer → an SVG string, shared by the website (inline SVG / print),
 * the mobile app (react-native-svg SvgXml) and previews in the admin panel, so a card looks the same everywhere.
 *
 * Card size is ISO/IEC 7810 ID-1 (CR80, 85.6 × 54 mm). Portrait viewBox 540 × 856, landscape 856 × 540.
 * All text and URLs are escaped/validated here; callers pass plain strings.
 */

export const ID_CARD_TEMPLATES = [
  { id: 'classic', name: 'Classic', nameNe: 'क्लासिक', orientation: 'portrait' },
  { id: 'modern', name: 'Modern', nameNe: 'आधुनिक', orientation: 'portrait' },
  { id: 'minimal', name: 'Minimal', nameNe: 'सरल', orientation: 'portrait' },
  { id: 'bold', name: 'Bold', nameNe: 'गाढा', orientation: 'portrait' },
  { id: 'wave', name: 'Wave', nameNe: 'लहर', orientation: 'portrait' },
  { id: 'sidebar', name: 'Sidebar', nameNe: 'साइडबार', orientation: 'portrait' },
  { id: 'himalaya', name: 'Himalaya', nameNe: 'हिमालय', orientation: 'portrait' },
  { id: 'corporate', name: 'Corporate', nameNe: 'कर्पोरेट', orientation: 'landscape' },
  { id: 'split', name: 'Split', nameNe: 'दुई भाग', orientation: 'landscape' },
  { id: 'elegant', name: 'Elegant', nameNe: 'सुरुचिपूर्ण', orientation: 'landscape' },
] as const;

export type IdCardTemplateId = (typeof ID_CARD_TEMPLATES)[number]['id'];
export const DEFAULT_ID_CARD_TEMPLATE: IdCardTemplateId = 'classic';
/** SAMAY brand purple, used when an organization has not set its own colour (or its plan has no branding). */
export const DEFAULT_BRAND_COLOR = '#5B2CA0';

export function isIdCardTemplate(v: unknown): v is IdCardTemplateId {
  return typeof v === 'string' && ID_CARD_TEMPLATES.some((t) => t.id === v);
}
export function idCardOrientation(t: IdCardTemplateId): 'portrait' | 'landscape' {
  return ID_CARD_TEMPLATES.find((x) => x.id === t)!.orientation;
}

// ------------------------------------------------------------------ colour

/** Accepts "#abc", "#AABBCC" or "aabbcc"; returns "#AABBCC" or null. */
export function normalizeHexColor(v: string | null | undefined): string | null {
  if (!v) return null;
  let s = v.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(s)) s = s.split('').map((c) => c + c).join('');
  return /^[0-9a-f]{6}$/i.test(s) ? `#${s.toUpperCase()}` : null;
}

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function hex([r, g, b]: [number, number, number]): string {
  return '#' + [r, g, b].map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0')).join('').toUpperCase();
}
function mix(a: string, b: string, t: number): string {
  const x = rgb(a);
  const y = rgb(b);
  return hex([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
}
function luminance(h: string): number {
  const [r, g, b] = rgb(h).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** WCAG 2.x contrast ratio between two colours. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

export interface BrandPalette {
  primary: string;
  /** Text/icon colour readable on `primary` (white or near-black). */
  onPrimary: string;
  dark: string;
  soft: string;
  light: string;
  /** Primary darkened until it is readable as text on white (≥ 4.5:1). */
  text: string;
}
export function brandPalette(color: string | null | undefined): BrandPalette {
  const primary = normalizeHexColor(color) ?? DEFAULT_BRAND_COLOR;
  const onPrimary = contrastRatio(primary, '#FFFFFF') >= 3 ? '#FFFFFF' : '#111827';
  let text = primary;
  for (let i = 1; contrastRatio(text, '#FFFFFF') < 4.5 && i <= 10; i++) text = mix(primary, '#000000', i * 0.08);
  return { primary, onPrimary, dark: mix(primary, '#000000', 0.35), soft: mix(primary, '#FFFFFF', 0.7), light: mix(primary, '#FFFFFF', 0.9), text };
}

// ------------------------------------------------------------------ rendering primitives

export interface IdCardQr {
  /** Modules per side. */
  size: number;
  /** Row-major dark (1/true) / light (0/false) modules, e.g. `QRCode.create(url).modules.data` from the `qrcode` package. */
  data: ArrayLike<number | boolean>;
}

export interface IdCardData {
  orgName: string;
  logoUrl?: string | null;
  fullName: string;
  designation?: string | null;
  department?: string | null;
  employeeCode: string;
  serial: string;
  /** Already formatted for display (BS/AD per user preference). */
  validUntil?: string | null;
  photoUrl?: string | null;
  qr?: IdCardQr | null;
  labels: { title: string; code: string; validUntil: string; scan: string };
}

export interface IdCardOptions {
  template?: string | null;
  brandColor?: string | null;
  /** Unique prefix for clip-path ids when several cards are on one page. */
  uid?: string;
}

const SANS = "Inter, 'Noto Sans Devanagari', 'Helvetica Neue', Arial, sans-serif";
const SERIF = "Georgia, 'Noto Serif Devanagari', 'Times New Roman', serif";
const MONO = "'JetBrains Mono', Menlo, Consolas, 'Courier New', monospace";
const INK = '#111827';
const MUTED = '#6B7280';

export function escapeXml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);
}

/** Only http(s) URLs and inline PNG/JPEG/WebP data URIs may be embedded. */
export function safeImageHref(url: string | null | undefined): string | null {
  if (!url) return null;
  const u = url.trim();
  if (/^https?:\/\/[^\s"'<>]+$/i.test(u)) return u;
  if (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(u)) return u;
  return null;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = [...(parts[0] ?? '?')][0] ?? '?';
  const second = parts.length > 1 ? ([...parts[parts.length - 1]!][0] ?? '') : '';
  return (first + second).toUpperCase();
}

/** Font size that fits `text` in `maxWidth` (approximate advance 0.58 em), shrinking to `min`, then ellipsizing. */
function fit(text: string, maxWidth: number, base: number, min: number): { text: string; size: number } {
  const len = [...text].length || 1;
  const size = Math.floor(Math.max(min, Math.min(base, maxWidth / (len * 0.58))) * 10) / 10;
  const maxChars = Math.floor(maxWidth / (size * 0.58) + 0.01);
  return { size, text: len > maxChars ? [...text].slice(0, Math.max(1, maxChars - 1)).join('') + '…' : text };
}

interface TextOpts {
  size: number;
  fill?: string;
  weight?: number;
  anchor?: 'start' | 'middle' | 'end';
  family?: string;
  spacing?: number;
  opacity?: number;
  transform?: string;
}
function txt(x: number, y: number, s: string, o: TextOpts): string {
  if (!s) return '';
  const attrs = [
    `x="${x}"`,
    `y="${y}"`,
    `font-family="${o.family ?? SANS}"`,
    `font-size="${o.size}"`,
    `fill="${o.fill ?? INK}"`,
    o.weight ? `font-weight="${o.weight}"` : '',
    o.anchor && o.anchor !== 'start' ? `text-anchor="${o.anchor}"` : '',
    o.spacing ? `letter-spacing="${o.spacing}"` : '',
    o.opacity !== undefined ? `opacity="${o.opacity}"` : '',
    o.transform ? `transform="${o.transform}"` : '',
  ].filter(Boolean);
  return `<text ${attrs.join(' ')}>${escapeXml(s)}</text>`;
}
/** Text fitted into maxWidth. */
function ftxt(x: number, y: number, s: string | null | undefined, maxWidth: number, base: number, min: number, o: Omit<TextOpts, 'size'>): string {
  if (!s) return '';
  const f = fit(s, maxWidth, base, min);
  return txt(x, y, f.text, { ...o, size: f.size });
}

class Card {
  readonly parts: string[] = [];
  readonly defs: string[] = [];
  private n = 0;
  constructor(
    readonly w: number,
    readonly h: number,
    readonly uid: string,
    readonly d: IdCardData,
    readonly p: BrandPalette,
  ) {}
  id(name: string) {
    return `${this.uid}-${name}-${++this.n}`;
  }
  add(...s: string[]) {
    this.parts.push(...s.filter(Boolean));
    return this;
  }

  /** Photo (or initials) in a circle or rounded rectangle, with an optional ring. */
  photo(x: number, y: number, w: number, h: number, shape: 'circle' | 'rounded', ring?: { color: string; width: number }) {
    const href = safeImageHref(this.d.photoUrl);
    const cid = this.id('photo');
    const r = shape === 'circle' ? w / 2 : 22;
    const clip = shape === 'circle' ? `<circle cx="${x + w / 2}" cy="${y + h / 2}" r="${w / 2}"/>` : `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"/>`;
    this.defs.push(`<clipPath id="${cid}">${clip}</clipPath>`);
    if (ring) {
      const g = ring.width;
      this.add(
        shape === 'circle'
          ? `<circle cx="${x + w / 2}" cy="${y + h / 2}" r="${w / 2 + g}" fill="${ring.color}"/>`
          : `<rect x="${x - g}" y="${y - g}" width="${w + 2 * g}" height="${h + 2 * g}" rx="${r + g}" fill="${ring.color}"/>`,
      );
    }
    if (href) {
      this.add(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${this.p.light}" clip-path="url(#${cid})"/>`);
      this.add(`<image href="${escapeXml(href)}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${cid})"/>`);
    } else {
      this.add(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${this.p.light}" clip-path="url(#${cid})"/>`);
      this.add(txt(x + w / 2, y + h / 2 + Math.min(w, h) * 0.13, initials(this.d.fullName), { size: Math.round(Math.min(w, h) * 0.36), fill: this.p.text, weight: 700, anchor: 'middle' }));
    }
    return this;
  }

  /** Organization logo on a white tile (logos are designed for light backgrounds); initial when none. */
  logo(x: number, y: number, size: number, tile = true) {
    const href = safeImageHref(this.d.logoUrl);
    if (tile) this.add(`<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${Math.round(size * 0.22)}" fill="#FFFFFF"/>`);
    if (href) {
      const pad = tile ? Math.round(size * 0.1) : 0;
      this.add(`<image href="${escapeXml(href)}" x="${x + pad}" y="${y + pad}" width="${size - 2 * pad}" height="${size - 2 * pad}" preserveAspectRatio="xMidYMid meet"/>`);
    } else {
      this.add(txt(x + size / 2, y + size * 0.68, initials(this.d.orgName).slice(0, 1), { size: Math.round(size * 0.5), fill: this.p.text, weight: 800, anchor: 'middle' }));
    }
    return this;
  }

  /** QR code with a white quiet zone; module path rendered crisp. */
  qr(x: number, y: number, size: number) {
    const q = this.d.qr;
    this.add(`<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${Math.round(size * 0.06)}" fill="#FFFFFF"/>`);
    if (!q || q.size <= 0) return this;
    const n = q.size;
    const s = size / (n + 4);
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.data[r * n + c]) d += `M${c} ${r}h1v1h-1z`;
    this.add(`<path d="${d}" fill="#000000" shape-rendering="crispEdges" transform="translate(${x + 2 * s} ${y + 2 * s}) scale(${s})"/>`);
    return this;
  }

  field(x: number, y: number, label: string, value: string | null | undefined, o: { anchor?: 'start' | 'middle'; labelFill?: string; valueFill?: string; mono?: boolean; maxWidth?: number } = {}) {
    if (!value) return this;
    this.add(txt(x, y, label.toUpperCase(), { size: 15, fill: o.labelFill ?? MUTED, weight: 600, spacing: 1.5, anchor: o.anchor }));
    this.add(ftxt(x, y + 30, value, o.maxWidth ?? 220, 24, 14, { fill: o.valueFill ?? INK, weight: 700, family: o.mono === false ? SANS : MONO, anchor: o.anchor }));
    return this;
  }

  svg(bg: string, radius = 28): string {
    const cid = `${this.uid}-card`;
    const label = escapeXml(`${this.d.labels.title}: ${this.d.fullName}, ${this.d.orgName}`);
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${this.w} ${this.h}" width="${this.w}" height="${this.h}" role="img" aria-label="${label}">` +
      `<defs><clipPath id="${cid}"><rect width="${this.w}" height="${this.h}" rx="${radius}"/></clipPath>${this.defs.join('')}</defs>` +
      `<g clip-path="url(#${cid})"><rect width="${this.w}" height="${this.h}" fill="${bg}"/>${this.parts.join('')}</g>` +
      `<rect x="0.75" y="0.75" width="${this.w - 1.5}" height="${this.h - 1.5}" rx="${radius}" fill="none" stroke="#E5E7EB" stroke-width="1.5"/>` +
      `</svg>`
    );
  }
}

// ------------------------------------------------------------------ templates

type Tpl = (c: Card) => string;
const PW = 540;
const PH = 856;
const LW = 856;
const LH = 540;

const T: Record<IdCardTemplateId, Tpl> = {
  classic(c) {
    const { p, d } = c;
    c.add(`<rect width="${PW}" height="200" fill="${p.primary}"/>`);
    c.logo(36, 36, 68);
    c.add(ftxt(124, 76, d.orgName, 380, 32, 20, { fill: p.onPrimary, weight: 700 }));
    c.add(txt(124, 110, d.labels.title.toUpperCase(), { size: 17, fill: p.onPrimary, opacity: 0.85, spacing: 2.5, weight: 600 }));
    c.photo(165, 180, 210, 210, 'circle', { color: '#FFFFFF', width: 8 });
    c.add(ftxt(270, 452, d.fullName, 470, 40, 24, { weight: 700, anchor: 'middle' }));
    c.add(ftxt(270, 490, d.designation, 470, 24, 16, { fill: p.text, weight: 600, anchor: 'middle' }));
    c.add(ftxt(270, 522, d.department, 470, 20, 14, { fill: MUTED, anchor: 'middle' }));
    c.add(`<rect x="40" y="552" width="460" height="2" fill="${p.light}"/>`);
    c.field(48, 604, d.labels.code, d.employeeCode, { maxWidth: 250 });
    c.field(48, 690, d.labels.validUntil, d.validUntil, { mono: false, maxWidth: 250 });
    c.qr(334, 578, 168);
    c.add(`<rect y="${PH - 52}" width="${PW}" height="52" fill="${p.primary}"/>`);
    c.add(ftxt(270, PH - 19, `${d.serial} · ${d.labels.scan}`, 480, 16, 12, { fill: p.onPrimary, anchor: 'middle', opacity: 0.92 }));
    return c.svg('#FFFFFF');
  },

  modern(c) {
    const { p, d } = c;
    c.add(`<polygon points="0,0 ${PW},0 ${PW},270 0,350" fill="${p.dark}"/>`);
    c.add(`<polygon points="0,0 ${PW},0 ${PW},230 0,305" fill="${p.primary}"/>`);
    c.logo(36, 34, 60);
    c.add(ftxt(112, 66, d.orgName, 390, 28, 18, { fill: p.onPrimary, weight: 700 }));
    c.add(txt(112, 96, d.labels.title.toUpperCase(), { size: 15, fill: p.onPrimary, opacity: 0.85, spacing: 2.5, weight: 600 }));
    c.photo(44, 170, 196, 236, 'rounded', { color: '#FFFFFF', width: 8 });
    c.add(ftxt(44, 478, d.fullName, 452, 40, 24, { weight: 800 }));
    c.add(ftxt(44, 516, d.designation, 452, 24, 16, { fill: p.text, weight: 600 }));
    c.add(ftxt(44, 546, d.department, 452, 20, 14, { fill: MUTED }));
    c.field(44, 616, d.labels.code, d.employeeCode, { maxWidth: 250 });
    c.field(44, 700, d.labels.validUntil, d.validUntil, { mono: false, maxWidth: 250 });
    c.qr(330, 586, 170);
    c.add(`<rect x="44" y="796" width="72" height="8" rx="4" fill="${p.primary}"/>`);
    c.add(ftxt(496, 806, d.serial, 340, 15, 11, { fill: MUTED, anchor: 'end', family: MONO }));
    return c.svg('#FFFFFF');
  },

  minimal(c) {
    const { p, d } = c;
    c.add(`<rect width="${PW}" height="12" fill="${p.primary}"/>`);
    c.logo(40, 46, 52, false);
    c.add(ftxt(106, 82, d.orgName, 394, 26, 16, { weight: 700 }));
    c.add(txt(40, 140, d.labels.title.toUpperCase(), { size: 15, fill: MUTED, spacing: 3, weight: 600 }));
    c.photo(40, 168, 164, 196, 'rounded');
    c.add(ftxt(40, 430, d.fullName, 460, 38, 22, { weight: 700 }));
    c.add(ftxt(40, 466, d.designation, 460, 22, 15, { fill: p.text, weight: 600 }));
    c.add(ftxt(40, 496, d.department, 460, 19, 14, { fill: MUTED }));
    c.field(40, 572, d.labels.code, d.employeeCode, { maxWidth: 280 });
    c.field(40, 656, d.labels.validUntil, d.validUntil, { mono: false, maxWidth: 280 });
    c.add(`<rect x="364" y="560" width="140" height="140" rx="10" fill="none" stroke="${p.light}" stroke-width="2"/>`);
    c.qr(368, 564, 132);
    c.add(ftxt(434, 726, d.labels.scan, 150, 13, 10, { fill: MUTED, anchor: 'middle' }));
    c.add(`<rect x="40" y="772" width="460" height="1.5" fill="#E5E7EB"/>`);
    c.add(ftxt(40, 810, d.serial, 460, 15, 11, { fill: MUTED, family: MONO }));
    return c.svg('#FFFFFF');
  },

  bold(c) {
    const { p, d } = c;
    c.add(`<circle cx="${PW}" cy="0" r="270" fill="${p.dark}" opacity="0.35"/>`, `<circle cx="0" cy="${PH}" r="230" fill="${p.dark}" opacity="0.35"/>`);
    c.logo(36, 36, 64);
    c.add(ftxt(116, 74, d.orgName, 390, 30, 18, { fill: p.onPrimary, weight: 800 }));
    c.add(txt(116, 104, d.labels.title.toUpperCase(), { size: 15, fill: p.onPrimary, opacity: 0.8, spacing: 2.5, weight: 600 }));
    c.photo(160, 160, 220, 220, 'circle', { color: p.onPrimary, width: 6 });
    c.add(ftxt(270, 446, d.fullName, 470, 42, 24, { fill: p.onPrimary, weight: 800, anchor: 'middle' }));
    c.add(ftxt(270, 486, d.designation, 470, 24, 16, { fill: p.onPrimary, opacity: 0.92, weight: 600, anchor: 'middle' }));
    c.add(ftxt(270, 518, d.department, 470, 20, 14, { fill: p.onPrimary, opacity: 0.78, anchor: 'middle' }));
    c.add(`<rect x="32" y="560" width="476" height="246" rx="26" fill="#FFFFFF"/>`);
    c.field(60, 616, d.labels.code, d.employeeCode, { maxWidth: 220 });
    c.field(60, 700, d.labels.validUntil, d.validUntil, { mono: false, maxWidth: 220 });
    c.qr(300, 578, 190);
    c.add(ftxt(270, 838, d.serial, 470, 15, 11, { fill: p.onPrimary, opacity: 0.85, anchor: 'middle', family: MONO }));
    return c.svg(p.primary);
  },

  wave(c) {
    const { p, d } = c;
    c.add(`<path d="M0 0H${PW}V230C430 290 330 190 210 235S50 290 0 255Z" fill="${p.soft}"/>`);
    c.add(`<path d="M0 0H${PW}V200C420 255 320 165 200 205S40 255 0 225Z" fill="${p.primary}"/>`);
    c.logo(238, 30, 64);
    c.add(ftxt(270, 140, d.orgName, 470, 30, 18, { fill: p.onPrimary, weight: 700, anchor: 'middle' }));
    c.add(txt(270, 172, d.labels.title.toUpperCase(), { size: 15, fill: p.onPrimary, opacity: 0.85, spacing: 2.5, weight: 600, anchor: 'middle' }));
    c.add(`<circle cx="270" cy="345" r="113" fill="${p.primary}"/>`);
    c.photo(170, 245, 200, 200, 'circle', { color: '#FFFFFF', width: 8 });
    c.add(ftxt(270, 506, d.fullName, 470, 38, 22, { weight: 700, anchor: 'middle' }));
    c.add(ftxt(270, 542, d.designation, 470, 22, 15, { fill: p.text, weight: 600, anchor: 'middle' }));
    c.add(ftxt(270, 572, d.department, 470, 19, 14, { fill: MUTED, anchor: 'middle' }));
    c.field(140, 624, d.labels.code, d.employeeCode, { anchor: 'middle', maxWidth: 230 });
    c.field(400, 624, d.labels.validUntil, d.validUntil, { anchor: 'middle', mono: false, maxWidth: 230 });
    c.qr(205, 686, 130);
    c.add(ftxt(270, 840, d.serial, 470, 14, 10, { fill: MUTED, anchor: 'middle', family: MONO }));
    return c.svg('#FFFFFF');
  },

  sidebar(c) {
    const { p, d } = c;
    c.add(`<rect width="124" height="${PH}" fill="${p.primary}"/>`);
    c.logo(30, 36, 64);
    const org = fit(d.orgName, 640, 36, 20);
    c.add(txt(0, 0, org.text, { size: org.size, fill: p.onPrimary, weight: 800, anchor: 'middle', transform: `translate(74 ${PH / 2 + 50}) rotate(-90)` }));
    c.add(txt(152, 74, d.labels.title.toUpperCase(), { size: 15, fill: p.text, spacing: 3, weight: 700 }));
    c.photo(152, 104, 196, 230, 'rounded');
    c.add(ftxt(152, 398, d.fullName, 356, 36, 20, { weight: 800 }));
    c.add(ftxt(152, 434, d.designation, 356, 22, 15, { fill: p.text, weight: 600 }));
    c.add(ftxt(152, 464, d.department, 356, 19, 13, { fill: MUTED }));
    c.field(152, 524, d.labels.code, d.employeeCode, { maxWidth: 350 });
    c.field(152, 606, d.labels.validUntil, d.validUntil, { mono: false, maxWidth: 350 });
    c.qr(152, 664, 150);
    c.add(ftxt(318, 730, d.labels.scan, 190, 14, 10, { fill: MUTED }));
    c.add(ftxt(318, 756, d.serial, 190, 13, 9, { fill: MUTED, family: MONO }));
    return c.svg('#FFFFFF');
  },

  himalaya(c) {
    const { p, d } = c;
    const g = c.id('sky');
    c.defs.push(`<linearGradient id="${g}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p.dark}"/><stop offset="1" stop-color="${p.primary}"/></linearGradient>`);
    c.add(`<rect width="${PW}" height="300" fill="url(#${g})"/>`);
    c.add(`<circle cx="440" cy="78" r="30" fill="${p.onPrimary}" opacity="0.18"/>`);
    c.add(`<polygon points="0,232 70,160 128,205 210,102 292,196 352,138 432,214 492,170 ${PW},204 ${PW},300 0,300" fill="${p.soft}" opacity="0.45"/>`);
    c.add(`<polygon points="210,102 236,135 222,131 210,146 198,128 186,133" fill="#FFFFFF" opacity="0.7"/>`);
    c.add(`<polygon points="0,300 0,262 92,204 162,248 250,176 332,244 410,198 480,238 ${PW},218 ${PW},300" fill="#FFFFFF"/>`);
    c.logo(36, 34, 60);
    c.add(ftxt(110, 70, d.orgName, 300, 28, 17, { fill: p.onPrimary, weight: 700 }));
    c.add(txt(110, 100, d.labels.title.toUpperCase(), { size: 15, fill: p.onPrimary, opacity: 0.85, spacing: 2.5, weight: 600 }));
    c.photo(175, 210, 190, 190, 'circle', { color: '#FFFFFF', width: 8 });
    c.add(ftxt(270, 456, d.fullName, 470, 38, 22, { weight: 700, anchor: 'middle' }));
    c.add(ftxt(270, 492, d.designation, 470, 22, 15, { fill: p.text, weight: 600, anchor: 'middle' }));
    c.add(ftxt(270, 522, d.department, 470, 19, 14, { fill: MUTED, anchor: 'middle' }));
    c.field(52, 594, d.labels.code, d.employeeCode, { maxWidth: 260 });
    c.field(52, 676, d.labels.validUntil, d.validUntil, { mono: false, maxWidth: 260 });
    c.qr(338, 566, 164);
    c.add(ftxt(270, 786, d.serial, 470, 15, 11, { fill: MUTED, anchor: 'middle', family: MONO }));
    c.add(`<polygon points="0,${PH} 0,826 60,808 120,826 190,800 260,824 330,804 400,826 470,808 ${PW},822 ${PW},${PH}" fill="${p.primary}"/>`);
    return c.svg('#FFFFFF');
  },

  corporate(c) {
    const { p, d } = c;
    c.add(`<rect width="${LW}" height="110" fill="${p.primary}"/>`);
    c.logo(28, 22, 66);
    c.add(ftxt(112, 66, d.orgName, 500, 32, 18, { fill: p.onPrimary, weight: 700 }));
    c.add(ftxt(828, 64, d.labels.title.toUpperCase(), 200, 15, 11, { fill: p.onPrimary, opacity: 0.85, spacing: 2, weight: 600, anchor: 'end' }));
    c.photo(36, 140, 186, 226, 'rounded');
    c.add(ftxt(252, 178, d.fullName, 370, 36, 20, { weight: 800 }));
    c.add(ftxt(252, 214, d.designation, 370, 22, 15, { fill: p.text, weight: 600 }));
    c.add(ftxt(252, 244, d.department, 370, 19, 13, { fill: MUTED }));
    c.field(252, 304, d.labels.code, d.employeeCode, { maxWidth: 180 });
    c.field(448, 304, d.labels.validUntil, d.validUntil, { mono: false, maxWidth: 180 });
    c.qr(650, 140, 176);
    c.add(ftxt(738, 344, d.labels.scan, 190, 13, 10, { fill: MUTED, anchor: 'middle' }));
    c.add(`<rect y="${LH - 44}" width="${LW}" height="44" fill="${p.light}"/>`);
    c.add(ftxt(36, LH - 16, d.serial, 780, 15, 11, { fill: p.text, family: MONO }));
    return c.svg('#FFFFFF');
  },

  split(c) {
    const { p, d } = c;
    c.add(`<rect width="320" height="${LH}" fill="${p.primary}"/>`);
    c.add(`<circle cx="320" cy="${LH}" r="190" fill="${p.dark}" opacity="0.35"/>`, `<circle cx="0" cy="0" r="120" fill="${p.dark}" opacity="0.3"/>`);
    c.add(`<rect x="320" width="${LW - 320}" height="${LH}" fill="#FFFFFF"/>`);
    c.logo(36, 34, 58);
    c.add(ftxt(36, 136, d.orgName, 260, 26, 15, { fill: p.onPrimary, weight: 800 }));
    c.photo(70, 180, 180, 180, 'circle', { color: p.onPrimary, width: 6 });
    c.add(ftxt(160, 420, d.employeeCode, 260, 26, 16, { fill: p.onPrimary, weight: 700, anchor: 'middle', family: MONO }));
    c.add(txt(356, 72, d.labels.title.toUpperCase(), { size: 15, fill: p.text, spacing: 3, weight: 700 }));
    c.add(ftxt(356, 128, d.fullName, 470, 40, 22, { weight: 800 }));
    c.add(ftxt(356, 166, d.designation, 470, 23, 15, { fill: p.text, weight: 600 }));
    c.add(ftxt(356, 196, d.department, 470, 19, 13, { fill: MUTED }));
    c.field(356, 270, d.labels.validUntil, d.validUntil, { mono: false, maxWidth: 260 });
    c.qr(640, 250, 180);
    c.add(ftxt(356, 400, d.labels.scan, 260, 14, 10, { fill: MUTED }));
    c.add(ftxt(356, 476, d.serial, 260, 15, 10, { fill: MUTED, family: MONO }));
    return c.svg('#FFFFFF');
  },

  elegant(c) {
    const { p, d } = c;
    c.add(`<rect x="18" y="18" width="${LW - 36}" height="${LH - 36}" rx="20" fill="none" stroke="${p.primary}" stroke-width="3"/>`);
    c.add(`<rect x="28" y="28" width="${LW - 56}" height="${LH - 56}" rx="14" fill="none" stroke="${p.primary}" stroke-width="1" opacity="0.5"/>`);
    c.logo(LW / 2 - 28, 46, 56, false);
    c.add(ftxt(LW / 2, 136, d.orgName, 700, 32, 18, { family: SERIF, weight: 700, fill: p.dark, anchor: 'middle' }));
    c.add(txt(LW / 2, 166, d.labels.title.toUpperCase(), { size: 14, fill: p.text, spacing: 4, weight: 600, anchor: 'middle' }));
    c.add(`<rect x="${LW / 2 - 50}" y="182" width="100" height="2" fill="${p.primary}"/>`);
    c.photo(90, 232, 170, 170, 'circle', { color: p.primary, width: 3 });
    c.add(ftxt(296, 270, d.fullName, 320, 34, 20, { family: SERIF, weight: 700 }));
    c.add(ftxt(296, 304, d.designation, 320, 21, 14, { fill: p.text, weight: 600 }));
    c.add(ftxt(296, 332, d.department, 320, 18, 13, { fill: MUTED }));
    c.field(296, 382, d.labels.code, d.employeeCode, { maxWidth: 140 });
    c.field(446, 382, d.labels.validUntil, d.validUntil, { mono: false, maxWidth: 190 });
    c.qr(650, 232, 160);
    c.add(ftxt(LW / 2, 494, d.serial, 700, 13, 10, { fill: MUTED, anchor: 'middle', family: MONO }));
    return c.svg('#FFFFFF', 30);
  },
};

let seq = 0;
/** Render an ID card as a standalone SVG document string. */
export function renderIdCardSvg(data: IdCardData, opts: IdCardOptions = {}): string {
  const template = isIdCardTemplate(opts.template) ? opts.template : DEFAULT_ID_CARD_TEMPLATE;
  const landscape = idCardOrientation(template) === 'landscape';
  const uid = (opts.uid ?? `idc${++seq}`).replace(/[^A-Za-z0-9_-]/g, '');
  const card = new Card(landscape ? LW : PW, landscape ? LH : PH, uid, data, brandPalette(opts.brandColor));
  return T[template](card);
}

/** Sample person for template previews (admin gallery). */
export const SAMPLE_ID_CARD: Omit<IdCardData, 'orgName' | 'logoUrl' | 'qr' | 'labels'> = {
  fullName: 'Sita Sharma',
  designation: 'Accounts Officer',
  department: 'Finance',
  employeeCode: 'HT-014',
  serial: 'HT-014-MX7AJCJ2',
  validUntil: '18 Mangsir 2084',
  photoUrl: null,
};
