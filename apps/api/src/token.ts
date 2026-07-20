import { customAlphabet } from "nanoid";

const ALPHABET =
  "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

export function generateToken(length = 10): string {
  if (length < 8) throw new Error("token length must be >= 8");
  return customAlphabet(ALPHABET, length)();
}
