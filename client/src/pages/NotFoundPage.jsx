import { Link } from "react-router-dom";

export default function NotFoundPage() {
  return (
    <div className="py-20 text-center">
      <p className="font-mono text-sm text-faint">404</p>
      <h1 className="mt-2 text-2xl font-semibold">This page doesn't exist</h1>
      <p className="mt-2 text-muted">The link may be old, or the record was removed.</p>
      <Link to="/" className="mt-6 inline-block text-sm font-medium text-accent hover:underline">
        Go to overview
      </Link>
    </div>
  );
}
