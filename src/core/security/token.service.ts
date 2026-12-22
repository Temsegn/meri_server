import { Injectable } from '@nestjs/common'
import { JwtService } from '@nestjs/jwt'
import { createHmac } from 'node:crypto'
import { env } from '../config/env'

/**
 * Signed tokens. Each purpose ('access', 'phone-proof'…) has its own key derived from APP_SECRET, so a token made for
 * one purpose is never accepted for another.
 */
@Injectable()
export class TokenService {
  private readonly keys = new Map<string, string>()

  constructor(private readonly jwt: JwtService) {}

  sign(purpose: string, payload: object, ttlSeconds: number) {
    return this.jwt.signAsync(payload, { secret: this.key(purpose), expiresIn: ttlSeconds, algorithm: 'HS256' })
  }

  /** The payload, or null when the token is forged, expired or made for another purpose. */
  async verify<T extends object>(purpose: string, token: string): Promise<T | null> {
    try {
      return await this.jwt.verifyAsync<T>(token, { secret: this.key(purpose), algorithms: ['HS256'] })
    } catch {
      return null
    }
  }

  private key(purpose: string) {
    let key = this.keys.get(purpose)
    if (!key) {
      key = createHmac('sha256', env.APP_SECRET).update(`token:${purpose}`).digest('base64url')
      this.keys.set(purpose, key)
    }
    return key
  }
}
