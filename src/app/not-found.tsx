import Link from "next/link";

export default function NotFound() {
  return (
    <div className="frame py-24 text-center">
      <p className="kicker">404 · Not here</p>
      <h1 className="h2 mt-5">No page at this address.</h1>
      <Link href="/" className="btn acc mt-8">
        Back home
      </Link>
    </div>
  );
}
