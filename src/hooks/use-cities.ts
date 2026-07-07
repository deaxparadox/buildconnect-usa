import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export function useCities() {
  return useQuery({
    queryKey: ["cities"],
    queryFn: async () => {
      // "cities" isn't in the generated types yet (schema not regenerated) — same
      // cast pattern used for the RPC call and contractor_profiles_public elsewhere.
      const { data, error } = await (supabase as any)
        .from("cities")
        .select("id, slug, name")
        .order("sort_order");
      if (error) throw error;
      return data as { id: string; slug: string; name: string }[];
    },
    staleTime: 60 * 60 * 1000,
  });
}
