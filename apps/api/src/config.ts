function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env var: ${name}`);
  return v;
}

export const config = {
  port: Number(process.env.API_PORT ?? 4000),
  publicBaseUrl: required("PUBLIC_BASE_URL"),
  webOrigin: required("WEB_ORIGIN"),
  ttlHours: Number(process.env.ENDPOINT_TTL_HOURS ?? 48),
};
