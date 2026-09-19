/**
 * Hybrid-logical-clock-lite, mirroring client/src/sync/hlc.ts but seeded from and
 * flushed to the manifest. Timestamps never go backwards and always jump ahead of
 * any remote timestamp observed, so a local edit reliably wins last-write-wins when
 * pushed. Seed with `manifest.hlc`; write `hlc.value` back before saving the manifest.
 */
export interface Hlc {
  now(): number;
  observe(remoteTs: number): void;
  readonly value: number;
}

export function makeHlc(initial: number, clock: () => number = Date.now): Hlc {
  let last = initial;
  return {
    now() {
      last = Math.max(clock(), last + 1);
      return last;
    },
    observe(remoteTs: number) {
      if (remoteTs > last) last = remoteTs;
    },
    get value() {
      return last;
    },
  };
}
