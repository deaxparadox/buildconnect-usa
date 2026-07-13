import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Star, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useMyReviewStatus } from "@/hooks/use-my-review-status";
import { useIsAdmin } from "@/hooks/use-is-admin";

export interface ReviewWithReviewer {
  id: string;
  rating: number;
  comment: string;
  created_at: string;
  updated_at: string;
  reviewer_user_id: string;
  reviewer_company_name: string | null;
  reviewer_slug: string | null;
  reviewer_logo_url: string | null;
}

function StarRow({ rating }: { rating: number }) {
  return (
    <div className="flex">
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} className={`h-4 w-4 ${n <= rating ? "fill-gold text-gold" : "text-muted-foreground"}`} />
      ))}
    </div>
  );
}

function StarPicker({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <div className="flex gap-1">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" onClick={() => onChange(n)} aria-label={`${n} star${n === 1 ? "" : "s"}`}>
          <Star className={`h-6 w-6 ${n <= value ? "fill-gold text-gold" : "text-muted-foreground"}`} />
        </button>
      ))}
    </div>
  );
}

export function ContractorReviewsSection({
  slug,
  targetUserId,
  reviews,
  viewerUserId,
  authLoading,
}: {
  slug: string;
  targetUserId: string;
  reviews: ReviewWithReviewer[];
  viewerUserId: string | null;
  authLoading: boolean;
}) {
  const qc = useQueryClient();
  const { status, isLoading: loadingStatus } = useMyReviewStatus(targetUserId);
  const { isAdmin } = useIsAdmin();
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [initialized, setInitialized] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deletingReviewId, setDeletingReviewId] = useState<string | null>(null);

  // Pre-fill the form from the caller's existing review exactly once, when
  // the status query first resolves -- using an effect (not an inline `||`
  // fallback in the render) so that clearing the textarea to type something
  // new doesn't snap back to the old value on every re-render.
  useEffect(() => {
    if (!initialized && status?.my_review_id) {
      setRating(status.my_rating ?? 0);
      setComment(status.my_comment ?? "");
      setInitialized(true);
    }
  }, [status, initialized]);

  const isEditing = !!status?.my_review_id;

  async function refresh() {
    await qc.invalidateQueries({ queryKey: ["contractor", slug] });
    await qc.invalidateQueries({ queryKey: ["my_review_status", targetUserId, viewerUserId] });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (rating < 1) {
      toast.error("Pick a star rating");
      return;
    }
    if (comment.trim().length === 0) {
      toast.error("Write a comment");
      return;
    }
    setSubmitting(true);
    try {
      const { error } = await (supabase as any).rpc("submit_review", {
        p_reviewee_user_id: targetUserId,
        p_rating: rating,
        p_comment: comment.trim(),
      });
      if (error) throw error;
      toast.success(isEditing ? "Review updated" : "Review submitted");
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to submit review");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (!status?.my_review_id) return;
    setDeleting(true);
    try {
      // delete_review is a SECURITY DEFINER RPC, not a direct table delete --
      // Postgres requires a DELETE to satisfy both a SELECT/ALL policy and a
      // DELETE/ALL policy, and this table deliberately has no SELECT policy
      // at all (see the Task 5 follow-up migrations/report for how a plain
      // RLS DELETE policy was found to silently no-op). Same `as any` cast
      // as submit_review/get_my_review_status -- the RPC isn't in the
      // generated types yet.
      const { error } = await (supabase as any).rpc("delete_review", { p_review_id: status.my_review_id });
      if (error) throw error;
      toast.success("Review deleted");
      setRating(0);
      setComment("");
      setInitialized(false);
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete review");
    } finally {
      setDeleting(false);
    }
  }

  // Admin moderation path -- delete_review's own internal check already
  // permits an admin to delete ANY review, but that's only reachable if the
  // UI offers a way to trigger it on a review that isn't the viewer's own.
  // This is separate from handleDelete above (which only ever targets the
  // viewer's own review via status.my_review_id).
  async function handleAdminDelete(reviewId: string) {
    setDeletingReviewId(reviewId);
    try {
      const { error } = await (supabase as any).rpc("delete_review", { p_review_id: reviewId });
      if (error) throw error;
      toast.success("Review removed");
      await refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to remove review");
    } finally {
      setDeletingReviewId(null);
    }
  }

  const isOwnProfile = viewerUserId === targetUserId;
  const showComposer = !isOwnProfile && !authLoading && !!viewerUserId && !loadingStatus && !!status?.can_review;

  return (
    <div>
      <h2 className="font-display text-xl font-bold uppercase">Reviews</h2>

      {showComposer && (
        <form onSubmit={handleSubmit} className="mt-4 space-y-3 border border-border bg-card p-4">
          <p className="text-sm font-medium">{isEditing ? "Edit your review" : "Write a review"}</p>
          <StarPicker value={rating} onChange={setRating} />
          <Textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="How was working with them?"
            rows={3}
          />
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={submitting}>
              {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {isEditing ? "Update review" : "Submit review"}
            </Button>
            {isEditing && (
              <Button type="button" size="sm" variant="outline" onClick={handleDelete} disabled={deleting}>
                {deleting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Delete
              </Button>
            )}
          </div>
        </form>
      )}

      <div className="mt-6 space-y-4">
        {reviews.length === 0 && <p className="text-sm text-muted-foreground">No reviews yet.</p>}
        {reviews.map((r) => (
          <div key={r.id} className="border border-border bg-card p-4">
            <div className="flex items-center justify-between">
              {r.reviewer_company_name ? (
                <Link to="/contractor/$slug" params={{ slug: r.reviewer_slug! }} className="font-medium underline">
                  {r.reviewer_company_name}
                </Link>
              ) : (
                <span className="font-medium text-muted-foreground">A BuildConnect member</span>
              )}
              <StarRow rating={r.rating} />
            </div>
            <p className="mt-2 text-sm text-foreground/80">{r.comment}</p>
            <div className="mt-2 flex items-center justify-between">
              <p className="text-xs text-muted-foreground">
                {new Date(r.created_at).toLocaleDateString()}
                {r.updated_at !== r.created_at && " (edited)"}
              </p>
              {isAdmin && r.reviewer_user_id !== viewerUserId && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-auto p-0 text-xs text-destructive hover:text-destructive"
                  onClick={() => handleAdminDelete(r.id)}
                  disabled={deletingReviewId === r.id}
                >
                  {deletingReviewId === r.id && <Loader2 className="mr-1 h-3 w-3 animate-spin" />} Remove (admin)
                </Button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
