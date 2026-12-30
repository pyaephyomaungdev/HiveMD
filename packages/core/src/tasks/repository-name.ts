/**
 * Portable identity of a Git repository: `host/owner/name` in lower case, with
 * no scheme, port or credentials. Accepts a remote URL, `host/owner/name`, or
 * `owner/name` for GitHub. Local paths have no portable identity.
 */
export function normalizeRepositoryName(value: string | undefined): string | undefined {
  const raw = value?.trim();
  if (!raw) return undefined;

  let host: string;
  let pathname: string;
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(raw)) {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      return undefined;
    }
    if (!/^(?:https?|ssh|git):$/.test(url.protocol)) return undefined;
    host = url.hostname;
    pathname = url.pathname;
  } else {
    // git@host:owner/name. A single letter before the colon is a Windows drive.
    const scp = /^(?:[^@/\\\s]+@)?([^@:/\\\s]{2,}):([^\\]+)$/.exec(raw);
    if (scp) {
      host = scp[1]!;
      pathname = scp[2]!;
    } else {
      const parts = raw.split("/");
      if (parts.length === 2) parts.unshift("github.com");
      host = parts.shift()!;
      if (!host.includes(".")) return undefined;
      pathname = parts.join("/");
    }
  }

  const segments = pathname.replace(/^\/+|\/+$/g, "").replace(/\.git$/i, "").split("/");
  const valid = segments.length >= 2 &&
    segments.every((part) => /^[\w.~-]+$/.test(part) && !/^\.+$/.test(part));
  if (!valid || !/^[a-z\d][a-z\d.-]*$/i.test(host)) return undefined;
  return [host, ...segments].join("/").toLowerCase();
}
