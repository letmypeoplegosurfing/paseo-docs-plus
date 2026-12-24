/** Not every React Native version has a fast way to encode bytes, and `btoa` takes text. */
export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  // Too many arguments at once overflow the stack.
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return btoa(binary);
}
