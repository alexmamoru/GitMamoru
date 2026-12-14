/**
 * Web links for a remote: the repository page, a branch, a commit. Remote
 * URLs may be SSH (`git@host:group/repo.git`, `ssh://git@host:2222/group/repo`)
 * or HTTPS; credentials are never kept in a link.
 */

/** The repository's web page, or null when the URL is not a hosted repository. */
export function repositoryWebUrl(remoteUrl: string): string | null {
  const url = remoteUrl.trim();
  let host: string;
  let path: string;
  const scp = /^(?:[^@/]+@)?([^:/]+):(?!\/)(.+)$/.exec(url);
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return null;
    }
    if (!["https:", "http:", "ssh:", "git:"].includes(parsed.protocol))
      return null;
    host = parsed.hostname;
    path = parsed.pathname;
  } else if (scp) {
    host = scp[1] ?? "";
    path = `/${scp[2] ?? ""}`;
  } else {
    return null;
  }
  path = path.replace(/\/+$/, "").replace(/\.git$/, "");
  if (!host || path.split("/").filter(Boolean).length < 2) return null;
  return `https://${host}${path}`;
}

const isGitHub = (web: string) => /^https:\/\/(www\.)?github\.com\//.test(web);

/** Link to a branch; GitHub and GitLab (also self-hosted) layouts. */
export function branchWebUrl(web: string, branch: string): string {
  const name = branch.split("/").map(encodeURIComponent).join("/");
  return isGitHub(web) ? `${web}/tree/${name}` : `${web}/-/tree/${name}`;
}

export function commitWebUrl(web: string, oid: string): string {
  return isGitHub(web) ? `${web}/commit/${oid}` : `${web}/-/commit/${oid}`;
}
