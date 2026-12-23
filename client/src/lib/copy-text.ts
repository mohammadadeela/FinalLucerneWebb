/** Copies text, and says whether it did. Browsers give the modern way (navigator.clipboard) only to
 *  https pages; everywhere else the older way does it. */
export async function copyText(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    /* fall through to the older way */
  }
  try {
    const field = document.createElement("textarea");
    field.value = value;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.opacity = "0";
    // Inside an open dialog the field goes in the dialog: it holds the focus and would take it back.
    (document.activeElement?.closest('[role="dialog"]') ?? document.body).appendChild(field);
    field.select();
    const ok = document.execCommand("copy");
    field.remove();
    return ok;
  } catch {
    return false;
  }
}
