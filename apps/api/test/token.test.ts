import { describe, it, expect } from "vitest";
import { generateToken } from "../src/token.js";

describe("generateToken", () => {
  it("is base62 and default length 10", () => {
    const t = generateToken();
    expect(t).toMatch(/^[0-9A-Za-z]{10}$/);
  });

  it("honors a custom length >= 8", () => {
    expect(generateToken(8)).toHaveLength(8);
  });

  it("is effectively unique across many calls", () => {
    const set = new Set(Array.from({ length: 5000 }, () => generateToken()));
    expect(set.size).toBe(5000);
  });

  it("throws for length < 8", () => {
    expect(() => generateToken(7)).toThrow("token length must be >= 8");
  });
});
