import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/admin/moderation")({
  head: () => ({ meta: [{ title: "Moderation — Admin — BuildConnect USA" }] }),
  component: AdminModeration,
});

interface ReviewRow {
  id: string;
  rating: number;
  comment: string;
  created_at: string;
  reviewer_company_name: string | null;
  reviewer_slug: string | null;
  reviewee_company_name: string | null;
  reviewee_slug: string | null;
}

interface ProjectRow {
  id: string;
  title: string;
  description: string | null;
  created_at: string;
  contractor_company_name: string;
  contractor_slug: string;
  photo_count: number;
}

function AdminModeration() {
  const [reviews, setReviews] = useState<ReviewRow[]>([]);
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [deletingReviewId, setDeletingReviewId] = useState<string | null>(null);
  const [deletingProjectId, setDeletingProjectId] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      (supabase as any).rpc("admin_list_all_reviews"),
      (supabase as any).rpc("admin_list_all_projects"),
    ])
      .then(([reviewsRes, projectsRes]) => {
        if (!reviewsRes.error) setReviews((reviewsRes.data ?? []) as ReviewRow[]);
        if (!projectsRes.error) setProjects((projectsRes.data ?? []) as ProjectRow[]);
      })
      .finally(() => setLoading(false));
  }, []);

  const filteredReviews = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return reviews;
    return reviews.filter(
      (r) =>
        (r.reviewer_company_name ?? "").toLowerCase().includes(q) ||
        (r.reviewee_company_name ?? "").toLowerCase().includes(q),
    );
  }, [reviews, search]);

  const filteredProjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter((p) => p.contractor_company_name.toLowerCase().includes(q));
  }, [projects, search]);

  async function handleDeleteReview(reviewId: string) {
    setDeletingReviewId(reviewId);
    try {
      const { error } = await (supabase as any).rpc("delete_review", { p_review_id: reviewId });
      if (error) throw error;
      setReviews((prev) => prev.filter((r) => r.id !== reviewId));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete review");
    } finally {
      setDeletingReviewId(null);
    }
  }

  async function handleDeleteProject(projectId: string) {
    setDeletingProjectId(projectId);
    try {
      const { error } = await (supabase as any).rpc("delete_project", { p_project_id: projectId });
      if (error) throw error;
      setProjects((prev) => prev.filter((p) => p.id !== projectId));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete project");
    } finally {
      setDeletingProjectId(null);
    }
  }

  if (loading) {
    return (
      <div className="container-app flex min-h-[40vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="container-app py-12 max-w-3xl">
      <h1 className="mt-4 font-display text-3xl font-bold uppercase">Moderation</h1>

      <input
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Filter by company name…"
        className="mt-6 w-full border border-border bg-background p-2 text-sm"
      />

      <h2 className="mt-8 font-display text-xl font-bold uppercase">
        Reviews ({filteredReviews.length})
      </h2>
      {filteredReviews.length === 0 ? (
        <p className="mt-4 text-muted-foreground">No reviews match.</p>
      ) : (
        <div className="mt-4 divide-y divide-border border border-border">
          {filteredReviews.map((r) => (
            <div key={r.id} className="flex items-start justify-between gap-4 p-4">
              <div>
                <p className="text-sm text-muted-foreground">
                  {r.reviewer_slug ? (
                    <Link to="/contractor/$slug" params={{ slug: r.reviewer_slug }} className="hover:underline">
                      {r.reviewer_company_name ?? "A BuildConnect member"}
                    </Link>
                  ) : (
                    <span>A BuildConnect member</span>
                  )}
                  {" → "}
                  {r.reviewee_slug ? (
                    <Link to="/contractor/$slug" params={{ slug: r.reviewee_slug }} className="hover:underline">
                      {r.reviewee_company_name ?? "A BuildConnect member"}
                    </Link>
                  ) : (
                    <span>A BuildConnect member</span>
                  )}
                </p>
                <p className="mt-1 font-medium">{"★".repeat(r.rating)}</p>
                <p className="mt-1 text-sm">{r.comment}</p>
              </div>
              <button
                onClick={() => handleDeleteReview(r.id)}
                disabled={deletingReviewId === r.id}
                className="shrink-0 text-xs text-muted-foreground hover:text-destructive"
              >
                Delete
              </button>
            </div>
          ))}
        </div>
      )}

      <h2 className="mt-8 font-display text-xl font-bold uppercase">
        Projects ({filteredProjects.length})
      </h2>
      {filteredProjects.length === 0 ? (
        <p className="mt-4 text-muted-foreground">No projects match.</p>
      ) : (
        <div className="mt-4 divide-y divide-border border border-border">
          {filteredProjects.map((p) => (
            <div key={p.id} className="flex items-start justify-between gap-4 p-4">
              <div>
                <Link
                  to="/contractor/$slug"
                  params={{ slug: p.contractor_slug }}
                  className="text-sm text-muted-foreground hover:underline"
                >
                  {p.contractor_company_name}
                </Link>
                <p className="mt-1 font-medium">{p.title}</p>
                <p className="mt-1 text-sm text-muted-foreground">{p.photo_count} photo(s)</p>
              </div>
              <button
                onClick={() => handleDeleteProject(p.id)}
                disabled={deletingProjectId === p.id}
                className="shrink-0 text-xs text-muted-foreground hover:text-destructive"
              >
                Delete
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
