const FIRST = 0xac00;
const INITIALS = Array.from("ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ");
const VOWELS = Array.from("ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ");
const FINALS = ["", ..."ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ"];
/** Letters that are typed as two. */
const PAIRS: Record<string, string> = {
  ㄳ: "ㄱㅅ", ㄵ: "ㄴㅈ", ㄶ: "ㄴㅎ", ㄺ: "ㄹㄱ", ㄻ: "ㄹㅁ", ㄼ: "ㄹㅂ", ㄽ: "ㄹㅅ", ㄾ: "ㄹㅌ", ㄿ: "ㄹㅍ",
  ㅀ: "ㄹㅎ", ㅄ: "ㅂㅅ", ㅘ: "ㅗㅏ", ㅙ: "ㅗㅐ", ㅚ: "ㅗㅣ", ㅝ: "ㅜㅓ", ㅞ: "ㅜㅔ", ㅟ: "ㅜㅣ", ㅢ: "ㅡㅣ",
};

/**
 * The letters in the order they are typed, so that a syllable that is not finished yet already
 * finds its word: 젬 on the way to 제목.
 */
export function typedLetters(text: string): string {
  let result = "";
  for (const letter of text.toLowerCase().replace(/\s+/g, "")) {
    const code = letter.charCodeAt(0) - FIRST;
    const parts =
      code >= 0 && code < 11172
        ? [INITIALS[Math.floor(code / 588)], VOWELS[Math.floor((code % 588) / 28)], FINALS[code % 28]]
        : [letter];
    for (const part of parts) result += PAIRS[part] ?? part;
  }
  return result;
}

/** How well words fit what was typed: 0 for not at all. Starts of words count more. */
export function fits(query: string, words: readonly string[]): number {
  const typed = typedLetters(query);
  if (!typed) return 1;
  let best = 0;
  for (const word of words) {
    const letters = typedLetters(word);
    if (letters === typed) return 4;
    if (letters.startsWith(typed)) best = Math.max(best, 3);
    else if (letters.includes(typed)) best = Math.max(best, 2);
  }
  return best;
}
