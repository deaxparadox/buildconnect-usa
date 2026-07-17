import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Loader2, CheckCircle2, ExternalLink } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";

export const Route = createFileRoute("/admin/verification/$contractorId")({
  head: () => ({ meta: [{ title: "Review Submission — Admin — BuildConnect USA" }] }),
  component: AdminVerificationDetail,
});

type DocType =
  | "cslb_license"
  | "qualifying_person_id"
  | "contractor_bond"
  | "workers_comp"
  | "workers_comp_exemption"
  | "general_liability"
  | "business_license";

const SLOT_LABELS: Record<DocType, string> = {
  cslb_license: "CSLB contractor's license",
  qualifying_person_id: "Qualifying person's government ID",
  contractor_bond: "Contractor's bond certificate",
  workers_comp: "Workers' compensation certificate",
  workers_comp_exemption: "Workers' comp exemption declaration",
  general_liability: "General liability certificate",
  business_license: "Local business license",
};

const FLAG_LABELS: Record<string, string> = {
  doc_type_mismatch: "This document doesn't look like the expected type",
  license_number_mismatch: "License number on the document doesn't match what you typed",
  expired: "This document appears to be expired",
};

function docLabel(filePath: string) {
  const basename = filePath.split("/").pop() ?? filePath;
  const dashIndex = basename.indexOf("-");
  return dashIndex === -1 ? basename : basename.slice(dashIndex + 1);
}

