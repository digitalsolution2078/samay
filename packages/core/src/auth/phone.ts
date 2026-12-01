/**
 * Phone number normalisation to E.164. Nepal (+977) is the default country.
 * Nepal mobile numbers are 10 digits starting with 9 (e.g. 98XXXXXXXX, 97XXXXXXXX, 96XXXXXXXX).
 * International numbers must be supplied with a leading '+' and are validated for E.164 shape only.
 */
export function normalizePhone(input: string, defaultCountryCode = '977'): { e164: string; isNepalMobile: boolean } | null {
  const raw = input.replace(/[\s\-().]/g, '').replace(/^00/, '+');
  const digitsOnly = raw.replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d)));
  if (digitsOnly.startsWith('+')) {
    if (!/^\+[1-9]\d{6,14}$/.test(digitsOnly)) return null;
    const isNp = digitsOnly.startsWith('+977');
    if (isNp && !/^\+9779[678]\d{8}$/.test(digitsOnly)) return null;
    return { e164: digitsOnly, isNepalMobile: isNp };
  }
  if (defaultCountryCode === '977') {
    const local = digitsOnly.replace(/^977/, '');
    if (/^9[678]\d{8}$/.test(local)) return { e164: `+977${local}`, isNepalMobile: true };
    return null;
  }
  if (!/^\d{6,14}$/.test(digitsOnly)) return null;
  return { e164: `+${defaultCountryCode}${digitsOnly.replace(/^0/, '')}`, isNepalMobile: false };
}

export function maskPhone(e164: string): string {
  return e164.length > 6 ? `${e164.slice(0, 4)}${'•'.repeat(e164.length - 7)}${e164.slice(-3)}` : '•••';
}

export function maskEmail(email: string): string {
  const [u, d] = email.split('@');
  if (!u || !d) return '•••';
  return `${u.slice(0, 1)}${'•'.repeat(Math.max(1, u.length - 1))}@${d}`;
}
