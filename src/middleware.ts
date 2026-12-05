import { NextResponse } from 'next/server';
import { CLERK_SUPABASE_ENABLED } from './lib/features';
import { clerkMiddleware } from "@clerk/nextjs/server";

export default CLERK_SUPABASE_ENABLED ? clerkMiddleware() : function middleware() { return NextResponse.next(); };

export const config = {
    matcher: [
        // Skip Next.js internals and all static files, unless found in search params
        '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
        // Always run for API routes
        '/(api|trpc)(.*)',
    ],
};
