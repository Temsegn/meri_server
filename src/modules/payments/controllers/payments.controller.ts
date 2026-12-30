import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, type RawBodyRequest, Req } from '@nestjs/common'
import { ApiBearerAuth, ApiExcludeEndpoint, ApiTags } from '@nestjs/swagger'
import type { Request } from 'express'
import { idSchema } from '../../../common/validation/id'
import { type AccessUser, CurrentUser, Public } from '../../../core/access/access'
import { ZodBody } from '../../../core/http/zod-body'
import { ZodPipe } from '../../../core/http/zod.pipe'
import { type CheckoutDto, checkoutSchema, type PayDto, paySchema } from '../dto/payments.dto'
import { PaymentsService } from '../services/payments.service'

/** Paying for Premium with Chapa. */
@ApiTags('App: Payments')
@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  /** 201: `checkoutUrl` is Chapa's payment page; open it, then check the payment by `paymentId`. */
  @ApiBearerAuth()
  @Post('checkout')
  checkout(@CurrentUser() user: AccessUser, @ZodBody(checkoutSchema) body: CheckoutDto) {
    return this.payments.checkout(user.userId, body.plan)
  }

  /** 201: a payment prompt was sent to the phone (telebirr, M-Pesa, CBE Birr); wait on GET /payments/:id until paid or failed. */
  @ApiBearerAuth()
  @Post('pay')
  pay(@CurrentUser() user: AccessUser, @ZodBody(paySchema) body: PayDto) {
    return this.payments.pay(user.userId, body)
  }

  /** The in-app payment still waiting for approval, if any. */
  @ApiBearerAuth()
  @Get('open')
  open(@CurrentUser() user: AccessUser) {
    return this.payments.open(user.userId)
  }

  @ApiBearerAuth()
  @Get(':id')
  find(@CurrentUser() user: AccessUser, @Param('id', new ZodPipe(idSchema)) id: string) {
    return this.payments.find(user.userId, id)
  }

  /** Called by Chapa, not the app: 200 acknowledges the event, anything else makes Chapa send it again. */
  @Public()
  @ApiExcludeEndpoint()
  @HttpCode(HttpStatus.OK)
  @Post('chapa/webhook')
  async webhook(@Req() req: RawBodyRequest<Request>, @Body() body: unknown) {
    await this.payments.webhook(req.rawBody, req.headers, body)
  }
}
