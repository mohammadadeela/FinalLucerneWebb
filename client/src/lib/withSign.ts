/**
 * An amount that may be below zero (a loss, money given back): "-₪55.00", with the sign on the
 * left inside an Arabic line too. `text` writes the amount itself.
 */
export const withSign = (n: number, text: (amount: number) => string): string =>
  n < -0.004 ? `\u2066-${text(Math.abs(n))}\u2069` : text(Math.abs(n));
