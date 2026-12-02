// Baixa todos os arquivos de todos os buckets do Supabase Storage.
// Uso: SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node storage-download.mjs <pasta-destino>
// Sem dependências: usa a API REST do Storage com fetch (Node 18+).
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

const url = process.env.SUPABASE_URL?.replace(/\/$/, '')
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
const destino = process.argv[2]
if (!url || !key || !destino) {
  console.error('Faltando SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY ou pasta de destino')
  process.exit(1)
}

const headers = { apikey: key, Authorization: `Bearer ${key}` }

async function api(path, init = {}) {
  for (let tentativa = 1; ; tentativa++) {
    const res = await fetch(`${url}/storage/v1${path}`, { ...init, headers: { ...headers, ...init.headers } })
    if (res.ok) return res
    if (tentativa >= 3 || res.status < 500) {
      throw new Error(`${init.method ?? 'GET'} ${path} -> ${res.status} ${await res.text()}`)
    }
    await new Promise((r) => setTimeout(r, 1000 * tentativa))
  }
}

async function listar(bucket, prefixo) {
  const arquivos = []
  const limite = 1000
  for (let offset = 0; ; offset += limite) {
    const res = await api(`/object/list/${bucket}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefix: prefixo, limit: limite, offset, sortBy: { column: 'name', order: 'asc' } }),
    })
    const itens = await res.json()
    for (const item of itens) {
      const caminho = prefixo ? `${prefixo}/${item.name}` : item.name
      if (item.id === null) arquivos.push(...(await listar(bucket, caminho))) // pasta
      else arquivos.push(caminho)
    }
    if (itens.length < limite) break
  }
  return arquivos
}

await mkdir(destino, { recursive: true })
const buckets = await (await api('/bucket')).json()
await writeFile(join(destino, 'buckets.json'), JSON.stringify(buckets, null, 2))

let total = 0
for (const bucket of buckets) {
  const arquivos = await listar(bucket.id, '')
  console.log(`bucket ${bucket.id}: ${arquivos.length} arquivo(s)`)
  for (const caminho of arquivos) {
    const res = await api(`/object/${bucket.id}/${caminho.split('/').map(encodeURIComponent).join('/')}`)
    const alvo = join(destino, bucket.id, ...caminho.split('/'))
    await mkdir(dirname(alvo), { recursive: true })
    await writeFile(alvo, Buffer.from(await res.arrayBuffer()))
    total++
  }
}
console.log(`total: ${total} arquivo(s) baixado(s)`)
