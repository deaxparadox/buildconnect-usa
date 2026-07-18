import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

export interface FeedItem {
  id: string;
  title: string;
  description: string | null;
  created_at: string;
  photos: { id: string; photo_url: string; created_at: string }[];
  contractor_id: string;
  company_name: string;
  logo_url: string | null;
  slug: string;
  like_count: number;
  liked_by_me: boolean;
  comment_count: number;
  saved_by_me: boolean;
}

interface Comment {
  id: string;
  comment: string;
  created_at: string;
  author_user_id: string;
  author_company_name: string | null;
  author_slug: string | null;
  author_logo_url: string | null;
}

interface ProjectFeedCardProps {
  item: FeedItem;
  user: { id: string } | null;
  authLoading: boolean;
  isAdmin: boolean;
  onItemChange: (updated: FeedItem) => void;
}

export function ProjectFeedCard({ item, user, authLoading, isAdmin, onItemChange }: ProjectFeedCardProps) {
  const [togglingLike, setTogglingLike] = useState(false);
  const [togglingSave, setTogglingSave] = useState(false);
  const [expandedComments, setExpandedComments] = useState(false);
  const [comments, setComments] = useState<Comment[] | null>(null);
  const [loadingComments, setLoadingComments] = useState(false);
  const [newCommentText, setNewCommentText] = useState("");
  const [postingComment, setPostingComment] = useState(false);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null);

  async function handleToggleLike() {
    setTogglingLike(true);
    try {
      const { data: nowLiked, error } = await (supabase as any).rpc("toggle_project_like", {
        p_project_id: item.id,
      });
      if (error) throw error;
      onItemChange({ ...item, liked_by_me: nowLiked, like_count: item.like_count + (nowLiked ? 1 : -1) });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update like");
    } finally {
      setTogglingLike(false);
    }
  }

  async function handleToggleSave() {
    setTogglingSave(true);
    try {
      const { data: nowSaved, error } = await (supabase as any).rpc("toggle_project_save", {
        p_project_id: item.id,
      });
      if (error) throw error;
      onItemChange({ ...item, saved_by_me: nowSaved });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update save");
    } finally {
      setTogglingSave(false);
    }
  }

  async function handleToggleComments() {
    const wasExpanded = expandedComments;
    setExpandedComments(!wasExpanded);

    if (wasExpanded || comments !== null) return;

    setLoadingComments(true);
    try {
      const { data, error } = await (supabase as any).rpc("get_project_comments", {
        p_project_id: item.id,
      });
      if (error) throw error;
      setComments((data ?? []) as Comment[]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load comments");
    } finally {
      setLoadingComments(false);
    }
  }

  async function handlePostComment() {
    const text = newCommentText.trim();
    if (!text) return;

    setPostingComment(true);
    try {
      const { error: postError } = await (supabase as any).rpc("post_project_comment", {
        p_project_id: item.id,
        p_comment: text,
      });
      if (postError) throw postError;

      const { data, error: fetchError } = await (supabase as any).rpc("get_project_comments", {
        p_project_id: item.id,
      });
      if (fetchError) throw fetchError;
      setComments((data ?? []) as Comment[]);
      onItemChange({ ...item, comment_count: item.comment_count + 1 });
      setNewCommentText("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to post comment");
    } finally {
      setPostingComment(false);
    }
  }

  async function handleDeleteComment(commentId: string) {
    setDeletingCommentId(commentId);
    try {
      const { error } = await (supabase as any).rpc("delete_project_comment", {
        p_comment_id: commentId,
      });
      if (error) throw error;
      setComments((prev) => (prev ?? []).filter((c) => c.id !== commentId));
      onItemChange({ ...item, comment_count: item.comment_count - 1 });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete comment");
    } finally {
      setDeletingCommentId(null);
    }
  }

  return (
    <div className="border border-border bg-card p-4">
      <div className="flex items-center justify-between gap-3">
        <Link to="/contractor/$slug" params={{ slug: item.slug }} className="flex items-center gap-3">
          {item.logo_url ? (
            <img src={item.logo_url} alt={item.company_name} className="h-10 w-10 object-cover" />
          ) : (
            <div className="h-10 w-10 bg-muted" />
          )}
          <span className="font-medium">{item.company_name}</span>
        </Link>
        {!authLoading && user && (
          <button
            onClick={handleToggleSave}
            disabled={togglingSave}
            className="text-sm text-muted-foreground hover:text-foreground"
            aria-label={item.saved_by_me ? "Unsave project" : "Save project"}
          >
            {item.saved_by_me ? "🔖" : "📑"}
          </button>
        )}
      </div>
      <div className="mt-3">
        <p className="font-medium">{item.title}</p>
        {item.description && <p className="mt-1 text-sm text-foreground/80">{item.description}</p>}
      </div>
      <div className="mt-3 flex flex-wrap gap-3">
        {item.photos.map((photo) => (
          <a key={photo.id} href={photo.photo_url} target="_blank" rel="noreferrer">
            <img src={photo.photo_url} alt={item.title} className="h-24 w-24 object-cover" />
          </a>
        ))}
      </div>
      <div className="mt-3">
        {authLoading ? null : user ? (
          <button
            onClick={handleToggleLike}
            disabled={togglingLike}
            className="text-sm text-muted-foreground hover:text-foreground"
          >
            {item.liked_by_me ? "♥" : "♡"} {item.like_count}
          </button>
        ) : (
          <Link
            to="/auth"
            search={{ mode: "signin" }}
            className="text-sm text-muted-foreground underline hover:text-foreground"
          >
            ♡ {item.like_count} — Sign in to like
          </Link>
        )}
      </div>
      <div className="mt-3">
        <button
          onClick={handleToggleComments}
          className="text-sm text-muted-foreground hover:text-foreground"
        >
          💬 {item.comment_count} — {expandedComments ? "Hide comments" : "View comments"}
        </button>

        {expandedComments && (
          <div className="mt-2 space-y-2 border-t border-border pt-2">
            {loadingComments ? (
              <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
            ) : (
              (comments ?? []).map((comment) => (
                <div key={comment.id} className="flex items-start justify-between gap-2 text-sm">
                  <div>
                    {comment.author_slug ? (
                      <Link
                        to="/contractor/$slug"
                        params={{ slug: comment.author_slug }}
                        className="font-medium hover:underline"
                      >
                        {comment.author_company_name ?? "A BuildConnect member"}
                      </Link>
                    ) : (
                      <span className="font-medium">A BuildConnect member</span>
                    )}
                    <p className="text-foreground/80">{comment.comment}</p>
                  </div>
                  {(user?.id === comment.author_user_id || isAdmin) && (
                    <button
                      onClick={() => handleDeleteComment(comment.id)}
                      disabled={deletingCommentId === comment.id}
                      className="shrink-0 text-xs text-muted-foreground hover:text-destructive"
                    >
                      Delete
                    </button>
                  )}
                </div>
              ))
            )}

            {authLoading ? null : user ? (
              <div className="flex gap-2">
                <textarea
                  value={newCommentText}
                  onChange={(e) => setNewCommentText(e.target.value)}
                  placeholder="Add a comment…"
                  className="flex-1 border border-border bg-background p-2 text-sm"
                  rows={1}
                  maxLength={1000}
                />
                <button
                  onClick={handlePostComment}
                  disabled={postingComment || !newCommentText.trim()}
                  className="shrink-0 text-sm text-muted-foreground hover:text-foreground"
                >
                  Post
                </button>
              </div>
            ) : (
              <Link
                to="/auth"
                search={{ mode: "signin" }}
                className="text-sm text-muted-foreground underline hover:text-foreground"
              >
                Sign in to comment
              </Link>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
