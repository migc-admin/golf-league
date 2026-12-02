// The visitor's cookie choice, saved by CookieBanner. Shared so analytics set up at
// app start (HeyCatch in main.jsx) can read it before the banner component mounts.
export const CONSENT_STORAGE_KEY = 'scorify_cookie_consent'

/** null if the visitor hasn't chosen yet, else { necessary, analytics, ts }. */
export function getStoredConsent() {
  try {
    const raw = localStorage.getItem(CONSENT_STORAGE_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export function saveConsent(consent) {
  try {
    localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(consent))
  } catch { /* storage unavailable */ }
}

/** True only when the visitor has allowed analytics. No choice yet counts as no. */
export function analyticsConsentGiven() {
  return getStoredConsent()?.analytics === true
}
