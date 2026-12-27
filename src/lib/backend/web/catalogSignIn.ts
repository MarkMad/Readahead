// Signing in to an online catalog: which requests the password goes with, and how it is sent.

export interface SignedIn {
  user: string
  password: string
}

/** Whether `url` is on the catalog's own server, the only place its password goes. As `covers` in opds.rs. */
export function covers(catalog: string, url: string): boolean {
  const [from, to] = [new URL(catalog), new URL(url)]
  return from.host === to.host && (from.protocol === to.protocol || (from.protocol === 'http:' && to.protocol === 'https:' && !from.port))
}

/** The header that signs in, in UTF-8 as servers expect it. */
export const basic = ({ user, password }: SignedIn) =>
  `Basic ${btoa(String.fromCharCode(...new TextEncoder().encode(`${user}:${password}`)))}`
