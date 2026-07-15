import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Loader2, Upload, CheckCircle2, Circle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";

export const Route = createFileRoute("/_authenticated/dashboard/verification")({
  head: () => ({ meta: [{ title: "Verification — BuildConnect USA" }] }),
  component: VerificationPage,
});

type DocType =
  | "cslb_license"
  | "qualifying_person_id"
  | "contractor_bond"
  | "workers_comp"
  | "workers_comp_exemption"
  | "general_liability"
  | "business_license";

const SLOTS: { docType: DocType; label: string; required: boolean; hint?: string }[] = [
  { docType: "cslb_license", label: "CSLB contractor's license", required: true },
  { docType: "qualifying_person_id", label: "Qualifying person's government ID", required: true },
  { docType: "contractor_bond", label: "Contractor's bond certificate ($25,000)", required: true },
  { docType: "workers_comp", label: "Workers' compensation certificate", required: true,
    hint: "Required if you have employees, or work in Concrete, HVAC, Asbestos, Roofing, or Tree Service. If not, check the exemption box below instead." },
  { docType: "general_liability", label: "General liability certificate", required: false },
  { docType: "business_license", label: "Local business license", required: false },
];

function docLabel(filePath: string) {
  const basename = filePath.split("/").pop() ?? filePath;
  const dashIndex = basename.indexOf("-");
  return dashIndex === -1 ? basename : basename.slice(dashIndex + 1);
}

