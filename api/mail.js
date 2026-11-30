import nodemailer from 'nodemailer'

// Emails go out over SMTP (any provider: Brevo, Mailjet, Scaleway…; see .env.example). Without SMTP_HOST they
// are only written to the log, so everything works locally and before a provider is set up.
// The settings are read on first use: .env is loaded in index.js after the imports have run.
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

// Links in emails: APP_URL when set (https://foodio.example.com), else the address the request came in on.
export const appUrl = req => (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '')

export async function sendMail(to, subject, text) {
  const t = getTransport()
  if (!t) {
    console.log(`[mail, not sent: no SMTP_HOST] To: ${to}\nSubject: ${subject}\n\n${text}\n`)
    return
  }
  await t.sendMail({ from: process.env.MAIL_FROM || 'Foodio <noreply@example.com>', to, subject, text })
}
