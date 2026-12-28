import { Injectable } from '@nestjs/common'
import { env } from '../config/env'
import { type GoogleClient, googleClient } from './google'

/** Google for the app: on only when GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI are set. */
@Injectable()
export class GoogleService {
  readonly client: GoogleClient | undefined =
    env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_REDIRECT_URI
      ? googleClient({ clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET, redirectUri: env.GOOGLE_REDIRECT_URI })
      : undefined

  get configured() {
    return Boolean(this.client)
  }
}
