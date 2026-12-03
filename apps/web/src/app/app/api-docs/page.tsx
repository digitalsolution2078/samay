import { ApiDocs } from './ApiDocs';

// Read at request time: Docker images are built once and receive their URLs at runtime.
export const dynamic = 'force-dynamic';

function publicApiBase(): string | null {
  const explicit = process.env.PUBLIC_API_URL;
  if (explicit) return explicit.replace(/\/+$/, '');
  const internal = process.env.API_URL;
  // An internal address (http://api:4000, localhost) is not reachable by integrators; only show public HTTPS URLs.
  if (internal && /^https:\/\//.test(internal)) return internal.replace(/\/+$/, '');
  return null;
}

export default function ApiDocsPage() {
  return <ApiDocs apiBase={publicApiBase()} />;
}
