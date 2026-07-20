import { useState, useRef, useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, Heart, MessageSquare, Mail, Star, CheckCircle, XCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useNotificationCount } from "@/hooks/use-notification-count";

type NotificationType =
  | "project_liked"
  | "project_commented"
  | "new_message"
  | "new_review"
  | "verification_approved"
  | "verification_rejected";

interface Notification {
  id: string;
  type: NotificationType;
  title: string;
  body: string | null;
  link: string | null;
  is_read: boolean;
  created_at: string;
}

function timeAgo(iso: string): string {
  const diff = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 604800) return `${Math.floor(diff / 86400)}d ago`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function NotifIcon({ type }: { type: NotificationType }) {
  switch (type) {
    case "project_liked":
      return <Heart className="h-4 w-4 text-rose-500" />;
    case "project_commented":
      return <MessageSquare className="h-4 w-4 text-blue-500" />;
    case "new_message":
      return <Mail className="h-4 w-4 text-violet-500" />;
    case "new_review":
      return <Star className="h-4 w-4 text-amber-500" />;
    case "verification_approved":
      return <CheckCircle className="h-4 w-4 text-emerald-500" />;
    case "verification_rejected":
      return <XCircle className="h-4 w-4 text-red-500" />;
  }
}

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const { count } = useNotificationCount();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const dropdownRef = useRef<HTMLDivElement>(null);

  const { data: notifications, isFetching } = useQuery<Notification[]>({
    queryKey: ["notifications"],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("get_my_notifications");
      if (error) throw error;
      return (data as Notification[]) ?? [];
    },
  });

  // Mark all read when dropdown opens and there are unread items
  useEffect(() => {
    if (!open || count === 0) return;
    (supabase as any).rpc("mark_all_notifications_read").then(() => {
      qc.invalidateQueries({ queryKey: ["notification_count"] });
      qc.invalidateQueries({ queryKey: ["notifications"] });
    });
  }, [open, count, qc]);

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    if (open) document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [open]);

  function handleNotifClick(notif: Notification) {
    setOpen(false);
    if (notif.link) navigate({ to: notif.link as any });
  }

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        onClick={() => setOpen((v) => !v)}
        aria-label="Notifications"
        className="relative flex h-9 w-9 items-center justify-center rounded-full text-foreground/80 transition-colors hover:bg-accent hover:text-foreground"
      >
        <Bell className="h-5 w-5" />
        {count > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-gold px-1 text-[10px] font-bold text-gold-foreground">
            {count > 99 ? "99+" : count}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-11 z-50 w-80 rounded-md border border-border bg-background shadow-lg">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <span className="text-sm font-semibold">Notifications</span>
            {notifications && notifications.length > 0 && (
              <button
                onClick={() => {
                  (supabase as any).rpc("mark_all_notifications_read").then(() => {
                    qc.invalidateQueries({ queryKey: ["notification_count"] });
                    qc.invalidateQueries({ queryKey: ["notifications"] });
                  });
                }}
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                Mark all read
              </button>
            )}
          </div>

          {/* List */}
          <div className="max-h-96 overflow-y-auto">
            {isFetching ? (
              <div className="flex items-center justify-center py-8">
                <div className="h-5 w-5 animate-spin rounded-full border-2 border-border border-t-foreground" />
              </div>
            ) : !notifications || notifications.length === 0 ? (
              <div className="py-8 text-center text-sm text-muted-foreground">
                No notifications yet.
              </div>
            ) : (
              notifications.map((notif) => (
                <button
                  key={notif.id}
                  onClick={() => handleNotifClick(notif)}
                  className={`flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-accent ${
                    !notif.is_read ? "bg-accent/40" : ""
                  }`}
                >
                  <div className="mt-0.5 shrink-0">
                    <NotifIcon type={notif.type} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium leading-snug text-foreground">
                      {notif.title}
                    </p>
                    {notif.body && (
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {notif.body}
                      </p>
                    )}
                    <p className="mt-1 text-[11px] text-muted-foreground/70">
                      {timeAgo(notif.created_at)}
                    </p>
                  </div>
                  {!notif.is_read && (
                    <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-gold" />
                  )}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
