"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

/*
 * Site-wide scroll motion (referensi/recon-ui/MOTION.txt M5/M7). Loops (dot field, marquee, hero task cards) live in their
 * own components or CSS keyframes; this adds what needs the scroll position:
 *   [data-reveal]  fades and rises once in view (.in); children of [data-stagger] get --i for a 70 ms stagger
 *   [data-draw]    SVG dashed connectors draw on once in view
 * Content is visible by default: hidden start states apply only under html[data-motion="on"], set by MOTION_BOOT before paint
 * and removed again if this never runs. Reduced motion: nothing moves. A hidden tab shows everything.
 */

const SEL = "[data-reveal],[data-stagger],[data-draw]";

export function Motion() {
  const path = usePathname();
  useEffect(() => {
    (window as unknown as { __qyMotion?: boolean }).__qyMotion = true;
    const root = document.documentElement;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      root.removeAttribute("data-motion");
      return;
    }
    root.setAttribute("data-motion", "on");
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          io.unobserve(e.target);
          e.target.classList.add("in");
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.12 },
    );
    const seen = new WeakSet<Element>();
    const observe = (scope: ParentNode) =>
      scope.querySelectorAll<HTMLElement>(SEL).forEach((el) => {
        if (seen.has(el)) return;
        seen.add(el);
        if (el.hasAttribute("data-stagger")) [...el.children].forEach((c, i) => (c as HTMLElement).style.setProperty("--i", String(i)));
        io.observe(el);
      });
    observe(document);
    const mo = new MutationObserver((list) => list.forEach((m) => m.addedNodes.forEach((n) => n instanceof HTMLElement && observe(n.parentNode ?? n))));
    mo.observe(document.body, { childList: true, subtree: true });
    const onHide = () => {
      if (document.visibilityState === "hidden") document.querySelectorAll(SEL).forEach((el) => el.classList.add("in"));
    };
    document.addEventListener("visibilitychange", onHide);
    onHide();
    return () => {
      io.disconnect();
      mo.disconnect();
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [path]);
  return null;
}
