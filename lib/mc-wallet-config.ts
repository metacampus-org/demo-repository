/**
 * Public (client-safe) mC Wallet settings.
 *
 * NEXT_PUBLIC_MC_WALLET_DOWNLOAD_URL: where the "Get mC Wallet" QR points.
 * There is no App Store or TestFlight build yet, so the default is a
 * deliberately non-resolving placeholder (.invalid is reserved by RFC 2606).
 */
export const MC_WALLET_DOWNLOAD_PLACEHOLDER = "https://mc-wallet.invalid/download-placeholder"

export const MC_WALLET_DOWNLOAD_URL =
  process.env.NEXT_PUBLIC_MC_WALLET_DOWNLOAD_URL?.trim() || MC_WALLET_DOWNLOAD_PLACEHOLDER

export const MC_WALLET_DOWNLOAD_IS_PLACEHOLDER = MC_WALLET_DOWNLOAD_URL === MC_WALLET_DOWNLOAD_PLACEHOLDER

/** Custom URL scheme the iOS app registers (Personal Team builds cannot use Universal Links). */
export const MC_WALLET_URL_SCHEME = "mcwallet"

/** localStorage key for a restored mC Wallet portal session (address + HMAC token + expiry). */
export const MC_WALLET_SESSION_STORAGE_KEY = "metacampus_mcwallet_session"
