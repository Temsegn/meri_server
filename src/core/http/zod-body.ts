import { Body } from '@nestjs/common'
import { ApiBody } from '@nestjs/swagger'
import type { SchemaObject } from '@nestjs/swagger/dist/interfaces/open-api-spec.interface'
import type { ZodType, ZodTypeDef } from 'zod'
import { zodToJsonSchema } from 'zod-to-json-schema'
import { ZodPipe } from './zod.pipe'

/** The request body: validated with the schema, and shown in the API docs from the same schema, so the two never differ. */
export function ZodBody<T>(schema: ZodType<T, ZodTypeDef, unknown>): ParameterDecorator {
  const shape = zodToJsonSchema(schema, { target: 'openApi3', $refStrategy: 'none', effectStrategy: 'input', pipeStrategy: 'input' })
  const docs = ApiBody({ schema: shape as SchemaObject })
  return (target, key, index) => {
    Body(new ZodPipe(schema))(target, key, index)
    const method = key === undefined ? undefined : Object.getOwnPropertyDescriptor(target, key)
    if (key !== undefined && method) docs(target, key, method)
  }
}
