"use client"

import { useEffect, useRef, useState } from "react"
import { AlertCircle } from "lucide-react"

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string
      theme?: "light" | "dark" | "auto"
      callback?: (token: string) => void
      "expired-callback"?: () => void
      "error-callback"?: () => void
    }
  ) => string
  reset: (widgetId?: string) => void
  remove: (widgetId: string) => void
}

declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

interface TurnstileWidgetProps {
  onVerify: (token: string) => void
  onExpire: () => void
  onError?: () => void
  resetNonce?: number
}

const TURNSTILE_SCRIPT_SRC =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"

// Public Cloudflare Turnstile test key (always passes) used only when running
// locally in non-production mode without NEXT_PUBLIC_TURNSTILE_SITE_KEY set.
const DEV_TEST_SITE_KEY = "1x00000000000000000000AA"

let scriptLoadPromise: Promise<void> | null = null

function loadTurnstileScript(): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Window unavailable"))
  }
  if (window.turnstile) {
    return Promise.resolve()
  }
  if (scriptLoadPromise) {
    return scriptLoadPromise
  }

  scriptLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-turnstile-script="true"]'
    )
    if (existing) {
      if (window.turnstile) {
        resolve()
        return
      }
      existing.addEventListener("load", () => resolve(), { once: true })
      existing.addEventListener(
        "error",
        () => {
          scriptLoadPromise = null
          reject(new Error("Failed to load Cloudflare Turnstile script"))
        },
        { once: true }
      )
      return
    }

    const script = document.createElement("script")
    script.src = TURNSTILE_SCRIPT_SRC
    script.async = true
    script.defer = true
    script.setAttribute("data-turnstile-script", "true")
    script.onload = () => resolve()
    script.onerror = () => {
      scriptLoadPromise = null
      reject(new Error("Failed to load Cloudflare Turnstile script"))
    }
    document.head.appendChild(script)
  })

  return scriptLoadPromise
}

export function TurnstileWidget({
  onVerify,
  onExpire,
  onError,
  resetNonce = 0,
}: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const widgetIdRef = useRef<string | null>(null)
  const onVerifyRef = useRef(onVerify)
  const onExpireRef = useRef(onExpire)
  const onErrorRef = useRef(onError)
  const [loadError, setLoadError] = useState<string | null>(null)

  onVerifyRef.current = onVerify
  onExpireRef.current = onExpire
  onErrorRef.current = onError

  const configuredKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() || ""
  const siteKey =
    configuredKey ||
    (process.env.NODE_ENV !== "production" ? DEV_TEST_SITE_KEY : "")

  useEffect(() => {
    if (!siteKey) {
      setLoadError(
        "CAPTCHA site key is not configured. Set NEXT_PUBLIC_TURNSTILE_SITE_KEY."
      )
      return
    }

    let cancelled = false

    loadTurnstileScript()
      .then(() => {
        if (cancelled || !containerRef.current || !window.turnstile) return
        if (widgetIdRef.current) {
          try {
            window.turnstile.remove(widgetIdRef.current)
          } catch {
            // ignore cleanup failure
          }
          widgetIdRef.current = null
        }

        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          theme: "light",
          callback: (token: string) => {
            setLoadError(null)
            onVerifyRef.current(token)
          },
          "expired-callback": () => {
            onExpireRef.current()
          },
          "error-callback": () => {
            onExpireRef.current()
            onErrorRef.current?.()
          },
        })
      })
      .catch(() => {
        if (!cancelled) {
          setLoadError(
            "Unable to load verification challenge. Please check your connection and try again."
          )
        }
      })

    return () => {
      cancelled = true
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current)
        } catch {
          // ignore cleanup failure
        }
        widgetIdRef.current = null
      }
    }
  }, [siteKey])

  useEffect(() => {
    if (resetNonce > 0 && widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current)
      } catch {
        // ignore reset error
      }
    }
  }, [resetNonce])

  if (loadError) {
    return (
      <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
        <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
        <span>{loadError}</span>
      </div>
    )
  }

  return <div ref={containerRef} className="min-h-[65px]" />
}
