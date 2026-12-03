import { describe, expect, it } from 'vitest';
import { ID_CARD_TEMPLATES, brandPalette, contrastRatio, normalizeHexColor, renderIdCardSvg, safeImageHref, SAMPLE_ID_CARD, type IdCardData } from '../src';

const labels = { title: 'Employee ID', code: 'Code', validUntil: 'Valid until', scan: 'Scan to verify' };
const qr = { size: 21, data: Array.from({ length: 441 }, (_, i) => (i * 7) % 3 === 0) };
const base: IdCardData = { ...SAMPLE_ID_CARD, orgName: 'Himalayan Traders', logoUrl: 'https://api.example.com/v1/public/orgs/x/logo', qr, labels };

describe('brand colour', () => {
  it('normalizes hex input', () => {
    expect(normalizeHexColor('#5b2ca0')).toBe('#5B2CA0');
    expect(normalizeHexColor('abc')).toBe('#AABBCC');
    expect(normalizeHexColor('red')).toBeNull();
    expect(normalizeHexColor('#12345')).toBeNull();
  });
  it('keeps text readable for light and dark brand colours', () => {
    for (const c of ['#FACC15', '#FFFFFF', '#0EA5E9', '#5B2CA0', '#000000', '#16A34A']) {
      const p = brandPalette(c);
      expect(contrastRatio(p.onPrimary, p.primary)).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(p.text, '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
    }
    expect(brandPalette(null).primary).toBe('#5B2CA0');
  });
});

describe('ID card templates', () => {
  it('has 10 templates and each renders a complete SVG with resolvable references', () => {
    expect(ID_CARD_TEMPLATES).toHaveLength(10);
    for (const t of ID_CARD_TEMPLATES) {
      const svg = renderIdCardSvg(base, { template: t.id, brandColor: '#0E7490', uid: `t-${t.id}` });
      expect(svg.startsWith('<svg')).toBe(true);
      expect(svg.endsWith('</svg>')).toBe(true);
      expect(svg).toContain(t.orientation === 'portrait' ? 'viewBox="0 0 540 856"' : 'viewBox="0 0 856 540"');
      for (const [, id] of svg.matchAll(/url\(#([^)]+)\)/g)) expect(svg).toContain(`id="${id}"`);
      expect(svg).toContain('Sita Sharma');
      expect(svg).toContain('HT-014');
      expect(svg).toContain('shape-rendering="crispEdges"');
      expect(svg).not.toMatch(/&(?!amp;|lt;|gt;|quot;|apos;)/);
    }
  });
  it('escapes text and rejects unsafe image URLs', () => {
    const svg = renderIdCardSvg({ ...base, fullName: '<script>alert(1)</script> & "x"', photoUrl: 'javascript:alert(1)', logoUrl: 'data:image/svg+xml;base64,PHN2Zz4=' });
    expect(svg).not.toContain('<script');
    expect(svg).toContain('&lt;script&gt;');
    expect(svg).not.toContain('javascript:');
    expect(svg).not.toContain('image/svg+xml');
    expect(safeImageHref('data:image/png;base64,iVBORw0KGgo=')).not.toBeNull();
    expect(safeImageHref('https://x.test/a.png" onload="x')).toBeNull();
  });
  it('falls back to the default template, fits long names and keeps ids unique per card', () => {
    const a = renderIdCardSvg({ ...base, fullName: 'Ramchandra Bahadur Shrestha Thapa Magar Gurung Tamang Rai Limbu' }, { template: 'nope', uid: 'a' });
    expect(a).toContain('viewBox="0 0 540 856"');
    expect(a).toContain('…');
    const b = renderIdCardSvg(base, { uid: 'b' });
    expect(a).toContain('id="a-card"');
    expect(b).toContain('id="b-card"');
    expect(b).not.toContain('id="a-card"');
  });
  it('renders Nepali names and initials when there is no photo', () => {
    const svg = renderIdCardSvg({ ...base, fullName: 'सीता शर्मा', photoUrl: null, logoUrl: null, qr: null }, { template: 'wave' });
    expect(svg).toContain('सीता शर्मा');
    expect(svg).not.toContain('<image');
  });
});
