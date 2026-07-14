import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Loader2, Trash2, ImagePlus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export const Route = createFileRoute("/_authenticated/dashboard/portfolio")({
  head: () => ({ meta: [{ title: "Portfolio — BuildConnect USA" }] }),
  component: PortfolioPage,
});

interface ProjectPhoto {
  id: string;
  photo_url: string;
  created_at: string;
}

interface ProjectWithPhotos {
  id: string;
  title: string;
  description: string | null;
  created_at: string;
  photos: ProjectPhoto[];
}

const MAX_PHOTOS = 5;
const MAX_PROJECTS = 10;

function PortfolioPage() {
  const { user } = Route.useRouteContext();
  const qc = useQueryClient();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [creating, setCreating] = useState(false);
  const [deletingProjectId, setDeletingProjectId] = useState<string | null>(null);
  const [deletingPhotoId, setDeletingPhotoId] = useState<string | null>(null);

  const { data: profile, isLoading: loadingProfile } = useQuery({
    queryKey: ["contractor_profile", user.id],
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("get_own_contractor_profile");
      if (error) throw error;
      // Non-SETOF composite -- check a real column, never object truthiness
      // (same quirk as get_public_contractor_by_slug / get_my_review_status).
      if (!data?.id) return null;
      return data;
    },
  });

  const { data: projects, isLoading: loadingProjects } = useQuery({
    queryKey: ["projects_for_contractor", profile?.id],
    enabled: !!profile?.id,
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("get_projects_for_contractor", {
        p_contractor_id: profile.id,
      });
      if (error) throw error;
      return (data ?? []) as ProjectWithPhotos[];
    },
  });

  const projectList = projects ?? [];
  const atProjectCap = projectList.length >= MAX_PROJECTS;

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(e.target.files ?? []);
    if (selected.length > MAX_PHOTOS) {
      toast.error(`Choose at most ${MAX_PHOTOS} photos`);
      e.target.value = "";
      return;
    }
    setFiles(selected);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (title.trim().length === 0) {
      toast.error("Title is required");
      return;
    }
    if (files.length === 0) {
      toast.error("Add at least one photo");
      return;
    }
    setCreating(true);
    try {
      const photoUrls: string[] = [];
      for (const file of files) {
        const ext = file.name.split(".").pop();
        const path = `${user.id}/${crypto.randomUUID()}.${ext}`;
        const { error: uploadError } = await supabase.storage.from("project-photos").upload(path, file);
        if (uploadError) throw uploadError;
        const { data } = supabase.storage.from("project-photos").getPublicUrl(path);
        photoUrls.push(data.publicUrl);
      }

      const { error } = await (supabase as any).rpc("create_project", {
        p_title: title.trim(),
        p_description: description.trim() || null,
        p_photo_urls: photoUrls,
      });
      if (error) throw error;

      toast.success("Project added");
      setTitle("");
      setDescription("");
      setFiles([]);
      await qc.invalidateQueries({ queryKey: ["projects_for_contractor", profile.id] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to add project");
    } finally {
      setCreating(false);
    }
  }

  async function handleDeleteProject(projectId: string) {
    setDeletingProjectId(projectId);
    try {
      const { error } = await (supabase as any).rpc("delete_project", { p_project_id: projectId });
      if (error) throw error;
      toast.success("Project deleted");
      await qc.invalidateQueries({ queryKey: ["projects_for_contractor", profile?.id] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete project");
    } finally {
      setDeletingProjectId(null);
    }
  }

  async function handleDeletePhoto(photoId: string) {
    setDeletingPhotoId(photoId);
    try {
      const { error } = await (supabase as any).rpc("delete_project_photo", { p_photo_id: photoId });
      if (error) throw error;
      toast.success("Photo removed");
      await qc.invalidateQueries({ queryKey: ["projects_for_contractor", profile?.id] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to remove photo");
    } finally {
      setDeletingPhotoId(null);
    }
  }

  if (loadingProfile) {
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
        <h1 className="mt-4 font-display text-3xl font-bold uppercase">Portfolio</h1>
        <p className="mt-4 text-muted-foreground">
          You need to create your company profile before you can add portfolio projects.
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

  return (
    <div className="container-app py-12 max-w-3xl">
      <Link to="/dashboard" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="mr-1 h-4 w-4" /> Back to dashboard
      </Link>

      <h1 className="mt-4 font-display text-3xl font-bold uppercase">Portfolio</h1>
      <p className="mt-2 text-muted-foreground">
        Showcase real project photos on your public profile. Up to {MAX_PROJECTS} projects, {MAX_PHOTOS} photos each.
      </p>

      {atProjectCap ? (
        <div className="mt-8 border border-border bg-card p-4 text-sm text-muted-foreground">
          You've reached the maximum of {MAX_PROJECTS} projects. Delete one below to add another.
        </div>
      ) : (
        <form onSubmit={handleCreate} className="mt-8 space-y-4 border border-border bg-card p-6">
          <h2 className="font-display text-lg font-bold uppercase">Add a project</h2>
          <div>
            <Label>Title *</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Kitchen remodel" />
          </div>
          <div>
            <Label>Description</Label>
            <Textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional details about the project" />
          </div>
          <div>
            <Label>Photos (1-{MAX_PHOTOS})</Label>
            <Input type="file" accept="image/png,image/jpeg,image/webp" multiple onChange={handleFileChange} />
            {files.length > 0 && <p className="mt-1 text-xs text-muted-foreground">{files.length} photo{files.length === 1 ? "" : "s"} selected</p>}
          </div>
          <Button type="submit" disabled={creating}>
            {creating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ImagePlus className="mr-2 h-4 w-4" />}
            Add project
          </Button>
        </form>
      )}

      <div className="mt-8 space-y-6">
        {loadingProjects ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        ) : projectList.length === 0 ? (
          <p className="text-sm text-muted-foreground">No projects yet.</p>
        ) : (
          projectList.map((project) => (
            <div key={project.id} className="border border-border bg-card p-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="font-medium">{project.title}</p>
                  {project.description && <p className="mt-1 text-sm text-foreground/80">{project.description}</p>}
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  className="shrink-0 text-destructive hover:text-destructive"
                  onClick={() => handleDeleteProject(project.id)}
                  disabled={deletingProjectId === project.id}
                >
                  {deletingProjectId === project.id ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <Trash2 className="mr-1 h-3 w-3" />}
                  Delete project
                </Button>
              </div>
              <div className="mt-3 flex flex-wrap gap-3">
                {project.photos.map((photo) => (
                  <div key={photo.id} className="relative h-24 w-24 shrink-0">
                    <img src={photo.photo_url} alt={project.title} className="h-full w-full object-cover" />
                    <button
                      type="button"
                      onClick={() => handleDeletePhoto(photo.id)}
                      disabled={deletingPhotoId === photo.id}
                      className="absolute right-1 top-1 bg-background/90 p-1 text-destructive hover:bg-background"
                      aria-label="Remove photo"
                    >
                      {deletingPhotoId === photo.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
