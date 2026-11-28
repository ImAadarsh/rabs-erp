import { useEffect, useMemo, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useSession } from './use-session';
import { toast } from 'sonner';
import { allowedPagesFromSession, canAccessPath } from '@/lib/page-access';

/**
 * Hook to check if user may open the current page.
 * Allows SUPER_ADMIN, any of `requiredRoles`, or an explicit IAM page grant for this path.
 * Redirects to `redirectTo` (default `/rabs`) when denied; to `/login` when unauthenticated.
 */
export function useRoleCheck(requiredRoles: string[], redirectTo = '/rabs') {
  const { session, hydrated } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const deniedToastShown = useRef(false);

  const rolesKey = useMemo(
    () => requiredRoles.map((r) => r.toUpperCase()).sort().join('|'),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [requiredRoles.join('|')]
  );

  const hasAccess = useMemo(() => {
    if (!hydrated || !session?.accessToken) return false;

    const userRoles = session.user?.roles || [];
    const roleCodes = userRoles
      .map((r: any) => (typeof r === 'string' ? r : r?.code || r?.name || ''))
      .map((r: string) => r.toUpperCase());

    const needed = rolesKey ? rolesKey.split('|') : [];
    const hasRequiredRole =
      roleCodes.includes('SUPER_ADMIN') || needed.some((role) => roleCodes.includes(role));
    const allowedPages = allowedPagesFromSession(session);
    const hasPageGrant = canAccessPath(pathname, allowedPages);

    return hasRequiredRole || hasPageGrant;
  }, [hydrated, session, rolesKey, pathname]);

  useEffect(() => {
    if (!hydrated) return;

    if (!session?.accessToken) {
      router.replace('/login');
      return;
    }

    if (!hasAccess) {
      if (!deniedToastShown.current) {
        deniedToastShown.current = true;
        toast.error('You do not have permission to access this page. Please contact an administrator.');
      }
      router.replace(redirectTo);
      return;
    }

    deniedToastShown.current = false;
  }, [hydrated, session, hasAccess, router, redirectTo]);

  return { hasAccess, hydrated };
}
