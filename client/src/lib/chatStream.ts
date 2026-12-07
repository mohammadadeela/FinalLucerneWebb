/* Reads Lucy's answer while it is being written.
 *
 * The server answers /api/chat with a stream of lines, each "data: {json}":
 *   delta   the next words of the answer
 *   reset   forget the words shown so far (Lucy went to look something up first)
 *   final   the finished answer: text, product cards, buttons
 *   error   it could not be answered
 * The lines arrive in pieces of any size (a piece can end in the middle of a line, or in the
 * middle of an Arabic letter), so they are put back together here before being read.
 */

export type ChatStreamEvent =
  | { type: "delta"; text: string }
  | { type: "reset" }
  | { type: "final"; [key: string]: any }
  | { type: "error" };

export async function readChatStream(res: Response, onEvent: (event: ChatStreamEvent) => void, onBytes?: () => void): Promise<void> {
  if (!res.body) throw new Error("no stream");
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const read = (line: string) => {
    if (!line.startsWith("data:")) return;
    const event = JSON.parse(line.slice(5));
    if (event && typeof event.type === "string") onEvent(event);
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    onBytes?.();
    buffer += decoder.decode(value, { stream: true });
    let cut: number;
    while ((cut = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, cut).trim();
      buffer = buffer.slice(cut + 1);
      if (line) read(line);
    }
  }
  buffer += decoder.decode();
  if (buffer.trim()) read(buffer.trim());
}
