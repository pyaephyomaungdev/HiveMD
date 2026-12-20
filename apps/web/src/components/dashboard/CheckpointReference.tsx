import { dashboardPath } from "@/lib/dashboard-route";

export function CheckpointReference({ reference }: { reference: string }) {
  const trimmed = reference.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return <a href={trimmed} target="_blank" rel="noreferrer" className="break-all text-hm-accent underline">{reference}</a>;
  }
  const wikilink = /^\[\[([^\]]+)\]\]$/.exec(trimmed);
  const target = (wikilink?.[1] ?? trimmed).split("|")[0];
  if (!target || (!wikilink && !/\.md(?:#|$)/i.test(target))) return <code>{reference}</code>;
  const [note, ...headingParts] = target.split("#");
  if (!note) return <code>{reference}</code>;
  return <a href={dashboardPath({ tab: "vault", note, heading: headingParts.join("#") || undefined })} className="break-words text-hm-accent underline">{reference}</a>;
}
