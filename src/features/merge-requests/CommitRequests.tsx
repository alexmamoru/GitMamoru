/**
 * Links to the open merge requests of the branches at a commit, in the commit
 * details, as in the reference. With several, each says where it goes.
 */
import { ExternalLink, GitPullRequest } from "lucide-react";
import { useMemo } from "react";

import { ipc } from "../../services/ipc";
import { useHosting } from "../../stores/hosting";
import { useGraph } from "../../stores/graph";
import { useMergeRequests } from "../../stores/mergeRequests";
import type { MergeRequest } from "../../types/generated/MergeRequest";
import { ProviderIcon } from "../hosting/ProviderIcon";
import { withDraft } from "../../app/mergeRequestActions";
import { useLinkedProvider } from "../../stores/hosting";
import { requestRef } from "../hosting/providers";
import { useHostingT } from "../hosting/useHostingT";

export function CommitRequests({ path, oid }: { path: string; oid: string }) {
  const t = useHostingT(path);
  const provider = useLinkedProvider(path);
  const remote = useHosting((state) => state.repos[path]?.link?.remote ?? null);
  const refs = useGraph((state) => state.graphs[path]?.info?.refs);
  const open = useMergeRequests((state) => state.open[path]);
  const mrs = useMemo(() => {
    if (!open || !refs) return [];
    const branches = new Set<string>();
    for (const ref of refs) {
      if (ref.oid !== oid) continue;
      if (ref.kind === "local") branches.add(ref.name);
      else if (
        ref.kind === "remote" &&
        remote !== null &&
        ref.name.startsWith(`${remote}/`)
      )
        branches.add(ref.name.slice(remote.length + 1));
    }
    return open.filter((mr: MergeRequest) => branches.has(mr.sourceBranch));
  }, [open, refs, oid, remote]);
  if (mrs.length === 0) return null;
  const several = mrs.length > 1;
  return (
    <div className="flex flex-col gap-1">
      {mrs.map((mr) => (
        <div
          key={mr.iid}
          className="flex min-w-0 items-center gap-1 rounded border border-subtle text-xs hover:bg-raised"
        >
          <button
            type="button"
            className="flex min-w-0 flex-1 items-center gap-1.5 px-2 py-1 text-left"
            onClick={() => {
              useMergeRequests.getState().show(path, mr.iid);
            }}
          >
            {provider ? <ProviderIcon provider={provider} size={12} /> : null}
            <GitPullRequest size={12} className="shrink-0 text-success" />
            <span className="shrink-0 text-muted">
              {requestRef(provider, mr.iid)}
            </span>
            <span className="min-w-0 truncate">
              {mr.draft ? withDraft(mr.title, false) : mr.title}
            </span>
            {several ? (
              <span className="shrink-0 font-mono text-[11px] text-muted">
                → {mr.targetBranch}
              </span>
            ) : null}
          </button>
          <button
            type="button"
            aria-label={t("mergeRequests.openOnProvider")}
            className="shrink-0 px-1.5 py-1 text-muted hover:text-fg"
            onClick={() => {
              void ipc.openUrl(mr.webUrl);
            }}
          >
            <ExternalLink size={12} />
          </button>
        </div>
      ))}
    </div>
  );
}
