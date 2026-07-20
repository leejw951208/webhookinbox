import { prisma } from "../prisma.js";

export async function sweepExpired(now = new Date()): Promise<number> {
  // onDelete: Cascade on Request removes child rows automatically.
  const res = await prisma.endpoint.deleteMany({
    where: { expiresAt: { lte: now } },
  });
  return res.count;
}

export function startSweeper(intervalMs = 60_000): () => void {
  const timer = setInterval(() => {
    sweepExpired().catch((err) => console.error("sweep failed", err));
  }, intervalMs);
  return () => clearInterval(timer);
}
