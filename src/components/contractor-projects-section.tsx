import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { useIsAdmin } from "@/hooks/use-is-admin";

export interface ProjectWithPhotos {
  id: string;
  title: string;
  description: string | null;
  created_at: string;
  photos: { id: string; photo_url: string; created_at: string }[];
}

export function ContractorProjectsSection({
  slug,
  projects,
}: {
  slug: string;
  projects: ProjectWithPhotos[];
}) {
  const qc = useQueryClient();
  const { isAdmin } = useIsAdmin();
  const [deletingProjectId, setDeletingProjectId] = useState<string | null>(null);

  // Admin moderation path -- delete_project's own internal check already
  // permits an admin to delete ANY project, but that's only reachable if
  // the UI offers a way to trigger it here (same pattern as
  // ContractorReviewsSection's handleAdminDelete). Scope decision 4 covers
  // project-level admin delete as the required minimum; photo-level admin
  // delete on this public page is explicitly optional per the spec and
  // skipped here -- the owner's own /dashboard/portfolio page already
  // covers per-photo removal for their own content.
  async function handleAdminDelete(projectId: string) {
    setDeletingProjectId(projectId);
    try {
      const { error } = await (supabase as any).rpc("delete_project", { p_project_id: projectId });
      if (error) throw error;
      toast.success("Project removed");
      await qc.invalidateQueries({ queryKey: ["contractor", slug] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to remove project");
    } finally {
      setDeletingProjectId(null);
    }
  }

  return (
    <div>
      <h2 className="font-display text-xl font-bold uppercase">Projects</h2>
      {projects.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">No projects yet.</p>
      ) : (
        <div className="mt-4 space-y-6">
          {projects.map((project) => (
            <div key={project.id} className="border border-border bg-card p-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="font-medium">{project.title}</p>
                  {project.description && <p className="mt-1 text-sm text-foreground/80">{project.description}</p>}
                </div>
                {isAdmin && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-auto shrink-0 p-0 text-xs text-destructive hover:text-destructive"
                    onClick={() => handleAdminDelete(project.id)}
                    disabled={deletingProjectId === project.id}
                  >
                    {deletingProjectId === project.id && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
                    <Trash2 className="mr-1 h-3 w-3" /> Remove (admin)
                  </Button>
                )}
              </div>
              <div className="mt-3 flex flex-wrap gap-3">
                {project.photos.map((photo) => (
                  <a key={photo.id} href={photo.photo_url} target="_blank" rel="noreferrer">
                    <img src={photo.photo_url} alt={project.title} className="h-24 w-24 object-cover" />
                  </a>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
