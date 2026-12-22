import { Global, Module } from '@nestjs/common'
import { JwtModule } from '@nestjs/jwt'
import { HashingService } from './hashing.service'
import { IdentityConfirmation } from './identity-confirmation'
import { TokenService } from './token.service'

@Global()
@Module({
  imports: [JwtModule.register({})],
  providers: [HashingService, TokenService, IdentityConfirmation],
  exports: [HashingService, TokenService, IdentityConfirmation],
})
export class SecurityModule {}
