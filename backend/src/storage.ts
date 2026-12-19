import { S3Client } from '@aws-sdk/client-s3'
import { createPresignedPost } from '@aws-sdk/s3-presigned-post'
import { config } from './config.js'
import { HttpError } from './errors.js'

let client: S3Client | null = null

export function getStorageClient() {
  if (!config.objectStorageConfigured || !config.S3_BUCKET || !config.S3_ACCESS_KEY_ID || !config.S3_SECRET_ACCESS_KEY) {
    throw new HttpError(503, 'Dosya depolama yapılandırılmadı. Lütfen daha sonra tekrar deneyin.')
  }
  client ??= new S3Client({
    region: config.S3_REGION,
    ...(config.S3_ENDPOINT ? { endpoint: config.S3_ENDPOINT } : {}),
    forcePathStyle: config.S3_FORCE_PATH_STYLE,
    credentials: {
      accessKeyId: config.S3_ACCESS_KEY_ID,
      secretAccessKey: config.S3_SECRET_ACCESS_KEY,
    },
  })
  return { client, bucket: config.S3_BUCKET }
}

export async function createUploadPost(storageKey: string, uploadId: string, mimeType: string, sizeBytes: number) {
  const { client: storageClient, bucket } = getStorageClient()
  return createPresignedPost(storageClient, {
    Bucket: bucket,
    Key: storageKey,
    Expires: 600,
    Conditions: [
      ['content-length-range', sizeBytes, sizeBytes],
      ['eq', '$key', storageKey],
      ['eq', '$Content-Type', mimeType],
      ['eq', '$x-amz-meta-upload-id', uploadId],
    ],
    Fields: {
      key: storageKey,
      'Content-Type': mimeType,
      'x-amz-meta-upload-id': uploadId,
    },
  })
}
