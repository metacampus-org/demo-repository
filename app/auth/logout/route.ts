import { ADMIN_COOKIE_NAME, clearCookie, redirectTo } from '@/lib/admin-google-auth';

export const dynamic = 'force-dynamic';

export async function GET() {
  const res = redirectTo('/');
  clearCookie(res, ADMIN_COOKIE_NAME, '/');
  return res;
}
