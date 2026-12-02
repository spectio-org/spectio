import { useRouter } from "@tanstack/react-router";

/** Back to where the user came from: the previous entry of the app's own history, so the page they left
 * (its tab, its view, its search) is as they left it; `fallback` when the page was opened from a link. */
export function useBack() {
  const router = useRouter();
  return (fallback: () => void) => ((router.history.location.state.__TSR_index ?? 0) > 0 ? router.history.back() : fallback());
}
