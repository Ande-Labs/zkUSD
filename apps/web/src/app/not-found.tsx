import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="min-h-screen bg-zinc-950 flex items-center justify-center p-8">
      <div className="text-center max-w-md">
        <div className="text-6xl font-bold text-zinc-800 mb-4">404</div>
        <h1 className="text-xl font-semibold text-white mb-2">Page Not Found</h1>
        <p className="text-zinc-400 text-sm mb-8">
          The page you are looking for does not exist or has been moved.
        </p>
        <div className="flex gap-3 justify-center">
          <Link
            href="/explorer"
            className="px-4 py-2.5 text-sm rounded-lg bg-zinc-800 hover:bg-zinc-700 text-white border border-zinc-700 transition-colors inline-flex items-center"
          >
            Explorer
          </Link>
          <Link
            href="/"
            className="px-4 py-2.5 text-sm rounded-lg bg-amber-500 hover:bg-amber-600 text-black font-semibold transition-colors inline-flex items-center"
          >
            Go Home
          </Link>
        </div>
      </div>
    </div>
  );
}
