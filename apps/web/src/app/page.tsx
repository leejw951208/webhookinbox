"use client";
import { useState } from "react";
import Link from "next/link";
import { createEndpoint, type EndpointDTO } from "@/lib/api";

export default function Home() {
  const [ep, setEp] = useState<EndpointDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onCreate() {
    setLoading(true); setError(null);
    try { setEp(await createEndpoint()); }
    catch (e) { setError((e as Error).message); }
    finally { setLoading(false); }
  }

  return (
    <main style={{ maxWidth: 720, margin: "60px auto", padding: "0 20px" }}>
      <h1>WebhookInbox</h1>
      <p>Get a temporary URL, point your webhook at it, watch requests arrive live.</p>
      <button onClick={onCreate} disabled={loading}>
        {loading ? "Creating…" : "Create inbox URL"}
      </button>
      {error && <p style={{ color: "crimson" }}>{error}</p>}
      {ep && (
        <div style={{ marginTop: 24 }}>
          <code style={{ background: "#f4f4f5", padding: "6px 10px", borderRadius: 6 }}>{ep.url}</code>
          <button style={{ marginLeft: 8 }} onClick={() => navigator.clipboard.writeText(ep.url)}>Copy</button>
          <p style={{ marginTop: 12 }}>
            <Link href={`/e/${ep.token}`}>Open dashboard →</Link>
          </p>
          <p style={{ color: "#666", fontSize: 13 }}>
            Expires {new Date(ep.expiresAt).toLocaleString()}
          </p>
        </div>
      )}
    </main>
  );
}
