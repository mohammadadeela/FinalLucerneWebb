/** The Postgres error number. Drizzle wraps the driver's own error one level down (err.cause). */
export function pgErrorCode(err: any): string {
  return String(err?.code || err?.cause?.code || "");
}

/** A row with the same unique value (an email, a code) is already there. */
export function isDuplicate(err: unknown): boolean {
  return pgErrorCode(err) === "23505";
}

/** Something that is no id where an id belongs: letters ("/api/products/abc"), or a number longer than any id. */
export function isNoSuchId(err: unknown): boolean {
  return ["22P02", "22003"].includes(pgErrorCode(err));
}
