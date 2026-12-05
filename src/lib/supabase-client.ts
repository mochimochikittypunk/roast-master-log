import { CLERK_SUPABASE_ENABLED } from './features';
import { createClient } from '@supabase/supabase-js';

export const createSupabaseClient = async (clerkToken: string | null) => {
    if (!CLERK_SUPABASE_ENABLED) throw new Error('Clerk/Supabase integration is disabled');
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

    const options = clerkToken
        ? {
            global: {
                headers: {
                    Authorization: `Bearer ${clerkToken}`,
                },
            },
        }
        : {};

    return createClient(supabaseUrl, supabaseAnonKey, options);
};
