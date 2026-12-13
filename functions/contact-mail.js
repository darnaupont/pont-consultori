// Netlify Function: receives the contact form (CA / ES) and sends it by email via Mailjet.
//
// Environment variables (Netlify → Site configuration → Environment variables):
//   MJ_APIKEY_PUBLIC   Mailjet API key
//   MJ_APIKEY_PRIVATE  Mailjet secret key
//   MJ_SENDER          sender address, verified in Mailjet (e.g. contacte@pontconsultori.net)
//   MJ_TO              address that receives the messages

const TEXT = {
  ca: {
    thanks: '/gracies.html',
    back: '/contacte.html',
    missing: 'Falten camps obligatoris.',
    failed: "No s'ha pogut enviar el missatge. Torna-ho a provar més tard o escriu-nos a",
    backLabel: 'Tornar',
  },
  es: {
    thanks: '/es/gracias.html',
    back: '/es/contacto.html',
    missing: 'Faltan campos obligatorios.',
    failed: 'No se ha podido enviar el mensaje. Vuelve a intentarlo más tarde o escríbenos a',
    backLabel: 'Volver',
  },
}

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

const page = (lang, status, message) => ({
  statusCode: status,
  headers: { 'Content-Type': 'text/html; charset=utf-8' },
  body: `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>PONT</title><link rel="stylesheet" href="/styles.css"></head><body><main class="content"><p>${message}</p><p><a href="${TEXT[lang].back}">${TEXT[lang].backLabel}</a></p></main></body></html>`,
})

const redirect = (location) => ({ statusCode: 303, headers: { Location: location }, body: '' })

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, headers: { Allow: 'POST' }, body: 'Method Not Allowed' }
  }

  const raw = event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : event.body || ''
  const form = new URLSearchParams(raw)
  const lang = form.get('lang') === 'es' ? 'es' : 'ca'
  const t = TEXT[lang]

  // Honeypot: bots fill the hidden field. Pretend success, send nothing.
  if (form.get('bot-field')) return redirect(t.thanks)

  // Field names differ per language version of the form.
  const name = (form.get('name') || '').trim()
  const email = (form.get('email') || '').trim()
  const subject = (form.get('subject') || '').trim()
  const message = (form.get('message') || '').trim()
  const privacy = form.get('privacy')

  if (!name || !email || !subject || !privacy || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return page(lang, 400, t.missing)
  }

  const { MJ_APIKEY_PUBLIC, MJ_APIKEY_PRIVATE, MJ_SENDER, MJ_TO } = process.env
  if (!MJ_APIKEY_PUBLIC || !MJ_APIKEY_PRIVATE || !MJ_SENDER || !MJ_TO) {
    console.error('contact-mail: missing Mailjet environment variables')
    return page(lang, 500, `${t.failed} <a href="mailto:${MJ_TO || 'contacte@pontconsultori.net'}">${MJ_TO || 'contacte@pontconsultori.net'}</a>.`)
  }

  const textPart = `Nom: ${name}\nE-mail: ${email}\nAssumpte: ${subject}\nIdioma: ${lang}\n\n${message}`
  const htmlPart =
    `<p><strong>Nom:</strong> ${escapeHtml(name)}<br><strong>E-mail:</strong> ${escapeHtml(email)}<br>` +
    `<strong>Assumpte:</strong> ${escapeHtml(subject)}<br><strong>Idioma:</strong> ${lang}</p>` +
    `<p>${escapeHtml(message).replace(/\n/g, '<br>')}</p>`

  try {
    const res = await fetch('https://api.mailjet.com/v3.1/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Basic ' + Buffer.from(`${MJ_APIKEY_PUBLIC}:${MJ_APIKEY_PRIVATE}`).toString('base64'),
      },
      body: JSON.stringify({
        Messages: [
          {
            From: { Email: MJ_SENDER, Name: 'Web PONT' },
            To: [{ Email: MJ_TO }],
            ReplyTo: { Email: email, Name: name },
            Subject: `[Web PONT] ${subject}`,
            TextPart: textPart,
            HTMLPart: htmlPart,
          },
        ],
      }),
    })
    const result = await res.json().catch(() => ({}))
    if (!res.ok || result?.Messages?.[0]?.Status !== 'success') {
      console.error('contact-mail: Mailjet error', res.status, JSON.stringify(result))
      throw new Error('Mailjet send failed')
    }
    return redirect(t.thanks)
  } catch (error) {
    console.error('contact-mail:', error)
    return page(lang, 502, `${t.failed} <a href="mailto:${MJ_TO}">${MJ_TO}</a>.`)
  }
}
