import type { RequestDTO } from "../repos/request-repo.js";

type Listener = (dto: RequestDTO) => void;

export class Hub {
  private channels = new Map<string, Set<Listener>>();

  subscribe(token: string, listener: Listener): () => void {
    let set = this.channels.get(token);
    if (!set) {
      set = new Set();
      this.channels.set(token, set);
    }
    set.add(listener);
    return () => {
      set!.delete(listener);
      if (set!.size === 0) this.channels.delete(token);
    };
  }

  publish(token: string, dto: RequestDTO): void {
    const set = this.channels.get(token);
    if (!set) return;
    for (const l of set) l(dto);
  }
}
