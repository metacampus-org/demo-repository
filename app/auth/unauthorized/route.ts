import type { NextRequest } from 'next/server';
import { unauthorizedPage } from '@/lib/admin-auth-pages';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  return unauthorizedPage(request.nextUrl.searchParams.get('reason') || 'not_authorized');
}
