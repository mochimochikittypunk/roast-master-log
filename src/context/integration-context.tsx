'use client';

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { ClerkProvider, useAuth } from '@clerk/nextjs';
import { CLERK_SUPABASE_ENABLED } from '@/lib/features';

type IntegrationAuth = {
    isLoaded: boolean;
    userId: string | null | undefined;
    getToken: (options?: { template?: string }) => Promise<string | null>;
};
const disabledAuth: IntegrationAuth = { isLoaded: true, userId: null, getToken: async () => null };
const IntegrationContext = createContext<IntegrationAuth>(disabledAuth);

function ConnectedIntegration({ children }: { children: ReactNode }) {
    const { isLoaded, userId, getToken } = useAuth();
    const value = useMemo(() => ({ isLoaded, userId, getToken }), [isLoaded, userId, getToken]);
    return <IntegrationContext.Provider value={value}>{children}</IntegrationContext.Provider>;
}

export function IntegrationProvider({ children }: { children: ReactNode }) {
    if (!CLERK_SUPABASE_ENABLED) return <IntegrationContext.Provider value={disabledAuth}>{children}</IntegrationContext.Provider>;
    return <ClerkProvider><ConnectedIntegration>{children}</ConnectedIntegration></ClerkProvider>;
}

export const useIntegrationAuth = () => useContext(IntegrationContext);
