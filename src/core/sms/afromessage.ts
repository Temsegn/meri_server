/** AfroMessage settings, from the environment. */
export type AfroMessageConfig = { token: string; identifierId?: string; sender?: string }

const SEND_URL = 'https://api.afromessage.com/api/send'
const TIMEOUT_MS = 10_000

type Answer = { acknowledge?: string; response?: { message_id?: string; errors?: unknown; message?: unknown } }

/**
 * Sends one text through AfroMessage. Throws on any failure so the job queue retries it.
 * AfroMessage can refuse with HTTP 200, so the answer's `acknowledge` decides, not the status alone.
 * The token is only ever sent in the Authorization header, never logged or put in an error.
 */
export async function sendWithAfroMessage(sms: { phone: string; text: string }, config: AfroMessageConfig, request: typeof fetch = fetch) {
  const res = await request(SEND_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ to: sms.phone, message: sms.text, from: config.identifierId, sender: config.sender }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  const answer = (await res.json().catch(() => null)) as Answer | null
  if (!res.ok || answer?.acknowledge !== 'success') {
    const reason = answer?.response?.errors ?? answer?.response?.message ?? 'no readable answer'
    throw new Error(`AfroMessage refused the text (HTTP ${res.status}): ${JSON.stringify(reason).slice(0, 300)}`)
  }
  return { messageId: answer.response?.message_id }
}
