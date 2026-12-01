/**
 * Verstuurt de inlogmail via de Resend-API.
 *
 * Bewust met fetch in plaats van de resend-sdk: die sleept een React-email
 * renderer mee die we niet gebruiken, en dit is een enkele POST. Minder
 * afhankelijkheden om over een jaar bij te houden.
 *
 * Zonder RESEND_API_KEY (lokaal) wordt de link naar de console geschreven
 * in plaats van verstuurd, zodat je kunt ontwikkelen zonder mailkoppeling.
 */

import { merkTekst, type MerkTekst } from './bedrijf'

const RESEND_ENDPOINT = 'https://api.resend.com/emails'

const JR_BLUE = '#007AFF'
const JR_BLACK = '#1C1C1E'
const FONT = "'Helvetica Neue', Helvetica, Arial, sans-serif"

export type MailResult = { delivered: boolean; loggedToConsole: boolean }

export async function sendLoginEmail(email: string, loginUrl: string): Promise<MailResult> {
  const apiKey = process.env.RESEND_API_KEY
  const from = process.env.MAIL_FROM ?? 'James Robinson Wallet <wallet@jamesrobinson.nl>'

  if (!apiKey) {
    // Bewust niet stil falen: anders zoek je je scheel waarom er geen mail komt.
    console.warn(
      `[wallet] RESEND_API_KEY ontbreekt, geen mail verstuurd.\n` +
        `[wallet] Inloglink voor ${email}:\n${loginUrl}\n`,
    )
    return { delivered: false, loggedToConsole: true }
  }

  const merk = await merkTekst()
  const response = await fetch(RESEND_ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [email],
      subject: 'Je inloglink voor de James Robinson Wallet',
        text: [
        'Hoi,',
        '',
        'Met deze link log je in op je wallet:',
        loginUrl,
        '',
        'De link is 15 minuten geldig en werkt een keer.',
        'Heb je hem niet zelf aangevraagd? Dan kun je deze mail negeren.',
        '',
        merk.regel,
        merk.website,
      ].join('\n'),
      html: loginEmailHtml(loginUrl, merk),
    }),
  })

  if (!response.ok) {
    // De aanroeper mag niet doen alsof de mail verstuurd is als dat niet zo
    // is; anders wacht een klant op een link die nooit komt.
    const body = await response.text().catch(() => '')
    throw new Error(`Resend gaf ${response.status}: ${body.slice(0, 300)}`)
  }

  return { delivered: true, loggedToConsole: false }
}

function loginEmailHtml(loginUrl: string, merk: MerkTekst): string {
  return `<!doctype html>
<html lang="nl">
  <body style="margin:0;padding:32px 16px;background:#F2F2F7;font-family:${FONT};color:${JR_BLACK};line-height:1.4;font-weight:300;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;">
      <tr>
        <td style="background:${JR_BLACK};padding:24px 32px;">
          <div style="color:#ffffff;font-weight:700;font-size:18px;line-height:1.1;">James Robinson</div>
          <div style="color:${JR_BLUE};font-size:13px;margin-top:4px;">Wallet</div>
        </td>
      </tr>
      <tr>
        <td style="padding:32px;">
          <h1 style="margin:0 0 16px;font-size:22px;line-height:1.1;font-weight:700;color:${JR_BLUE};">Inloggen op je wallet</h1>
          <p style="margin:0 0 24px;font-size:15px;">Klik op de knop om in te loggen. De link is 15 minuten geldig en werkt een keer.</p>
          <a href="${loginUrl}"
             style="display:inline-block;background:#0857C3;color:#ffffff;text-decoration:none;padding:14px 24px;border-radius:8px;font-weight:400;font-size:15px;">
            Naar mijn wallet
          </a>
          <p style="margin:24px 0 0;font-size:13px;color:#636466;">
            Werkt de knop niet? Kopieer deze link in je browser:<br />
            <span style="word-break:break-all;color:${JR_BLUE};">${loginUrl}</span>
          </p>
          <p style="margin:24px 0 0;font-size:13px;color:#636466;">
            Heb je deze link niet zelf aangevraagd? Dan kun je deze mail negeren.
          </p>
        </td>
      </tr>
      <tr>
        <td style="padding:16px 32px 24px;border-top:1px solid #E5E5E9;font-size:12px;color:#636466;">
          ${escapeHtml(merk.regel)} | ${escapeHtml(merk.website)}
        </td>
      </tr>
    </table>
  </body>
</html>`
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/* ------------------------------ Gewone mail -------------------------------- */

export type GewoneMail = { aan: string; cc?: string | null; antwoordAan?: string | null; onderwerp: string; tekst: string }

/**
 * Een gewone tekstmail vanuit het portaal, bijvoorbeeld naar de
 * salarisadministratie. Vanaf MAIL_FROM_HR (standaard work@jamesrobinson.nl);
 * antwoorden gaan naar wie verstuurde, en die krijgt een kopie.
 *
 * Zonder RESEND_API_KEY gaat er niets weg en zegt dat ook: een mail die
 * niet verstuurd is, mag niet als verstuurd in het dossier komen.
 */
export async function verstuurMail(m: GewoneMail): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) throw new Error('Mailen vanuit het portaal kan nog niet: RESEND_API_KEY staat niet in Netlify.')
  const from = process.env.MAIL_FROM_HR ?? 'James Robinson <work@jamesrobinson.nl>'
  const html = `<div style="font-family:${FONT};font-size:15px;line-height:1.5;color:${JR_BLACK};white-space:pre-wrap;">${m.tekst
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:${JR_BLUE};">$1</a>')}</div>`
  const response = await fetch(RESEND_ENDPOINT, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from,
      to: [m.aan],
      ...(m.cc ? { cc: [m.cc] } : {}),
      ...(m.antwoordAan ? { reply_to: m.antwoordAan } : {}),
      subject: m.onderwerp,
      text: m.tekst,
      html,
    }),
  })
  if (!response.ok) {
    const body = await response.text().catch(() => '')
    throw new Error(`De mail kon niet worden verstuurd (Resend gaf ${response.status}${body ? `: ${body.slice(0, 200)}` : ''}).`)
  }
}

