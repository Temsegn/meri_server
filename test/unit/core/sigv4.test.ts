import assert from 'node:assert/strict'
import { test } from 'node:test'
import { objectTarget, presign } from '../../../src/core/storage/sigv4'

// AWS's published example for a pre-signed GET (S3 docs, "Authenticating Requests: Using Query Parameters").
const keys = { accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' }

test('sigv4: matches AWS’s documented pre-signed URL signature', () => {
  const url = presign('GET', { host: 'examplebucket.s3.amazonaws.com', path: '/test.txt', protocol: 'https:', region: 'us-east-1' }, keys, {
    expiresInSeconds: 86_400,
    at: new Date('2013-05-24T00:00:00Z'),
  })
  assert.equal(new URL(url).searchParams.get('X-Amz-Signature'), 'aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404')
  assert.equal(new URL(url).searchParams.get('X-Amz-Credential'), 'AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request')
})

test('sigv4: path-style object addresses encode each part of the key', () => {
  const bucket = { endpoint: new URL('https://acc.r2.cloudflarestorage.com'), region: 'auto', bucket: 'meri-files', ...keys }
  assert.deepEqual(objectTarget(bucket, 'users/u1/my photo (1).jpg'), {
    host: 'acc.r2.cloudflarestorage.com',
    protocol: 'https:',
    region: 'auto',
    path: '/meri-files/users/u1/my%20photo%20%281%29.jpg',
  })
})

test('sigv4: a signed header changes the signature, so the phone can’t send another content-type', () => {
  const target = { host: 'h', path: '/b/k', protocol: 'https:', region: 'auto' }
  const at = new Date('2026-12-25T00:00:00Z')
  const jpeg = presign('PUT', target, keys, { expiresInSeconds: 60, at, headers: { 'Content-Type': 'image/jpeg' } })
  const pdf = presign('PUT', target, keys, { expiresInSeconds: 60, at, headers: { 'Content-Type': 'application/pdf' } })
  assert.notEqual(new URL(jpeg).searchParams.get('X-Amz-Signature'), new URL(pdf).searchParams.get('X-Amz-Signature'))
  assert.equal(new URL(jpeg).searchParams.get('X-Amz-SignedHeaders'), 'content-type;host')
})
