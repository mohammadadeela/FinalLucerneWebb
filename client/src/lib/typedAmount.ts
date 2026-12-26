/** What was typed in a money field: figures and one point only; Arabic figures become the ones the shop prints. */
export const typedAmount = (typed: string) =>
  typed
    .replace(/[٠-٩]/g, (figure) => String(figure.charCodeAt(0) - 0x660))
    .replace(/٫/g, ".")
    .replace(/[^0-9.]/g, "")
    .replace(/^([^.]*\.)(.*)$/, (_all, whole: string, rest: string) => whole + rest.replace(/\./g, ""));
