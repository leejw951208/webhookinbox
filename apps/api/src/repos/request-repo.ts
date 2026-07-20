import { prisma } from "../prisma.js";

export const MAX_BODY_BYTES = 262144; // 256 KB
export const MAX_REQUESTS_PER_ENDPOINT = 100;

export interface SaveRequestInput {
  endpointId: string;
  method: string;
  path: string;
  query: Record<string, unknown>;
  headers: Record<string, unknown>;
  body: string | null;
  contentType: string | null;
  sourceIp: string | null;
}

export interface RequestDTO {
  id: string;
  method: string;
  path: string;
  query: Record<string, unknown>;
  headers: Record<string, unknown>;
  body: string | null;
  bodyTruncated: boolean;
  contentType: string | null;
  sourceIp: string | null;
  receivedAt: string;
}

export function truncateBody(raw: string | null): { body: string | null; truncated: boolean } {
  if (raw == null) return { body: null, truncated: false };
  const buf = Buffer.from(raw, "utf8");
  if (buf.length <= MAX_BODY_BYTES) return { body: raw, truncated: false };
  let end = MAX_BODY_BYTES;
  // If we cut mid-character, walk back off any UTF-8 continuation bytes (0b10xxxxxx).
  while (end > 0 && (buf[end]! & 0xc0) === 0x80) end--;
  return { body: buf.subarray(0, end).toString("utf8"), truncated: true };
}

export async function saveRequest(input: SaveRequestInput): Promise<RequestDTO> {
  const { body, truncated } = truncateBody(input.body);
  const row = await prisma.request.create({
    data: {
      endpointId: input.endpointId,
      method: input.method,
      path: input.path,
      query: input.query as object,
      headers: input.headers as object,
      body,
      bodyTruncated: truncated,
      contentType: input.contentType,
      sourceIp: input.sourceIp,
    },
  });

  // Rollover: delete anything older than the newest N.
  const survivors = await prisma.request.findMany({
    where: { endpointId: input.endpointId },
    orderBy: [{ receivedAt: "desc" }, { id: "desc" }],
    take: MAX_REQUESTS_PER_ENDPOINT,
    select: { id: true },
  });
  await prisma.request.deleteMany({
    where: { endpointId: input.endpointId, id: { notIn: survivors.map((s) => s.id) } },
  });

  return toDTO(row);
}

export async function listRequests(endpointId: string): Promise<RequestDTO[]> {
  const rows = await prisma.request.findMany({
    where: { endpointId },
    orderBy: [{ receivedAt: "desc" }, { id: "desc" }],
    take: MAX_REQUESTS_PER_ENDPOINT,
  });
  return rows.map(toDTO);
}

function toDTO(r: {
  id: string; method: string; path: string; query: unknown; headers: unknown;
  body: string | null; bodyTruncated: boolean; contentType: string | null;
  sourceIp: string | null; receivedAt: Date;
}): RequestDTO {
  return {
    id: r.id,
    method: r.method,
    path: r.path,
    query: (r.query ?? {}) as Record<string, unknown>,
    headers: (r.headers ?? {}) as Record<string, unknown>,
    body: r.body,
    bodyTruncated: r.bodyTruncated,
    contentType: r.contentType,
    sourceIp: r.sourceIp,
    receivedAt: r.receivedAt.toISOString(),
  };
}
