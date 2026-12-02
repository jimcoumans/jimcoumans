import { createHash, timingSafeEqual } from 'node:crypto'
import { jwtVerify } from 'jose'

/* -------------------------------------------------------------------------
   Wie de sync van de site mag starten via POST /api/website/sync. Twee
   manieren, allebei met hetzelfde geheim WEBSITE_SYNC_SECRET:

   1. Een header: Authorization: Bearer <geheim>. Voor een eigen aanroep,
      bijvoorbeeld uit een build-plugin of met curl.
   2. De outgoing webhook "Deploy succeeded" van Netlify, met het geheim als
      "JWS secret token". Netlify zet dan in X-Webhook-Signature een JWS
      (HS256) met iss "netlify" en de sha256 van de body. Die controleren we
      allebei, zodat een onderschepte handtekening niet bij een andere body
      past.

   Zonder geheim (of korter dan 16 tekens) gaat de deur dicht, niet open.
   ------------------------------------------------------------------------- */

export type SyncToegang = { ok: true; via: 'header' | 'netlify' } | { ok: false; status: 401 | 503 }

const gelijk = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

export async function controleerSyncToegang(headers: Headers, body: string, geheim = process.env.WEBSITE_SYNC_SECRET): Promise<SyncToegang> {
  if (!geheim || geheim.length < 16) return { ok: false, status: 503 }
  const handtekening = headers.get('x-webhook-signature')
  if (handtekening) {
    try {
      const { payload } = await jwtVerify(handtekening, new TextEncoder().encode(geheim), { issuer: 'netlify', algorithms: ['HS256'] })
      const verwacht = createHash('sha256').update(body).digest('hex')
      return typeof payload.sha256 === 'string' && gelijk(payload.sha256, verwacht) ? { ok: true, via: 'netlify' } : { ok: false, status: 401 }
    } catch {
      return { ok: false, status: 401 }
    }
  }
  const kop = headers.get('authorization') ?? ''
  return kop.startsWith('Bearer ') && gelijk(kop.slice(7), geheim) ? { ok: true, via: 'header' } : { ok: false, status: 401 }
}

/**
 * Een webhook van Netlify voor een preview of branch-deploy slaan we over:
 * alleen wat op productie staat, is wat de chat in de site heeft gezet.
 */
export function isProductieDeploy(body: string): boolean {
  if (!body.trim()) return true
  try {
    const o = JSON.parse(body) as { context?: unknown; state?: unknown }
    if (typeof o.context === 'string' && o.context !== 'production') return false
    if (typeof o.state === 'string' && o.state !== 'ready') return false
    return true
  } catch {
    return true
  }
}
