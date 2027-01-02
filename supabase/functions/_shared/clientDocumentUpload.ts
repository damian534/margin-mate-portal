// The one place a client's uploaded file is stored against a document request.
// Used by the client portal upload and the client Fact Find document stage so
// both follow the same file rules and appear identically to the broker.

import { cleanChecks } from "./documentChecks.ts";

export const MAX_FILE_BYTES = 20 * 1024 * 1024;

// deno-lint-ignore no-explicit-any
export async function storeClientDocument(supabase: any, { leadId, documentId, file, checks }: { leadId: string; documentId: string; file: File; /** What the upload page noticed, as sent: advice for staff, re-validated here. */ checks?: unknown }): Promise<{ error?: string }> {
  // Prefix with timestamp so multiple files per request don't collide
  const noticed = cleanChecks(checks);
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const uniquePrefix = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const filePath = `${leadId}/${documentId}/${uniquePrefix}-${safeName}`;
  const fileBuffer = await file.arrayBuffer();

  const { error: uploadError } = await supabase.storage
    .from("client-documents")
    .upload(filePath, fileBuffer, { contentType: file.type, upsert: false });
  if (uploadError) return { error: "Upload failed: " + uploadError.message };

  // Record this file (append — supports multiple files per request)
  await supabase.from("document_request_files").insert({
    document_request_id: documentId,
    lead_id: leadId,
    file_path: filePath,
    file_name: file.name,
    file_size: file.size,
    content_type: file.type || null,
    uploaded_by_client: true,
    ...(noticed ? { checks: noticed } : {}),
  });

  // Keep legacy single-file columns pointing at the latest upload and flip status
  await supabase.from("document_requests").update({
    file_path: filePath,
    file_name: file.name,
    file_size: file.size,
    status: "uploaded",
    uploaded_at: new Date().toISOString(),
  }).eq("id", documentId);

  return {};
}
