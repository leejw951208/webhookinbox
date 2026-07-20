"use client";
import { useEffect, useState } from "react";
import { getEndpoint, getRequests, streamUrl, type EndpointDTO, type RequestDTO } from "@/lib/api";
import { tryParseJson } from "@/lib/format";

export default function InboxClient({ token }: { token: string }) {
  const [ep, setEp] = useState<EndpointDTO | null>(null);
  const [requests, setRequests] = useState<RequestDTO[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    getEndpoint(token).then(setEp).catch(() => setGone(true));
    getRequests(token)
      .then((rows) =>
        setRequests((prev) => {
          const byId = new Map<string, RequestDTO>();
          for (const r of [...prev, ...rows]) byId.set(r.id, r); // prev = any SSE items already arrived
          return Array.from(byId.values())
            .sort((a, b) => (a.receivedAt < b.receivedAt ? 1 : a.receivedAt > b.receivedAt ? -1 : 0))
            .slice(0, 100);
        }),
      )
      .catch(() => setGone(true));
  }, [token]);

  useEffect(() => {
    const es = new EventSource(streamUrl(token), { withCredentials: true });
    es.onmessage = (evt) => {
      const dto = JSON.parse(evt.data) as RequestDTO;
      setRequests((prev) => (prev.some((r) => r.id === dto.id) ? prev : [dto, ...prev].slice(0, 100)));
    };
    es.onerror = () => { /* EventSource auto-reconnects */ };
    return () => es.close();
  }, [token]);

  if (gone) return <main style={{ padding: 40 }}><h2>This inbox has expired or does not exist.</h2></main>;

  const active = requests.find((r) => r.id === selected) ?? requests[0] ?? null;

  return (
    <main style={{ display: "flex", gap: 16, padding: 16, height: "100vh", boxSizing: "border-box" }}>
      <section style={{ width: 320, overflow: "auto", borderRight: "1px solid #eee" }}>
        <h3 style={{ margin: "0 0 8px" }}>Inbox</h3>
        {ep && <p style={{ fontSize: 12, color: "#666" }}>Expires {new Date(ep.expiresAt).toLocaleString()}</p>}
        {requests.length === 0 && <p style={{ color: "#999" }}>Waiting for requests…</p>}
        {requests.map((r) => (
          <div key={r.id} onClick={() => setSelected(r.id)}
            style={{ padding: 8, cursor: "pointer",
              background: (active?.id === r.id) ? "#eef" : "transparent", borderRadius: 6 }}>
            <strong>{r.method}</strong> <span>{r.path}</span>
            <div style={{ fontSize: 11, color: "#888" }}>{new Date(r.receivedAt).toLocaleTimeString()}</div>
          </div>
        ))}
      </section>

      <section style={{ flex: 1, overflow: "auto" }}>
        {!active ? <p style={{ color: "#999" }}>Select a request.</p> : (
          <div>
            <h3>{active.method} {active.path}</h3>
            <p style={{ fontSize: 12, color: "#666" }}>
              {new Date(active.receivedAt).toLocaleString()} · from {active.sourceIp ?? "unknown"}
              {active.bodyTruncated && " · body truncated"}
            </p>
            <Block title="Query" obj={active.query} />
            <Block title="Headers" obj={active.headers} />
            <BodyBlock body={active.body} />
          </div>
        )}
      </section>
    </main>
  );
}

function Block({ title, obj }: { title: string; obj: Record<string, unknown> }) {
  return (
    <details open>
      <summary style={{ fontWeight: 600 }}>{title}</summary>
      <pre style={preStyle}>{JSON.stringify(obj, null, 2)}</pre>
    </details>
  );
}

function BodyBlock({ body }: { body: string | null }) {
  const { pretty, isJson } = tryParseJson(body);
  return (
    <details open>
      <summary style={{ fontWeight: 600 }}>Body {isJson && <span style={{ color: "#888" }}>(JSON)</span>}</summary>
      <pre style={preStyle}>{pretty || "(empty)"}</pre>
    </details>
  );
}

const preStyle: React.CSSProperties = {
  background: "#0b1021", color: "#d6e2ff", padding: 12, borderRadius: 8, overflow: "auto",
};
