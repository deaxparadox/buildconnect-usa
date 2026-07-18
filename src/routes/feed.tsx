import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useIsAdmin } from "@/hooks/use-is-admin";

export const Route = createFileRoute("/feed")({
  head: () => ({
    meta: [
      { title: "Project Feed — BuildConnect USA" },
      { name: "description", content: "Real construction projects from verified pros across America." },
    ],
  }),
  component: ProjectFeed,
});

interface FeedItem {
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

const PAGE_SIZE = 20;

async function fetchFeedPage(cursor: { created_at: string; id: string } | null): Promise<FeedItem[]> {
  const { data, error } = await (supabase as any).rpc("get_project_feed", {
    cursor_created_at: cursor?.created_at ?? null,
    cursor_id: cursor?.id ?? null,
    page_size: PAGE_SIZE,
  });
  if (error) throw error;
  return (data ?? []) as FeedItem[];
}

function ProjectFeed() {
  const { user, loading: authLoading } = useAuth();
  const { isAdmin } = useIsAdmin();
  const [expandedCommentIds, setExpandedCommentIds] = useState<Set<string>>(new Set());
  const [commentsByProjectId, setCommentsByProjectId] = useState<Record<string, Comment[]>>({});
  const [loadingCommentsId, setLoadingCommentsId] = useState<string | null>(null);
  const [newCommentText, setNewCommentText] = useState<Record<string, string>>({});
  const [postingCommentId, setPostingCommentId] = useState<string | null>(null);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null);
  const [items, setItems] = useState<FeedItem[]>([]);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [error, setError] = useState(false);
  const [togglingLikeId, setTogglingLikeId] = useState<string | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const fetchingRef = useRef(false);
  const itemsRef = useRef<FeedItem[]>([]);

