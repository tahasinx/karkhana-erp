export const RATE_ONE = 1_000_000;

/** Foreign minor units to paisa, rounded half up. BigInt keeps the product exact. */
export function toBase(amount: number, rate: number) {
  return Number((BigInt(amount) * BigInt(rate) + BigInt(RATE_ONE / 2)) / BigInt(RATE_ONE));
}
/** Paisa to foreign minor units. Used only to suggest prices. */
export const fromBase = (paisa: number, rate: number) => Math.round((paisa * RATE_ONE) / rate);

export type Priced = { qty: number; unitPrice: number; vatRate: number };
/** VAT is rounded per line, so every document and every part delivery adds up the same way. */
export function price(lines: Priced[]) {
  let net = 0, vat = 0;
  for (const l of lines) {
    const amount = l.qty * l.unitPrice;
    net += amount;
    vat += Math.round((amount * l.vatRate) / 10_000);
  }
  return { net, vat, total: net + vat };
}
