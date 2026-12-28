import { Global, Module } from '@nestjs/common'
import { AdmobService } from './admob.service'

@Global()
@Module({ providers: [AdmobService], exports: [AdmobService] })
export class AdmobModule {}