  async function handleToggleLike(projectId: string) {
    setTogglingLikeId(projectId);
    try {
      const { data: nowLiked, error: toggleError } = await (supabase as any).rpc("toggle_project_like", {
        p_project_id: projectId,
      });
      if (toggleError) throw toggleError;
      setItems((prev) =>
        prev.map((item) =>
          item.id === projectId
            ? { ...item, liked_by_me: nowLiked, like_count: item.like_count + (nowLiked ? 1 : -1) }
            : item,
        ),
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update like");
    } finally {
      setTogglingLikeId(null);
    }
  }

  async function handleToggleComments(projectId: string) {
    const isCurrentlyExpanded = expandedCommentIds.has(projectId);
    setExpandedCommentIds((prev) => {
      const next = new Set(prev);
      if (isCurrentlyExpanded) {
        next.delete(projectId);
      } else {
        next.add(projectId);
      }
      return next;
    });

    if (isCurrentlyExpanded || commentsByProjectId[projectId]) return;

    setLoadingCommentsId(projectId);
    try {
      const { data, error: fetchError } = await (supabase as any).rpc("get_project_comments", {
        p_project_id: projectId,
      });
      if (fetchError) throw fetchError;
      setCommentsByProjectId((prev) => ({ ...prev, [projectId]: (data ?? []) as Comment[] }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load comments");
    } finally {
      setLoadingCommentsId(null);
    }
  }

  async function handlePostComment(projectId: string) {
    const text = (newCommentText[projectId] ?? "").trim();
    if (!text) return;

    setPostingCommentId(projectId);
    try {
      const { error: postError } = await (supabase as any).rpc("post_project_comment", {
        p_project_id: projectId,
        p_comment: text,
      });
      if (postError) throw postError;

      const { data, error: fetchError } = await (supabase as any).rpc("get_project_comments", {
        p_project_id: projectId,
      });
      if (fetchError) throw fetchError;
      setCommentsByProjectId((prev) => ({ ...prev, [projectId]: (data ?? []) as Comment[] }));
      setItems((prev) =>
        prev.map((item) => (item.id === projectId ? { ...item, comment_count: item.comment_count + 1 } : item)),
      );
      setNewCommentText((prev) => ({ ...prev, [projectId]: "" }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to post comment");
    } finally {
      setPostingCommentId(null);
    }
  }

  async function handleDeleteComment(projectId: string, commentId: string) {
    setDeletingCommentId(commentId);
    try {
      const { error: deleteError } = await (supabase as any).rpc("delete_project_comment", {
        p_comment_id: commentId,
      });
      if (deleteError) throw deleteError;
      setCommentsByProjectId((prev) => ({
        ...prev,
        [projectId]: (prev[projectId] ?? []).filter((c) => c.id !== commentId),
      }));
      setItems((prev) =>
        prev.map((item) => (item.id === projectId ? { ...item, comment_count: item.comment_count - 1 } : item)),
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete comment");
    } finally {
      setDeletingCommentId(null);
    }
  }

  useEffect(() => {
    fetchFeedPage(null)
      .then((page) => {
        setItems(page);
        setHasMore(page.length === PAGE_SIZE);
      })
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : "Failed to load the feed");
        setError(true);
      })
      .finally(() => setLoadingInitial(false));
  }, []);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    if (loadingInitial || !hasMore) return;
    const sentinel = sentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting) return;
        if (fetchingRef.current) return;
        const last = itemsRef.current[itemsRef.current.length - 1];
        if (!last) return;
        fetchingRef.current = true;
        setLoadingMore(true);
        fetchFeedPage({ created_at: last.created_at, id: last.id })
          .then((page) => {
            setItems((prev) => [...prev, ...page]);
            setHasMore(page.length === PAGE_SIZE);
          })
          .catch((err) => {
            toast.error(err instanceof Error ? err.message : "Failed to load more projects");
            setHasMore(false);
          })
          .finally(() => {
            setLoadingMore(false);
            fetchingRef.current = false;
          });
      },
      { rootMargin: "200px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [loadingInitial, hasMore]);

  if (loadingInitial) {
    return (
      <div className="container-app flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="container-app py-16">
      <h1 className="font-display text-4xl font-bold uppercase">Project Feed</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        Photos, before/afters, and jobsite updates from contractors on the network.
      </p>

      {error ? (
        <p className="mt-8 text-destructive">Something went wrong loading the feed. Please try again.</p>
      ) : items.length === 0 ? (
        <p className="mt-8 text-muted-foreground">No projects yet.</p>
      ) : (
        <div className="mt-8 space-y-6">
          {items.map((item) => (
            <div key={item.id} className="border border-border bg-card p-4">
              <Link to="/contractor/$slug" params={{ slug: item.slug }} className="flex items-center gap-3">
                {item.logo_url ? (
                  <img src={item.logo_url} alt={item.company_name} className="h-10 w-10 object-cover" />
                ) : (
                  <div className="h-10 w-10 bg-muted" />
                )}
                <span className="font-medium">{item.company_name}</span>
              </Link>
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
                    onClick={() => handleToggleLike(item.id)}
                    disabled={togglingLikeId === item.id}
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
                  onClick={() => handleToggleComments(item.id)}
                  className="text-sm text-muted-foreground hover:text-foreground"
                >
                  💬 {item.comment_count} — {expandedCommentIds.has(item.id) ? "Hide comments" : "View comments"}
                </button>

                {expandedCommentIds.has(item.id) && (
                  <div className="mt-2 space-y-2 border-t border-border pt-2">
                    {loadingCommentsId === item.id ? (
                      <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                    ) : (
                      (commentsByProjectId[item.id] ?? []).map((comment) => (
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
                              onClick={() => handleDeleteComment(item.id, comment.id)}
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
                          value={newCommentText[item.id] ?? ""}
                          onChange={(e) =>
                            setNewCommentText((prev) => ({ ...prev, [item.id]: e.target.value }))
                          }
                          placeholder="Add a comment…"
                          className="flex-1 border border-border bg-background p-2 text-sm"
                          rows={1}
                          maxLength={1000}
                        />
                        <button
                          onClick={() => handlePostComment(item.id)}
                          disabled={
                            postingCommentId === item.id || !(newCommentText[item.id] ?? "").trim()
                          }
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
          ))}
        </div>
      )}

      {hasMore && (
        <div ref={sentinelRef} className="mt-6 flex items-center justify-center py-4">
          {loadingMore && <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />}
        </div>
      )}
    </div>
  );
}
