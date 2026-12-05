/** Opt in only when the external auth/inventory integration is ready to use again.
 * NEXT_PUBLIC flags are embedded at build time; rebuild after changing this value.
 */
export const CLERK_SUPABASE_ENABLED = process.env.NEXT_PUBLIC_ENABLE_CLERK_SUPABASE === 'true';
