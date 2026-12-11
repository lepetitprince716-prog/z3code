/**
 * Drops what a remote can carry as a login: an HTTP(S) URL's userinfo, any other URL's
 * password, and the query of URLs git does not reach over SSH. SSH URLs keep their user and
 * query, which git sends as part of the address and repository path; other URLs drop the user
 * too. Git's `<helper>::<address>` form is cleaned inside its address.
 */
export function withoutRemoteUrlCredentials(url: string): string {
  const trimmed = url.trimStart();
  const helper = /^([a-z][a-z0-9+.-]*::)([\s\S]*)$/i.exec(trimmed);
  if (helper) return helper[1]! + withoutRemoteUrlCredentials(helper[2]!);
  const parts = /^([a-z][a-z0-9+.-]*:\/\/)([^/]*)([\s\S]*)$/i.exec(trimmed);
  if (!parts) return trimmed;
  const [, scheme = "", authority = "", path = ""] = parts;
  // Userinfo may contain `@`, `#` and `?`; the last `@` before the first slash separates the host.
  const at = authority.lastIndexOf("@");
  const login = at === -1 ? undefined : authority.slice(0, at);
  const address = authority.slice(at + 1) + path;
  // Git reaches these schemes over SSH (`get_protocol` in connect.c compares them exactly).
  const ssh = scheme === "ssh://" || scheme === "git+ssh://" || scheme === "ssh+git://";
  if (!ssh) return `${scheme}${address.replace(/\?[^#]*/, "")}`;
  const user = login?.split(":", 1)[0] ?? "";
  return `${scheme}${user ? `${user}@` : ""}${address}`;
}
