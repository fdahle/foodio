import nodemailer from 'nodemailer'

// Emails go out over SMTP (any provider: Brevo, Mailjet, Scaleway…; see .env.example). Without SMTP_HOST they
// are only written to the log, so everything works locally and before a provider is set up.
let transport
function getTransport() {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS } = process.env
  if (!SMTP_HOST) return null
  transport ??= nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT) || 587,
    secure: Number(SMTP_PORT) === 465,
    auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
  })
  return transport
}

// Links in emails: APP_URL when set (https://tasted.world), else the address the request came in on.
export const appUrl = req => (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '')

export async function sendMail(to, subject, text) {
  const t = getTransport()
  if (!t) {
    console.log(`[mail, not sent: no SMTP_HOST] To: ${to}\nSubject: ${subject}\n\n${text}\n`)
    return
  }
  await t.sendMail({ from: process.env.MAIL_FROM || 'Tasted <noreply@example.com>', to, subject, text })
}

// At startup: says in the log whether the SMTP settings work, so a typo doesn't go unnoticed until someone
// needs a password reset.
// The result is kept for the admins' health check: state 'log-only', 'checking', 'connected' or 'error'.
export const mailStatus = { state: 'checking', detail: null }
export function checkMail() {
  const t = getTransport()
  if (!t) {
    Object.assign(mailStatus, { state: 'log-only', detail: null })
    return console.log('Mail: no SMTP_HOST, emails are only written to the log')
  }
  Object.assign(mailStatus, { state: 'checking', detail: process.env.SMTP_HOST })
  return t.verify().then(
    () => {
      Object.assign(mailStatus, { state: 'connected', detail: process.env.SMTP_HOST })
      console.log(`Mail: connected to ${process.env.SMTP_HOST}`)
    },
    err => {
      Object.assign(mailStatus, { state: 'error', detail: `${process.env.SMTP_HOST}: ${err.message}` })
      console.error(`Mail: can't connect to ${process.env.SMTP_HOST}: ${err.message}`)
    },
  )
}
