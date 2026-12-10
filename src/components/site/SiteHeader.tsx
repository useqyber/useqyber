"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { NAV, NAV_MORE } from "@/config/nav";
import { BRAND } from "@/config/brand";
import { Wordmark } from "@/components/site/Mark";
import { CloseIcon, MenuIcon } from "@/components/site/Icons";
import { NavWallet } from "@/components/wallet/WalletButton";
import { CaBox } from "@/components/site/CaCopy";

/*
 * Header from the UI recon: a full-width bar of boxed cells split by 1 px rules: logo | nav cells | CA | the green wallet
 * cell flush right. Below 1100 px the nav folds into a menu cell; the wallet cell stays.
 */
export function SiteHeader() {
  const path = usePathname();
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === path;
  const cur = (href: string) => (path === href || path.startsWith(`${href}/`) ? "page" : undefined);
  return (
    <header className="hdr">
      <div className="hdr-in">
        <Link href="/" aria-label={`${BRAND.name} home`} className="cell first shrink-0" style={{ color: "var(--ink)" }}>
          <Wordmark />
        </Link>
        <nav aria-label="Main" className="hidden min-[1100px]:flex">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} aria-current={cur(n.href)} className="cell">
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex min-w-0 items-stretch">
          <div className="cell end hidden min-[1280px]:inline-flex" style={{ width: 210 }}>
            <CaBox compact testid="hdr-ca" className="w-full" />
          </div>
          <button
            type="button"
            className="cell end min-[1100px]:hidden"
            aria-label={open ? "Close the menu" : "Open the menu"}
            aria-expanded={open}
            onClick={() => setOpenAt(open ? null : path)}
            data-testid="menu-open"
          >
            {open ? <CloseIcon size={16} /> : <MenuIcon size={18} />}
          </button>
          <div className="flex min-w-0 border-l border-line">
            <NavWallet label="Connect" />
          </div>
        </div>
      </div>
      {open ? (
        <nav className="frame grid grid-cols-1 border-t border-line pb-5 pt-2 min-[1100px]:hidden" aria-label="Main (small screens)" data-testid="menu">
          {[{ href: "/", label: "Home" }, ...NAV, ...NAV_MORE].map((n) => (
            <Link key={n.href} href={n.href} aria-current={path === n.href ? "page" : undefined} className="border-b border-line py-3 text-[17px]">
              {n.label}
            </Link>
          ))}
          <CaBox testid="menu-ca" className="mt-4" />
        </nav>
      ) : null}
    </header>
  );
}