function VerificationPage() {
  const { user } = Route.useRouteContext();
  const qc = useQueryClient();
  const [uploadingSlot, setUploadingSlot] = useState<DocType | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const { data: profile, isLoading: loadingProfile } = useQuery({
    queryKey: ["contractor_profile", user.id],
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("get_own_contractor_profile");
      if (error) throw error;
      if (!data?.id) return null;
      return data;
    },
  });

  const { data: documents, isLoading: loadingDocs } = useQuery({
    queryKey: ["verification_documents", profile?.id],
    enabled: !!profile?.id,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("verification_documents")
        .select("id, doc_type, file_path, uploaded_at")
        .eq("contractor_id", profile.id)
        .is("superseded_at", null);
      if (error) throw error;
      return data as { id: string; doc_type: DocType; file_path: string; uploaded_at: string }[];
    },
  });

  const activeByType = new Map((documents ?? []).map((d) => [d.doc_type, d]));
  const hasWorkersComp = activeByType.has("workers_comp") || activeByType.has("workers_comp_exemption");

  async function uploadDoc(docType: DocType, file: File) {
    if (!profile?.id) return;
    setUploadingSlot(docType);
    try {
      const path = `${user.id}/${docType}/${Date.now()}-${file.name}`;
      const { error: uploadError } = await supabase.storage.from("verification-docs").upload(path, file);
      if (uploadError) throw uploadError;

      const existing = activeByType.get(docType);
      if (existing) {
        const { error: supersedeError } = await (supabase as any)
          .from("verification_documents")
          .update({ superseded_at: new Date().toISOString() })
          .eq("id", existing.id);
        if (supersedeError) throw supersedeError;
      }

      const { error: insertError } = await (supabase as any)
        .from("verification_documents")
        .insert({ contractor_id: profile.id, doc_type: docType, file_path: path });
      if (insertError) throw insertError;

      toast.success("Document uploaded");
      qc.invalidateQueries({ queryKey: ["verification_documents", profile.id] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploadingSlot(null);
    }
  }

  async function handleFileChange(docType: DocType, e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    await uploadDoc(docType, file);
    e.target.value = "";
  }

  async function handleExemptionDeclare() {
    if (!profile?.id) return;
    const declaration = `I declare I have no employees and am exempt from workers' compensation insurance under California law. — ${profile.company_name ?? "Unnamed company"}, ${new Date().toLocaleDateString("en-US")}`;
    const file = new File([declaration], "workers-comp-exemption-declaration.txt", { type: "text/plain" });
    await uploadDoc("workers_comp_exemption", file);
  }

  async function handleSubmitForReview() {
    setSubmitting(true);
    try {
      const { error } = await (supabase as any).rpc("submit_for_verification");
      if (error) throw error;
      toast.success("Submitted for review");
      qc.invalidateQueries({ queryKey: ["contractor_profile", user.id] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Submission failed");
    } finally {
      setSubmitting(false);
    }
  }

  if (loadingProfile || loadingDocs) {
    return (
      <div className="container-app flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="container-app py-12 max-w-3xl">
        <Link to="/dashboard" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="mr-1 h-4 w-4" /> Back to dashboard
        </Link>
        <h1 className="mt-4 font-display text-3xl font-bold uppercase">Verification</h1>
        <p className="mt-4 text-muted-foreground">
          You need to create your company profile before you can upload verification documents.
        </p>
        <Link
          to="/dashboard"
          className="mt-6 inline-flex items-center border border-border bg-background px-3 py-2 text-sm font-medium hover:bg-accent"
        >
          Go to dashboard
        </Link>
      </div>
    );
  }

  const requiredSlots = SLOTS.filter((s) => s.required && s.docType !== "workers_comp");
  const requiredComplete = requiredSlots.every((s) => activeByType.has(s.docType)) && hasWorkersComp;
  const canSubmit = requiredComplete && (profile?.verification_status === "unverified" || profile?.verification_status === "rejected");

  return (
    <div className="container-app py-12 max-w-3xl">
      <Link to="/dashboard" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="mr-1 h-4 w-4" /> Back to dashboard
      </Link>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-3xl font-bold uppercase">Verification</h1>
        <Badge variant={profile?.verification_status === "verified" ? "default" : "outline"} className="uppercase">
          {profile?.verification_status}
        </Badge>
      </div>

      <p className="mt-2 text-muted-foreground">
        Upload the documents below. An admin reviews every submission before granting the Verified badge.
      </p>
      {profile?.verification_status === "rejected" && profile.rejection_reason && (
        <p className="mt-2 text-sm text-destructive">
          Your last submission was rejected: {profile.rejection_reason}
        </p>
      )}

      <div className="mt-8 space-y-4">
        {SLOTS.filter((s) => s.docType !== "workers_comp_exemption").map((slot) => {
          const active = activeByType.get(slot.docType);
          const done = slot.docType === "workers_comp" ? hasWorkersComp : !!active;
          return (
            <div key={slot.docType} className="flex items-center justify-between gap-4 border border-border bg-card p-4">
              <div className="flex items-center gap-3">
                {done ? <CheckCircle2 className="h-5 w-5 text-green-600" /> : <Circle className="h-5 w-5 text-muted-foreground" />}
                <div>
                  <p className="font-medium">
                    {slot.label} {slot.required && <span className="text-xs text-muted-foreground">(required)</span>}
                  </p>
                  {slot.hint && <p className="text-xs text-muted-foreground">{slot.hint}</p>}
                  {active && <p className="text-xs text-muted-foreground">Uploaded: {docLabel(active.file_path)}</p>}
                  {slot.docType === "workers_comp" && activeByType.has("workers_comp_exemption") && (
                    <p className="text-xs text-muted-foreground">Exemption declared instead.</p>
                  )}
                </div>
              </div>
              <label className="cursor-pointer shrink-0">
                <input
                  type="file"
                  accept=".pdf,image/png,image/jpeg"
                  className="hidden"
                  onChange={(e) => handleFileChange(slot.docType, e)}
                />
                <span className="inline-flex items-center border border-border bg-background px-3 py-2 text-sm font-medium hover:bg-accent">
                  {uploadingSlot === slot.docType ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
                  {active ? "Replace" : "Upload"}
                </span>
              </label>
            </div>
          );
        })}

        <label className="flex items-center gap-3 border border-border bg-card p-4">
          <Checkbox
            checked={activeByType.has("workers_comp_exemption")}
            onCheckedChange={(v) => {
              if (v) handleExemptionDeclare();
            }}
            disabled={activeByType.has("workers_comp_exemption") || activeByType.has("workers_comp")}
          />
          <span className="text-sm">
            I have no employees and am not in a trade requiring workers' comp regardless of employee count — I'm exempt.
            {activeByType.has("workers_comp_exemption") && " (Declared — to change this, upload a real workers' comp certificate above instead.)"}
          </span>
        </label>
      </div>

      <Button
        className="mt-8 w-full bg-gold text-gold-foreground hover:bg-gold/90"
        disabled={!canSubmit || submitting}
        onClick={handleSubmitForReview}
      >
        {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        {profile?.verification_status === "pending" ? "Under review" : "Submit for review"}
      </Button>
    </div>
  );
}
