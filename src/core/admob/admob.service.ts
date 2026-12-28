import { Injectable } from '@nestjs/common'
import { admobVerifier } from './admob'

/** AdMob's signed reward callbacks. Needs no settings: Google publishes the keys. */
@Injectable()
export class AdmobService {
  readonly verifier = admobVerifier()

  reward(rawQuery: string) {
    return this.verifier.reward(rawQuery)
  }
}
