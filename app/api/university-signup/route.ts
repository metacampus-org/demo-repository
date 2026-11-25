import { NextRequest, NextResponse } from 'next/server'
import { getSQLiteService } from '@/lib/sqlite-service'
import { isValidEduEmail, EDU_EMAIL_ERROR } from '@/lib/edu-email'

const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'

export async function POST(request: NextRequest) {
  try {
    let body: Record<string, unknown>
    try {
      body = await request.json()
    } catch {
      return NextResponse.json(
        { success: false, error: 'Invalid JSON request body' },
        { status: 400 }
      )
    }

    const institutionName =
      typeof body.institutionName === 'string' ? body.institutionName.trim() : ''
    const contactName =
      typeof body.contactName === 'string' ? body.contactName.trim() : ''
    const contactTitle =
      typeof body.contactTitle === 'string' ? body.contactTitle.trim() : ''
    const contactEmail =
      typeof body.contactEmail === 'string' ? body.contactEmail.trim() : ''
    const contactPhone =
      typeof body.contactPhone === 'string' ? body.contactPhone.trim() : ''
    const institutionWebsite =
      typeof body.institutionWebsite === 'string' ? body.institutionWebsite.trim() : ''
    const turnstileToken =
      typeof body.turnstileToken === 'string' ? body.turnstileToken.trim() : ''

    // Validate required fields
    if (
      !institutionName ||
      !contactName ||
      !contactTitle ||
      !contactEmail ||
      !institutionWebsite
    ) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Missing required fields: institutionName, contactName, contactTitle, contactEmail, institutionWebsite',
        },
        { status: 400 }
      )
    }

    // Strict .edu email validation (case-insensitive)
    if (!isValidEduEmail(contactEmail)) {
      return NextResponse.json(
        {
          success: false,
          error: EDU_EMAIL_ERROR,
        },
        { status: 400 }
      )
    }

    // Validate website URL format (http/https)
    try {
      const parsedUrl = new URL(institutionWebsite)
      if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
        throw new Error('Invalid URL protocol')
      }
    } catch {
      return NextResponse.json(
        {
          success: false,
          error: 'Invalid website URL format (must start with http:// or https://)',
        },
        { status: 400 }
      )
    }

    // Require Cloudflare Turnstile CAPTCHA token
    if (!turnstileToken) {
      return NextResponse.json(
        {
          success: false,
          error: 'CAPTCHA verification is required.',
        },
        { status: 400 }
      )
    }

    const turnstileSecret = process.env.TURNSTILE_SECRET_KEY?.trim()
    if (!turnstileSecret) {
      console.error('TURNSTILE_SECRET_KEY is not configured')
      return NextResponse.json(
        {
          success: false,
          error: 'CAPTCHA verification is not configured on the server.',
        },
        { status: 500 }
      )
    }

    // Verify Turnstile token with Cloudflare
    try {
      const formParams = new URLSearchParams({
        secret: turnstileSecret,
        response: turnstileToken,
      })

      const forwardedFor = request.headers.get('x-forwarded-for')
      const remoteIp = forwardedFor
        ? forwardedFor.split(',')[0].trim()
        : request.headers.get('x-real-ip')?.trim()
      if (remoteIp) {
        formParams.set('remoteip', remoteIp)
      }

      const verifyRes = await fetch(TURNSTILE_VERIFY_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: formParams.toString(),
      })

      const verifyData = (await verifyRes.json().catch(() => null)) as {
        success?: boolean
        'error-codes'?: string[]
      } | null

      if (!verifyRes.ok && !verifyData) {
        console.error('Turnstile siteverify HTTP error:', verifyRes.status)
        return NextResponse.json(
          {
            success: false,
            error: 'CAPTCHA verification service returned an error. Please try again.',
          },
          { status: 502 }
        )
      }

      if (!verifyData?.success) {
        return NextResponse.json(
          {
            success: false,
            error: 'CAPTCHA verification failed. Please complete the challenge and try again.',
            codes: verifyData['error-codes'] || [],
          },
          { status: 400 }
        )
      }
    } catch (error) {
      console.error('Error verifying Turnstile token:', error)
      return NextResponse.json(
        {
          success: false,
          error: 'Failed to verify CAPTCHA token. Please try again.',
        },
        { status: 502 }
      )
    }

    // Normalize optional verification documents
    let verificationDocuments: string[] = []
    if (Array.isArray(body.verificationDocuments)) {
      verificationDocuments = body.verificationDocuments
        .filter((d): d is string => typeof d === 'string')
        .map((d) => d.trim())
        .filter(Boolean)
    } else if (typeof body.verificationDocuments === 'string') {
      verificationDocuments = body.verificationDocuments
        .split('\n')
        .map((d) => d.trim())
        .filter(Boolean)
    }

    const sqliteService = getSQLiteService()

    // Check if there is already a pending request for this .edu email
    try {
      const existingSignups = sqliteService.getSignupsByEmail(contactEmail)
      const pendingSignup = existingSignups.find((signup) => signup.status === 'pending')

      if (pendingSignup) {
        return NextResponse.json(
          {
            success: false,
            error: 'A pending signup request already exists for this .edu email address',
            existingRequestId: pendingSignup.id,
          },
          { status: 409 }
        )
      }
    } catch (error) {
      console.error('Error checking existing signups:', error)
      return NextResponse.json(
        {
          success: false,
          error: 'Failed to check existing signup requests',
        },
        { status: 500 }
      )
    }

    // Store pending signup request in SQLite
    let requestId: number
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
      })
    } catch (error) {
      console.error('Error creating signup request:', error)
      return NextResponse.json(
        {
          success: false,
          error: 'Failed to create signup request',
        },
        { status: 500 }
      )
    }

    return NextResponse.json({
      success: true,
      requestId: requestId.toString(),
      status: 'pending',
      message:
        'University signup request submitted successfully. You will be notified once reviewed.',
    })
  } catch (error) {
    console.error('Error in university-signup API:', error)
    return NextResponse.json(
      {
        success: false,
        error: 'Internal server error',
      },
      { status: 500 }
    )
  }
}
