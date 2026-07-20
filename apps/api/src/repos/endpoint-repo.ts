import { prisma } from "../prisma.js";
import { config } from "../config.js";
import { generateToken } from "../token.js";

export interface EndpointDTO {
  token: string;
  url: string;
  createdAt: string;
  expiresAt: string;
}

function toDTO(e: { token: string; createdAt: Date; expiresAt: Date }): EndpointDTO {
  return {
    token: e.token,
    url: `${config.publicBaseUrl}/e/${e.token}`,
    createdAt: e.createdAt.toISOString(),
    expiresAt: e.expiresAt.toISOString(),
  };
}

export async function createEndpoint(ownerSession: string): Promise<EndpointDTO> {
  const expiresAt = new Date(Date.now() + config.ttlHours * 3600 * 1000);
  const e = await prisma.endpoint.create({
    data: { token: generateToken(), expiresAt, ownerSession },
  });
  return toDTO(e);
}

export async function getEndpointByToken(token: string) {
  return prisma.endpoint.findUnique({
    where: { token },
    select: { id: true, token: true, expiresAt: true },
  });
}

export async function getEndpointMeta(token: string): Promise<EndpointDTO | null> {
  const e = await prisma.endpoint.findUnique({ where: { token } });
  if (!e || e.expiresAt.getTime() <= Date.now()) return null;
  return toDTO(e);
}

export async function listEndpointsBySession(ownerSession: string): Promise<EndpointDTO[]> {
  const rows = await prisma.endpoint.findMany({
    where: { ownerSession, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
  });
  return rows.map(toDTO);
}
