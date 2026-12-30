import { Injectable } from '@nestjs/common'
import { env } from '../config/env'
import { type Charge, type Checkout, chapaClient, type Payout, type PayoutBank, type PayoutResult, signedByChapa, type Verdict } from './chapa'

/** Chapa for the app: payments are on only when CHAPA_SECRET_KEY is set. */
@Injectable()
export class ChapaService {
  private readonly client = env.CHAPA_SECRET_KEY ? chapaClient(env.CHAPA_SECRET_KEY) : undefined

  get configured() {
    return Boolean(this.client)
  }

  /** Sending real money out is off unless CHAPA_PAYOUTS_ENABLED is true. */
  get payoutsEnabled() {
    return this.configured && env.CHAPA_PAYOUTS_ENABLED
  }

  /** Test keys pay in Chapa's test mode; a live payment must never be accepted by a test setup, or the reverse. */
  get mode() {
    return env.CHAPA_SECRET_KEY?.startsWith('CHASECK_TEST') ? 'test' : 'live'
  }

  checkout(payment: Omit<Checkout, 'returnUrl'>): Promise<string> {
    return this.ready().checkout({ ...payment, returnUrl: env.CHAPA_RETURN_URL })
  }

  charge(payment: Charge): Promise<void> {
    return this.ready().charge(payment)
  }

  verify(txRef: string): Promise<Verdict> {
    return this.ready().verify(txRef)
  }

  banks(): Promise<PayoutBank[]> {
    return this.ready().banks()
  }

  transfer(payout: Payout): Promise<void> {
    return this.ready().transfer(payout)
  }

  verifyTransfer(reference: string): Promise<PayoutResult> {
    return this.ready().verifyTransfer(reference)
  }

  isSigned(rawBody: Buffer, headers: Record<string, string | string[] | undefined>) {
    const secrets = [env.CHAPA_WEBHOOK_SECRET, env.CHAPA_SECRET_KEY].filter((secret): secret is string => Boolean(secret))
    return signedByChapa(rawBody, headers, secrets)
  }

  private ready() {
    if (!this.client) throw new Error('CHAPA_SECRET_KEY is not set.')
    return this.client
  }
}
