/** A new barcode: digits alone (the end of the time, then four at random), so it always prints and scans cleanly. */
export const newBarcode = (): string => `${Date.now().toString().slice(-8)}${Math.floor(Math.random() * 10000).toString().padStart(4, "0")}`;
