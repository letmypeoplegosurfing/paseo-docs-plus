import { toBase64 } from "./base64";
import type { PostToFrame } from "./document-frame";

/** A message to the frame can hold 4 MB. A multiple of 3 bytes gives base64 without padding. */
const PART_BYTES = 2_100_000;

export function sendBytes(bytes: Uint8Array, post: PostToFrame) {
  for (let index = 0; index === 0 || index * PART_BYTES < bytes.length; index += 1) {
    const end = (index + 1) * PART_BYTES;
    post({
      type: "part",
      index,
      data: toBase64(bytes.subarray(index * PART_BYTES, end)),
      last: end >= bytes.length,
    });
  }
}

/** For the frame's script: `onBytes(listener)` receives what `sendBytes` sends, as a blob. */
export const RECEIVE_BYTES = `
const fromBase64 = (text) => Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));
const onBytes = (listener) => {
  let parts = [];
  onMessage(({ type, index, data, last }) => {
    if (type !== "part") return;
    if (index === 0) parts = [];
    parts.push(fromBase64(data));
    if (!last) return;
    const file = new Blob(parts);
    parts = [];
    listener(file);
  });
};`;
