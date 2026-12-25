/** The Postgres error number. Drizzle wraps the driver's own error one level down (err.cause). */
export function pgErrorCode(err: any): string {
  return String(err?.code || err?.cause?.code || "");
}

/** A row with the same unique value (an email, a code) is already there. */
export function isDuplicate(err: unknown): boolean {
  return pgErrorCode(err) === "23505";
}
