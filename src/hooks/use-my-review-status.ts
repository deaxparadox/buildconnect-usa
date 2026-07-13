import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";

export interface MyReviewStatus {
  can_review: boolean;
  my_review_id: string | null;
  my_rating: number | null;
  my_comment: string | null;
}

export function useMyReviewStatus(targetUserId: string) {
  const { user } = useAuth();
  const userId = user?.id;
  const enabled = !!userId && userId !== targetUserId;

  const { data, isLoading } = useQuery({
    queryKey: ["my_review_status", targetUserId, userId],
    enabled,
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("get_my_review_status", {
        p_target_user_id: targetUserId,
      });
      if (error) throw error;
      // get_my_review_status is declared RETURNS public.my_review_status (a
      // non-SETOF composite), so it always comes back as a truthy object --
      // check my_review_id specifically to know whether a review exists,
      // never the object's own truthiness (same quirk as
      // get_own_contractor_profile / get_public_contractor_by_slug).
      return data as MyReviewStatus;
    },
  });

  return { status: data ?? null, isLoading: !enabled ? false : isLoading };
}
