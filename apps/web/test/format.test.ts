import { describe, it, expect } from "vitest";
import { tryParseJson } from "../src/lib/format.js";

describe("tryParseJson", () => {
  it("pretty-prints valid json", () => {
    const r = tryParseJson('{"a":1}');
    expect(r.isJson).toBe(true);
    expect(r.pretty).toBe('{\n  "a": 1\n}');
  });
  it("returns raw for non-json", () => {
    const r = tryParseJson("hello");
    expect(r.isJson).toBe(false);
    expect(r.pretty).toBe("hello");
  });
  it("handles null", () => {
    expect(tryParseJson(null)).toEqual({ pretty: "", isJson: false });
  });
});
