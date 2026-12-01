import { createClient } from "@/lib/supabase/server";
import { BUCKET, type FileVersion } from "@/lib/platform/workspace";

const TYPES: Record<string, string> = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pdf: "application/pdf",
};

/** One stored file of a file version; row-level security on the version and on Storage limits it to the engagement team. */
export async function GET(_: Request, ctx: RouteContext<"/api/files/[versionId]/[index]">) {
  const { versionId, index } = await ctx.params;
  const supabase = await createClient();
  if (!supabase) return new Response("Sign in first.", { status: 401 });
  const { data: version } = await supabase.from("file_versions").select("files").eq("id", versionId).maybeSingle();
  const file = (version?.files as FileVersion["files"] | undefined)?.[Number(index)];
  if (!file) return new Response("Not found.", { status: 404 });
  const { data, error } = await supabase.storage.from(BUCKET).download(file.path);
  if (error || !data) return new Response("Not found.", { status: 404 });
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const name = file.name.replace(/[^\w .-]/g, "_");
  return new Response(data, {
    headers: {
      "content-type": TYPES[ext] ?? "application/octet-stream",
      "content-disposition": `attachment; filename="${name}"`,
    },
  });
}