function DocumentRow({
  documentId,
  docType,
  filePath,
  aiResult,
  onReRun,
  reRunning,
}: {
  documentId: string;
  docType: DocType;
  filePath: string;
  aiResult: { status: string; extracted: Record<string, unknown> | null; flags: string[]; error_message: string | null } | undefined;
  onReRun: (documentId: string) => void;
  reRunning: boolean;
}) {
  const { data: signedUrl } = useQuery({
    queryKey: ["signed_url", filePath],
    queryFn: async () => {
      const { data, error } = await supabase.storage.from("verification-docs").createSignedUrl(filePath, 300);
      if (error) throw error;
      return data.signedUrl;
    },
  });
  const isImage = /\.(png|jpe?g)$/i.test(filePath);

  return (
    <div className="border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-4">
        <p className="font-medium">{SLOT_LABELS[docType]}</p>
        <CheckCircle2 className="h-5 w-5 text-green-600" />
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{docLabel(filePath)}</p>
      {signedUrl && isImage && (
        <img src={signedUrl} alt={SLOT_LABELS[docType]} className="mt-3 max-h-64 border border-border object-contain" />
      )}
      {signedUrl && !isImage && (
        <a href={signedUrl} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center text-sm text-foreground underline">
          View document <ExternalLink className="ml-1 h-3 w-3" />
        </a>
      )}
      <div className="mt-3 border-t border-border pt-3 text-xs">
        {/* admin_get_verification_detail's ai_results aggregation can surface "no
            result yet" as either SQL null (zero verification_documents rows) or a
            non-null stub object with every field null (documents exist, left join
            lateral produced a row, but no verification_document_ai_results row
            exists yet) -- checking !aiResult alone only catches the first shape.
            Checking !aiResult?.status catches both, since status is null in the
            stub case and a real value ("done"/"failed") once the Edge Function
            has actually written a result. Found during Task 3's review. */}
        {!aiResult?.status && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">AI check in progress…</span>
            <Button size="sm" variant="outline" disabled={reRunning} onClick={() => onReRun(documentId)}>
              {reRunning && <Loader2 className="mr-1 h-3 w-3 animate-spin" />} Re-run AI check
            </Button>
          </div>
        )}
        {aiResult?.status === "failed" && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-destructive">AI check failed: {aiResult.error_message}</span>
            <Button size="sm" variant="outline" disabled={reRunning} onClick={() => onReRun(documentId)}>
              {reRunning && <Loader2 className="mr-1 h-3 w-3 animate-spin" />} Re-run AI check
            </Button>
          </div>
        )}
        {aiResult?.status === "done" && (
          <div>
            {aiResult.flags.length > 0 && (
              <ul className="list-disc pl-4 font-medium text-destructive">
                {aiResult.flags.map((flag) => (
                  <li key={flag}>{FLAG_LABELS[flag] ?? flag}</li>
                ))}
              </ul>
            )}
            {aiResult.extracted && (
              <div className="mt-1 text-muted-foreground">
                <p>Name found on document: {(aiResult.extracted.name as string | null) ?? "Not found"}</p>
                <p>License number found on document: {(aiResult.extracted.license_number as string | null) ?? "Not found"}</p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function AdminVerificationDetail() {
  const { contractorId } = Route.useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [reRunningIds, setReRunningIds] = useState<Set<string>>(new Set());

  async function handleReRunAiCheck(documentId: string) {
    setReRunningIds((prev) => new Set(prev).add(documentId));
    try {
      const { error } = await supabase.functions.invoke("verify-documents-ai", {
        body: { document_id: documentId },
      });
      if (error) throw error;
      toast.success("AI check re-run started");
      setTimeout(() => qc.invalidateQueries({ queryKey: ["admin_verification_detail", contractorId] }), 3000);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Re-run failed");
    } finally {
      setReRunningIds((prev) => {
        const next = new Set(prev);
        next.delete(documentId);
        return next;
      });
    }
  }

  const { data: detail, isLoading: loadingDetail } = useQuery({
    queryKey: ["admin_verification_detail", contractorId],
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("admin_get_verification_detail", {
        target_contractor_id: contractorId,
      });
      if (error) throw error;
      return data?.[0] as {
        id: string;
        company_name: string;
        license_number: string | null;
        license_state: string | null;
        verification_status: "unverified" | "pending" | "verified" | "rejected";
        rejection_reason: string | null;
        ai_results: Record<string, {
          status: "queued" | "running" | "done" | "failed";
          extracted: Record<string, unknown> | null;
          flags: string[];
          error_message: string | null;
          checked_at: string | null;
        }> | null;
      } | undefined;
    },
  });

  const { data: documents, isLoading: loadingDocs } = useQuery({
    queryKey: ["admin_verification_documents", contractorId],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("verification_documents")
        .select("id, doc_type, file_path")
        .eq("contractor_id", contractorId)
        .is("superseded_at", null);
      if (error) throw error;
      return data as { id: string; doc_type: DocType; file_path: string }[];
    },
  });

  async function handleApprove() {
    setSubmitting(true);
    try {
      const { error } = await (supabase as any).rpc("admin_approve_verification", { target_contractor_id: contractorId });
      if (error) throw error;
      toast.success("Approved");
      qc.invalidateQueries({ queryKey: ["admin_verification_queue"] });
      navigate({ to: "/admin/verification" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Approval failed");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReject() {
    setSubmitting(true);
    try {
      const { error } = await (supabase as any).rpc("admin_reject_verification", {
        target_contractor_id: contractorId,
        reason,
      });
      if (error) throw error;
      toast.success("Rejected");
      qc.invalidateQueries({ queryKey: ["admin_verification_queue"] });
      navigate({ to: "/admin/verification" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Rejection failed");
    } finally {
      setSubmitting(false);
    }
  }

  if (loadingDetail || loadingDocs) {
    return (
      <div className="container-app flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="container-app py-12">
        <p className="text-muted-foreground">Contractor not found.</p>
      </div>
    );
  }

  return (
    <div className="container-app py-12 max-w-3xl">
      <Link to="/admin/verification" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="mr-1 h-4 w-4" /> Back to queue
      </Link>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-3xl font-bold uppercase">{detail.company_name}</h1>
        <Badge variant={detail.verification_status === "verified" ? "default" : "outline"} className="uppercase">
          {detail.verification_status}
        </Badge>
      </div>

      <div className="mt-4 border border-border bg-card p-4">
        <p className="text-sm">
          <span className="font-medium">Typed license number:</span> {detail.license_number ?? "—"} ({detail.license_state ?? "—"})
        </p>
        <p className="mt-1 text-xs text-muted-foreground">Cross-check this against the uploaded CSLB license below.</p>
      </div>

      {detail.rejection_reason && (
        <p className="mt-4 text-sm text-destructive">Previous rejection reason: {detail.rejection_reason}</p>
      )}

      <div className="mt-6 space-y-4">
        {(documents ?? []).length === 0 ? (
          <p className="text-muted-foreground">No documents uploaded.</p>
        ) : (
          (documents ?? []).map((doc) => (
            <DocumentRow
              key={doc.doc_type}
              documentId={doc.id}
              docType={doc.doc_type}
              filePath={doc.file_path}
              aiResult={detail.ai_results?.[doc.doc_type]}
              onReRun={handleReRunAiCheck}
              reRunning={reRunningIds.has(doc.id)}
            />
          ))
        )}
      </div>

      {detail.verification_status === "pending" && (
        <div className="mt-8 space-y-4">
          {rejecting ? (
            <div className="space-y-2">
              <Textarea
                aria-label="Reason for rejection"
                placeholder="Reason for rejection (shown to the contractor)"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
              <div className="flex gap-2">
                <Button aria-label="Confirm rejection" variant="destructive" disabled={!reason.trim() || submitting} onClick={handleReject}>
                  {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Confirm rejection
                </Button>
                <Button variant="outline" onClick={() => setRejecting(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex gap-2">
              <Button className="bg-gold text-gold-foreground hover:bg-gold/90" disabled={submitting} onClick={handleApprove}>
                {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Approve
              </Button>
              <Button variant="destructive" onClick={() => setRejecting(true)}>
                Reject
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
