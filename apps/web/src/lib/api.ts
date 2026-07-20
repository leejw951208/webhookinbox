export interface EndpointDTO { token: string; url: string; createdAt: string; expiresAt: string }
export interface RequestDTO {
  id: string; method: string; path: string;
  query: Record<string, unknown>; headers: Record<string, unknown>;
  body: string | null; bodyTruncated: boolean;
  contentType: string | null; sourceIp: string | null; receivedAt: string;
}

export const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "http://localhost:4000";

export async function createEndpoint(): Promise<EndpointDTO> {
  const res = await fetch(`${API_BASE}/api/endpoints`, { method: "POST", credentials: "include" });
  if (!res.ok) throw new Error(`createEndpoint failed: ${res.status}`);
  return res.json();
}

export async function getEndpoint(token: string): Promise<EndpointDTO> {
  const res = await fetch(`${API_BASE}/api/endpoints/${token}`, { credentials: "include" });
  if (!res.ok) throw new Error(`getEndpoint failed: ${res.status}`);
  return res.json();
}

export async function getRequests(token: string): Promise<RequestDTO[]> {
  const res = await fetch(`${API_BASE}/api/endpoints/${token}/requests`, { credentials: "include" });
  if (!res.ok) throw new Error(`getRequests failed: ${res.status}`);
  return res.json();
}

export function streamUrl(token: string): string {
  return `${API_BASE}/api/endpoints/${token}/stream`;
}
