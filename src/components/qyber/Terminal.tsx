"use client";

import { useEffect, useRef, useState } from "react";

/* Terminal card: lines type in once in view (28 ms per character), then a blinking block cursor (MOTION.txt 6). */
export function Terminal({ lines }: { lines: { p?: boolean; c?: boolean; t: string }[] }) {
  const total = lines.reduce((n, l) => n + l.t.length + 1, 0);
  const [n, setN] = useState(total);
  const box = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const el = box.current;
    if (!el) return;
    let id: ReturnType<typeof setInterval> | undefined;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      let k = 0;
      setN(0);
      id = setInterval(() => {
        k += 3;
        setN(Math.min(total, k));
        if (k >= total) clearInterval(id);
      }, 28);
    });
    io.observe(el);
    return () => {
      io.disconnect();
      if (id) clearInterval(id);
    };
  }, [total]);
  const starts = lines.reduce<number[]>((a, l, i) => [...a, i === 0 ? 0 : a[i - 1] + lines[i - 1].t.length + 1], []);
  return (
    <pre ref={box} className="term">
      {lines.map((l, i) => {
        const take = Math.max(0, Math.min(l.t.length, n - starts[i]));
        return (
          <span key={i} className={l.p ? "" : l.c ? "c" : ""}>
            {l.p ? <span className="p">$ </span> : null}
            {l.t.slice(0, take)}
            {"\n"}
          </span>
        );
      })}
      <span className="cursor" aria-hidden="true" />
    </pre>
  );
}