/**
 * Een melding aan het team, bijvoorbeeld een nieuwe aanvraag van de website.
 *
 * Net als de inlogmail: zonder RESEND_API_KEY (lokaal) gaat hij naar de
 * console in plaats van dat er een fout komt. Een melding mag een handeling
 * nooit laten mislukken, dus de aanroeper vangt een fout van Resend zelf af.
 */
export async function verstuurMelding(m: GewoneMail): Promise<MailResult> {
  if (!process.env.RESEND_API_KEY) {
    console.warn(`[mail] RESEND_API_KEY ontbreekt, geen mail verstuurd.\n[mail] Aan: ${m.aan}\n[mail] Onderwerp: ${m.onderwerp}\n${m.tekst}\n`)
    return { delivered: false, loggedToConsole: true }
  }
  await verstuurMail(m)
  return { delivered: true, loggedToConsole: false }
}

/* ------------------------------ Uitnodiging -------------------------------- */

/**
 * De uitnodiging voor het portaal, na een aanmelding voor Intelligence: in
 * dezelfde huisstijl als de inlogmail, met een inloglink die langer werkt.
 *
 * Zonder RESEND_API_KEY (lokaal) gaat hij naar de console, net als de
 * inlogmail. Een fout van Resend komt terug bij de aanroeper.
 */
export async function sendUitnodigingEmail(
  email: string,
  inhoud: { onderwerp: string; aanhef: string; alineas: string[]; tekst: string; loginUrl: string; geldig: string },
): Promise<MailResult> {
  const apiKey = process.env.RESEND_API_KEY
  const from = process.env.MAIL_FROM ?? 'James Robinson Wallet <wallet@jamesrobinson.nl>'
  if (!apiKey) {
    console.warn(`[mail] RESEND_API_KEY ontbreekt, geen uitnodiging verstuurd.\n[mail] Aan: ${email}\n${inhoud.tekst}\n`)
    return { delivered: false, loggedToConsole: true }
  }
  const merk = await merkTekst()
  const [eerste, tweede, slot] = inhoud.alineas.map(escapeHtml)
  const html = `<!doctype html>
<html lang="nl">
  <body style="margin:0;padding:32px 16px;background:#F2F2F7;font-family:${FONT};color:${JR_BLACK};line-height:1.4;font-weight:300;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;">
      <tr>
        <td style="background:${JR_BLACK};padding:24px 32px;">
          <div style="color:#ffffff;font-weight:700;font-size:18px;line-height:1.1;">James Robinson</div>
          <div style="color:${JR_BLUE};font-size:13px;margin-top:4px;">Intelligence</div>
        </td>
      </tr>
      <tr>
        <td style="padding:32px;">
          <h1 style="margin:0 0 16px;font-size:22px;line-height:1.1;font-weight:700;color:${JR_BLUE};">${escapeHtml(inhoud.aanhef)}</h1>
          <p style="margin:0 0 16px;font-size:15px;">${eerste ?? ''}</p>
          <p style="margin:0 0 24px;font-size:15px;">${tweede ?? ''}</p>
          <a href="${escapeHtml(inhoud.loginUrl)}"
             style="display:inline-block;background:#0857C3;color:#ffffff;text-decoration:none;padding:14px 24px;border-radius:8px;font-weight:400;font-size:15px;">
            Naar het portaal
          </a>
          <p style="margin:24px 0 0;font-size:13px;color:#636466;">${escapeHtml(inhoud.geldig)}</p>
          <p style="margin:24px 0 0;font-size:15px;">${slot ?? ''}</p>
        </td>
      </tr>
      <tr>
        <td style="padding:16px 32px 24px;border-top:1px solid #E5E5E9;font-size:12px;color:#636466;">
          ${escapeHtml(merk.regel)} | ${escapeHtml(merk.website)}
        </td>
      </tr>
    </table>
  </body>
</html>`
  const response = await fetch(RESEND_ENDPOINT, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [email], subject: inhoud.onderwerp, text: inhoud.tekst, html }),
  })
  if (!response.ok) {
    const body = await response.text().catch(() => '')
    throw new Error(`Resend gaf ${response.status}: ${body.slice(0, 300)}`)
  }
  return { delivered: true, loggedToConsole: false }
}
