import { Global, Module } from '@nestjs/common'
import { JwtModule } from '@nestjs/jwt'
import { AccessCache } from '../access/access-cache'
import { HashingService } from './hashing.service'
import { IdentityConfirmation } from './identity-confirmation'
import { TokenService } from './token.service'

@Global()
@Module({
  imports: [JwtModule.register({})],
  providers: [AccessCache, HashingService, TokenService, IdentityConfirmation],
  exports: [AccessCache, HashingService, TokenService, IdentityConfirmation],
})
export class SecurityModule {}
