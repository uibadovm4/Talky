import { createServer } from 'node:http'
import { app } from './app.js'
import { config } from './config.js'
import { client } from './db.js'
import { attachPresence, reconcilePresence, shutdownPresence } from './presence.js'

const server = createServer(app)
attachPresence(server)
server.listen(config.PORT, () => {
  console.log(`Talky API listening on http://localhost:${config.PORT}`)
})

void reconcilePresence().catch((error) => {
  console.error('Failed to reset stale online statuses during startup:', error)
})

async function shutdown(signal: string) {
  console.log(`${signal} received; closing Talky API`)
  await shutdownPresence().catch((error) => console.error('Failed to shut down live presence cleanly:', error))
  server.close(async (error) => {
    client.close()
    if (error) {
      console.error('Failed to close HTTP server:', error)
      process.exitCode = 1
    }
  })
}

process.on('SIGINT', () => void shutdown('SIGINT'))
process.on('SIGTERM', () => void shutdown('SIGTERM'))
