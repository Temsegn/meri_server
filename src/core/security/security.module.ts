import { Global, Module } from '@nestjs/common'
import { JwtModule } from '@nestjs/jwt'
import { HashingService } from './hashing.service'
import { TokenService } from './token.service'

@Global()
@Module({ imports: [JwtModule.register({})], providers: [HashingService, TokenService], exports: [HashingService, TokenService] })
export class SecurityModule {}
