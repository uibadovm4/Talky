import nodemailer from 'nodemailer'
import type { Transporter } from 'nodemailer'
import { config } from './config.js'
import { HttpError } from './errors.js'

let transporter: Transporter | undefined

function getTransporter() {
  if (!config.smtpConfigured) throw new HttpError(503, 'E-posta servisi yapılandırılmamış. SMTP ayarlarını tamamlayın.')
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: config.SMTP_HOST,
      port: config.SMTP_PORT,
      secure: config.SMTP_PORT === 465,
      auth: { user: config.SMTP_USER, pass: config.SMTP_PASSWORD },
    })
  }
  return transporter
}

function makeLink(pathname: string, token: string) {
  const origin = [...config.allowedOrigins][0]
  return `${origin}${pathname}?token=${encodeURIComponent(token)}`
}

export async function sendPasswordResetEmail(email: string, token: string) {
  const link = makeLink('/reset-password', token)
  await getTransporter().sendMail({
    from: config.SMTP_FROM,
    to: email,
    subject: 'Talky şifre sıfırlama',
    text: `Şifrenizi yenilemek için bu bağlantıyı 30 dakika içinde kullanın: ${link}\nBu isteği siz yapmadıysanız bu e-postayı yok sayabilirsiniz.`,
    html: `<p>Şifrenizi yenilemek için <a href="${link}">bu güvenli bağlantıyı</a> 30 dakika içinde kullanın.</p><p>Bu isteği siz yapmadıysanız bu e-postayı yok sayabilirsiniz.</p>`,
  })
}

export async function sendEmailChangeVerification(email: string, token: string) {
  const link = makeLink('/verify-email', token)
  await getTransporter().sendMail({
    from: config.SMTP_FROM,
    to: email,
    subject: 'Talky e-posta adresi doğrulama',
    text: `Talky e-posta adresinizi doğrulamak için bu bağlantıyı 30 dakika içinde kullanın: ${link}`,
    html: `<p>Talky e-posta adresinizi doğrulamak için <a href="${link}">bu bağlantıyı</a> 30 dakika içinde açın.</p>`,
  })
}
