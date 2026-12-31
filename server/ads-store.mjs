// Local file store for ads (used by server/index.mjs in development).
// The file lives in .data/ads.json and is gitignored.

import fs from 'node:fs/promises'
import path from 'node:path'
import { normalizeAd } from '../shared/ads-core.mjs'

export function createFileAdStore(filePath) {
  let chain = Promise.resolve()

  async function readRaw() {
    try {
      const raw = await fs.readFile(filePath, 'utf8')
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) ? parsed : []
    } catch (err) {
      if (err?.code === 'ENOENT') return []
      if (err instanceof SyntaxError) {
        console.error('Ads file is not valid JSON. Starting with an empty list.')
        return []
      }
      throw err
    }
  }

  async function save(ads) {
    await fs.mkdir(path.dirname(filePath), { recursive: true })
    const tmp = `${filePath}.${process.pid}.tmp`
    await fs.writeFile(tmp, JSON.stringify(ads, null, 2), { mode: 0o600 })
    await fs.rename(tmp, filePath)
  }

  return {
    async load() {
      const ads = await readRaw()
      return ads.map(normalizeAd).filter(Boolean)
    },
    save,
    exclusive(fn) {
      const next = chain.then(fn, fn)
      chain = next.then(() => {}, () => {})
      return next
    },
  }
}
