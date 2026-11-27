import { useAuthStore } from "~/lib/api";

/** `const can = useCan(); can("permohonan.buat")`: does the signed-in user have this permission (Ijin page)? */
export function useCan() {
  const permissions = useAuthStore((s) => s.user?.permissions);
  return (permission: string) => !!permissions?.includes(permission);
}

/** The Administratif part (master data, user, ijin) is for the Admin role alone; it is a role, not a permission. */
export function useIsAdmin() {
  return useAuthStore((s) => s.user?.role === "admin");
}
