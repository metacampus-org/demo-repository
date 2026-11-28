import { NextRequest, NextResponse } from 'next/server';
import { getSQLiteService } from '@/lib/sqlite-service';
import { isValidEduEmail, EDU_EMAIL_ERROR } from '@/lib/edu-email';
import { isDemoReadOnly } from '@/lib/demo-mode';
import { rateLimit, trustedClientIp } from '@/lib/rate-limit';
import {
  MAX_VERIFICATION_DOCUMENTS,
  releaseNotifySlot,
  reserveNotifySlot,
  sendSignupNotification,
} from '@/lib/signup-notify';

const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

// Per-IP limit for this form, on top of the global API limit in middleware.
// In-memory, so best effort on serverless (each instance keeps its own count).
const SIGNUP_LIMIT = 5;
const SIGNUP_WINDOW_MS = 10 * 60_000;
const TURNSTILE_TIMEOUT_MS = 3_000;

export async function POST(request: NextRequest) {
  try {
    const limit = rateLimit(`signup:${trustedClientIp(request)}`, SIGNUP_LIMIT, SIGNUP_WINDOW_MS);
    if (!limit.allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many sign-up attempts. Please try again later.' },
        {
          status: 429,
          headers: { 'Retry-After': String(Math.ceil(limit.resetMs / 1000)) },
        }
      );
    }

    let body: Record<string, unknown>;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: 'Invalid JSON request body' },
        { status: 400 }
      );
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json(
        { success: false, error: 'Request body must be a JSON object' },
        { status: 400 }
      );
    }

    const institutionName =
      typeof body.institutionName === 'string' ? body.institutionName.trim() : '';
    const contactName = typeof body.contactName === 'string' ? body.contactName.trim() : '';
    const contactTitle = typeof body.contactTitle === 'string' ? body.contactTitle.trim() : '';
    const contactEmail = typeof body.contactEmail === 'string' ? body.contactEmail.trim() : '';
    const contactPhone = typeof body.contactPhone === 'string' ? body.contactPhone.trim() : '';
    const institutionWebsite =
      typeof body.institutionWebsite === 'string' ? body.institutionWebsite.trim() : '';
    const turnstileToken =
      typeof body.turnstileToken === 'string' ? body.turnstileToken.trim() : '';

    // Validate required fields
    if (!institutionName || !contactName || !contactTitle || !contactEmail || !institutionWebsite) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Missing required fields: institutionName, contactName, contactTitle, contactEmail, institutionWebsite',
        },
        { status: 400 }
      );
    }

    // Strict .edu email validation (case-insensitive)
    if (!isValidEduEmail(contactEmail)) {
      return NextResponse.json(
        {
          success: false,
          error: EDU_EMAIL_ERROR,
        },
        { status: 400 }
      );
    }

    // Validate website URL format (http/https)
    try {
      const parsedUrl = new URL(institutionWebsite);
      if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
        throw new Error('Invalid URL protocol');
      }
    } catch {
      return NextResponse.json(
        {
          success: false,
          error: 'Invalid website URL format (must start with http:// or https://)',
        },
        { status: 400 }
      );
    }

    // Require Cloudflare Turnstile CAPTCHA token
    if (!turnstileToken) {
      return NextResponse.json(
        {
          success: false,
          error: 'CAPTCHA verification is required.',
        },
        { status: 400 }
      );
    }

    const turnstileSecret = process.env.TURNSTILE_SECRET_KEY?.trim();
    if (!turnstileSecret) {
      console.error('TURNSTILE_SECRET_KEY is not configured');
      return NextResponse.json(
        {
          success: false,
          error: 'CAPTCHA verification is not configured on the server.',
        },
        { status: 500 }
      );
    }

    // Verify Turnstile token with Cloudflare
    try {
      const formParams = new URLSearchParams({
        secret: turnstileSecret,
        response: turnstileToken,
      });

      const forwardedFor = request.headers.get('x-forwarded-for');
      const remoteIp = forwardedFor
        ? forwardedFor.split(',')[0].trim()
        : request.headers.get('x-real-ip')?.trim();
      if (remoteIp) {
        formParams.set('remoteip', remoteIp);
      }

      const verifyRes = await fetch(TURNSTILE_VERIFY_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: formParams.toString(),
        signal: AbortSignal.timeout(TURNSTILE_TIMEOUT_MS),
      });

      const verifyData = (await verifyRes.json().catch(() => null)) as {
        success?: boolean;
        'error-codes'?: string[];
      } | null;

      if (!verifyRes.ok && !verifyData) {
        console.error('Turnstile siteverify HTTP error:', verifyRes.status);
        return NextResponse.json(
          {
            success: false,
            error: 'CAPTCHA verification service returned an error. Please try again.',
          },
          { status: 502 }
        );
      }

      if (!verifyData?.success) {
        return NextResponse.json(
          {
            success: false,
            error: 'CAPTCHA verification failed. Please complete the challenge and try again.',
            codes: verifyData?.['error-codes'] || [],
          },
          { status: 400 }
        );
      }
    } catch (error) {
      console.error('Error verifying Turnstile token:', error);
      return NextResponse.json(
        {
          success: false,
          error: 'Failed to verify CAPTCHA token. Please try again.',
        },
        { status: 502 }
      );
    }

    // Normalize optional verification documents
    let verificationDocuments: string[] = [];
    if (Array.isArray(body.verificationDocuments)) {
      verificationDocuments = body.verificationDocuments
        .filter((d): d is string => typeof d === 'string')
        .map((d) => d.trim())
        .filter(Boolean);
    } else if (typeof body.verificationDocuments === 'string') {
      verificationDocuments = body.verificationDocuments
        .split('\n')
        .map((d) => d.trim())
        .filter(Boolean);
    }
    if (verificationDocuments.length > MAX_VERIFICATION_DOCUMENTS) {
      return NextResponse.json(
        {
          success: false,
          error: `Too many verification documents (maximum ${MAX_VERIFICATION_DOCUMENTS}).`,
        },
        { status: 400 }
      );
    }

    // Read-only demo: send the notification email only, no disk write.
    if (isDemoReadOnly()) {
      const receivedResponse = {
        success: true,
        requestId: null,
        status: 'received',
        message: 'Thank you. Your university sign-up was received and our team will be in touch.',
      };
      const reservedAt = Date.now();
      const cooldown = reserveNotifySlot(contactEmail, reservedAt);
      if (cooldown === 'duplicate') {
        // Already emailed for this address recently: answer the same way, send nothing.
        return NextResponse.json(receivedResponse);
      }
      if (cooldown === 'capped') {
        return NextResponse.json(
          { success: false, error: 'Too many sign-ups right now. Please try again later.' },
          { status: 429, headers: { 'Retry-After': '3600' } }
        );
      }
      const notify = await sendSignupNotification({
        institutionName,
        contactName,
        contactTitle,
        contactEmail: contactEmail.toLowerCase(),
        contactPhone: contactPhone || null,
        institutionWebsite,
        verificationDocuments,
        stored: false,
      });
      if (notify.status !== 'sent') {
        releaseNotifySlot(contactEmail, reservedAt);
        console.error(
          'Signup notification not sent (read-only):',
          notify.status,
          notify.status === 'failed' ? notify.reason : ''
        );
        return NextResponse.json(
          {
            success: false,
            error: 'Sign-up could not be delivered right now. Please try again later.',
          },
          { status: notify.status === 'not_configured' ? 503 : 502 }
        );
      }
      return NextResponse.json(receivedResponse);
    }

    const sqliteService = getSQLiteService();

    // Check if there is already a pending request for this .edu email
    try {
      const existingSignups = sqliteService.getSignupsByEmail(contactEmail);
      const pendingSignup = existingSignups.find((signup) => signup.status === 'pending');

      if (pendingSignup) {
        return NextResponse.json(
          {
            success: false,
            error: 'A pending signup request already exists for this .edu email address',
            existingRequestId: pendingSignup.id,
          },
          { status: 409 }
        );
      }
    } catch (error) {
      console.error('Error checking existing signups:', error);
      return NextResponse.json(
        {
          success: false,
          error: 'Failed to check existing signup requests',
        },
        { status: 500 }
      );
    }

    // Store pending signup request in SQLite
    let requestId: number;
    try {
      requestId = sqliteService.createSignupRequest({
        walletAddress: null,
        institutionName,
        contactName,
        contactTitle,
        contactEmail: contactEmail.toLowerCase(),
        contactPhone: contactPhone || null,
        institutionWebsite,
        verificationDocuments,
      });
    } catch (error) {
      console.error('Error creating signup request:', error);
      return NextResponse.json(
        {
          success: false,
          error: 'Failed to create signup request',
        },
        { status: 500 }
      );
    }

    // Notify the team. The request is already stored, so a failed email is logged, not fatal.
    const notify = await sendSignupNotification({
      institutionName,
      contactName,
      contactTitle,
      contactEmail: contactEmail.toLowerCase(),
      contactPhone: contactPhone || null,
      institutionWebsite,
      verificationDocuments,
      requestId: requestId.toString(),
      stored: true,
    });
    if (notify.status === 'failed') {
      console.error('Signup notification failed:', notify.reason);
    } else if (notify.status === 'not_configured') {
      console.warn('Signup notification skipped: email is not configured');
    }

    return NextResponse.json({
      success: true,
      requestId: requestId.toString(),
      status: 'pending',
      message:
        'University signup request submitted successfully. You will be notified once reviewed.',
    });
  } catch (error) {
    console.error('Error in university-signup API:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Internal server error',
      },
      { status: 500 }
    );
  }
}
