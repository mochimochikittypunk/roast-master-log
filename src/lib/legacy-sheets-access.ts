import { CLERK_SUPABASE_ENABLED } from './features';
import { auth } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';

/** The legacy spreadsheet is shared storage, not a per-user log database. Only its configured owner may access it. */
export async function checkLegacySheetsAccess() {
    if (!CLERK_SUPABASE_ENABLED) return NextResponse.json({ error: 'Integration is disabled' }, { status: 404 });
    const ownerId = process.env.LEGACY_SHEETS_OWNER_ID;
    if (!ownerId) return NextResponse.json({ error: 'Legacy Sheets API is disabled' }, { status: 404 });
    const { userId } = await auth();
    if (!userId) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    if (userId !== ownerId) return NextResponse.json({ error: 'Access denied' }, { status: 403 });
    return null;
}
