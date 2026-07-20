export function tryParseJson(raw: string | null): { pretty: string; isJson: boolean } {
  if (raw == null || raw === "") return { pretty: "", isJson: false };
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      return { pretty: JSON.stringify(parsed, null, 2), isJson: true };
    }
    return { pretty: raw, isJson: false };
  } catch {
    return { pretty: raw, isJson: false };
  }
}
