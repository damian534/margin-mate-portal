// Connect is staff-only (Dec 2026): a referral-partner account, or an account with no role, may not use any
// function that reads or writes CRM data or sends email. Dependency-free so the browser tests can import it.
export const STAFF_ROLES = ["broker", "broker_staff", "super_admin", "tenant_owner", "platform_owner"] as const;
export const STAFF_ONLY_ERROR = "This portal is for Margin staff";

export const hasStaffRole = (roles: readonly (string | null | undefined)[]) => roles.some((role) => (STAFF_ROLES as readonly string[]).includes(role ?? ""));

type RolesClient = { from: (table: string) => any };
/** True only when the user's saved roles include a staff role. Any read failure counts as not staff. */
export async function callerIsStaff(client: RolesClient, userId: string | null | undefined): Promise<boolean> {
  if (!userId) return false;
  const { data, error } = await client.from("user_roles").select("role").eq("user_id", userId);
  if (error || !Array.isArray(data)) return false;
  return hasStaffRole(data.map((row: { role: string }) => row.role));
}

export const staffOnlyResponse = (headers: Record<string, string>) =>
  new Response(JSON.stringify({ error: STAFF_ONLY_ERROR }), { status: 403, headers: { ...headers, "Content-Type": "application/json" } });
