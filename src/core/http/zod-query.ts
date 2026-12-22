import { Query } from '@nestjs/common'
import { ApiQuery } from '@nestjs/swagger'
import type { SchemaObject } from '@nestjs/swagger/dist/interfaces/open-api-spec.interface'
import type { ZodType, ZodTypeDef } from 'zod'
import { zodToJsonSchema } from 'zod-to-json-schema'
import { ZodPipe } from './zod.pipe'

/** The query string: validated with the schema, and each field listed in the API docs from the same schema. */
export function ZodQuery<T>(schema: ZodType<T, ZodTypeDef, unknown>): ParameterDecorator {
  const shape = zodToJsonSchema(schema, { target: 'openApi3', $refStrategy: 'none', effectStrategy: 'input' }) as SchemaObject
  const required = new Set(shape.required ?? [])
  const docs = Object.entries(shape.properties ?? {}).map(([name, field]) => ApiQuery({ name, required: required.has(name), schema: field as SchemaObject }))
  return (target, key, index) => {
    Query(new ZodPipe(schema))(target, key, index)
    const method = key === undefined ? undefined : Object.getOwnPropertyDescriptor(target, key)
    if (key !== undefined && method) for (const doc of docs) doc(target, key, method)
  }
}
