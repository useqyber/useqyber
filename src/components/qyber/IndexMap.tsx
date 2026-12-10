"use client";

import { useEffect, useRef, useState } from "react";

/*
 * The 1,024 one-time indices of an H10 tree as a 32 x 32 grid. `used` comes from the registry's bitmap; `refused` marks
 * indices with a ReuseAttempt event; `next` outlines the next free index. On first view the used cells light in order
 * (MOTION.txt 4), unless reduced motion is on.
 */
export function IndexMap({ used, refused = [], next = null, big = false }: { used: Set<number>; refused?: number[]; next?: number | null; big?: boolean }) {
  const [shown, setShown] = useState(1024);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || used.size === 0) return;
    const el = box.current;
    if (!el) return;
    let raf = 0;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      const t0 = performance.now();
      const tick = (t: number) => {
        const n = Math.min(1024, Math.floor(((t - t0) / 900) * 1024));
        setShown(n);
        if (n < 1024) raf = requestAnimationFrame(tick);
      };
      setShown(0);
      raf = requestAnimationFrame(tick);
    });
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [used]);
  const bad = new Set(refused);
  return (
    <div ref={box} className={`imap ${big ? "big" : ""}`} role="img" aria-label={`${used.size} of 1,024 indices used${refused.length ? `, ${refused.length} reuse attempts refused` : ""}`} data-testid="index-map">
      {Array.from({ length: 1024 }, (_, q) => (
        <i key={q} className={bad.has(q) && q < shown ? "r" : used.has(q) && q < shown ? "u" : q === next ? "n" : ""} title={big ? `index ${q}${used.has(q) ? " · used" : ""}${bad.has(q) ? " · reuse refused" : ""}` : undefined} />
      ))}
    </div>
  );
}

/** Decorative hero field: cells light one by one and fade, looping (no data, aria-hidden). */
export function HeroField() {
  const [lit, setLit] = useState<number[]>([]);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let q = 0;
    const id = setInterval(() => {
      if (document.visibilityState === "hidden") return;
      q = (q + 1 + Math.floor(Math.random() * 3)) % 1024;
      setLit((x) => [...x.slice(-90), q]);
    }, 90);
    return () => clearInterval(id);
  }, []);
  const on = new Set(lit);
  return (
    <div className="heromap" aria-hidden="true">
      <div className="imap" style={{ width: "min(760px, 120%)", marginLeft: "auto", marginTop: 24 }}>
        {Array.from({ length: 1024 }, (_, q) => (
          <i key={q} className={on.has(q) ? "u" : ""} />
        ))}
      </div>
    </div>
  );
}
