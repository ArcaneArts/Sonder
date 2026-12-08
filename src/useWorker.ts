import { useEffect, useRef } from "react";

// Request and reply with a module worker: each request gets an id and resolves with its reply.
export function useWorker(make: () => Worker) {
  const worker = useRef<Worker | null>(null);
  const pending = useRef(new Map<number, (data: any) => void>());
  const next = useRef(0);
  useEffect(() => {
    const w = make();
    w.onmessage = (e) => {
      pending.current.get(e.data.id)?.(e.data);
      pending.current.delete(e.data.id);
    };
    w.onerror = (e) => {
      for (const done of pending.current.values())
        done({ error: e.message || "The worker stopped." });
      pending.current.clear();
    };
    worker.current = w;
    return () => w.terminate();
  }, []);
  return (body: object) =>
    new Promise<any>((resolve, reject) => {
      const id = ++next.current;
      pending.current.set(id, (data) =>
        data.error ? reject(Error(data.error)) : resolve(data),
      );
      worker.current?.postMessage({ id, ...body });
    });
}
