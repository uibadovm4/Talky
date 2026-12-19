import { createHmac } from 'node:crypto'

interface IceServerOptions {
  stunUrls: string
  turnUrls?: string
  turnSharedSecret?: string
  userId: string
  credentialTtlSeconds: number
  now?: number
}

interface IceServer {
  urls: string[]
  username?: string
  credential?: string
}

export function createIceServers({
  stunUrls,
  turnUrls,
  turnSharedSecret,
  userId,
  credentialTtlSeconds,
  now = Math.floor(Date.now() / 1000),
}: IceServerOptions): IceServer[] {
  const servers: IceServer[] = []
  const stun = stunUrls.split(',').map((url) => url.trim()).filter(Boolean)
  if (stun.length) servers.push({ urls: stun })

  if (turnUrls && turnSharedSecret) {
    const username = `${now + credentialTtlSeconds}:${userId}`
    const credential = createHmac('sha1', turnSharedSecret).update(username).digest('base64')
    servers.push({
      urls: turnUrls.split(',').map((url) => url.trim()).filter(Boolean),
      username,
      credential,
    })
  }

  return servers
}
