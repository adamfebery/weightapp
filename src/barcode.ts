/** Validates the check digit of an EAN-8, UPC-A or EAN-13 code. */
export function isValidBarcode(code: string): boolean {
  if (!/^(\d{8}|\d{12}|\d{13})$/.test(code)) return false;
  const digits = [...code].map(Number);
  const check = digits.pop()!;
  const sum = digits.reverse().reduce((total, d, i) => total + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

/** UPC-A is EAN-13 with a leading zero, so store both the same way. */
export function normaliseBarcode(code: string): string {
  const trimmed = code.replace(/\s/g, '');
  return trimmed.length === 12 ? `0${trimmed}` : trimmed;
}
