"use client";

/*
 * Rolling digits (MOTION.txt M2). Only ever given real numbers (block height, gas price, counts read from the chain); each
 * digit is a column of 0-9 moved with translateY. Without a value it shows a dash, never a made-up number.
 */
export function Odometer({ value, className = "" }: { value: string | null; className?: string }) {
  if (value === null) return <span className={className}>—</span>;
  return (
    <span className={`odo ${className}`} aria-label={value}>
      {[...value].map((ch, i) =>
        /\d/.test(ch) ? (
          <span key={`${value.length}-${i}`} className="col" aria-hidden="true">
            <span className="strip" style={{ transform: `translateY(-${Number(ch) * 1.25}em)` }}>
              {Array.from({ length: 10 }, (_, d) => (
                <span key={d}>{d}</span>
              ))}
            </span>
          </span>
        ) : (
          <span key={`${value.length}-${i}`} aria-hidden="true">
            {ch}
          </span>
        ),
      )}
    </span>
  );
}
