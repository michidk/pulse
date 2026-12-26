// Draws each demo through this page's renderer on WebGPU, without a browser (Deno, on whatever Vulkan driver the
// machine has), and checks that the picture is exactly the one `pulse capture` draws on the desktop path.
// `just verify-web` runs it; it needs build/pulse and build/site.
import { inflateSync } from 'node:zlib'
import { ASSETS, DEMOS, Demo, loadEngine } from './engine.js'
import { Renderer } from './render.js'

const W = 800, H = 600, ROW = 3328 // a row of 800 pixels, padded to 256 bytes for the copy
const TICKS = { triangle: 0, cube: 60, scene: 0, particles: 240, crates: 45, blocks: 0, lighting: 0 }
const site = new URL('../build/site/', import.meta.url)
const fetchBytes = (p) => Deno.readFile(new URL(p, site))
const fetchText = async (p) => new TextDecoder().decode(await fetchBytes(p))

/// The pixels of an 8-bit RGB or RGBA PNG file, as `pulse capture` writes them, as RGBA.
function decodePng(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset)
  const [w, h] = [v.getUint32(16), v.getUint32(20)]
  const n = { 2: 3, 6: 4 }[bytes[25]]
  if (bytes[24] !== 8 || !n || bytes[28] !== 0) throw Error('not an 8-bit RGB or RGBA PNG without interlacing')
  const idat = []
  for (let at = 8; at < bytes.length;) {
    const len = v.getUint32(at), type = String.fromCharCode(...bytes.subarray(at + 4, at + 8))
    if (type === 'IDAT') idat.push(bytes.subarray(at + 8, at + 8 + len))
    at += 12 + len
  }
  const raw = inflateSync(Buffer.concat(idat))
  const stride = w * n, flat = new Uint8Array(stride * h)
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    for (let x = 0; x < stride; x++) {
      const a = x >= n ? flat[y * stride + x - n] : 0, b = y ? flat[(y - 1) * stride + x] : 0, c = x >= n && y ? flat[(y - 1) * stride + x - n] : 0
      const p = a + b - c, [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)]
      const pred = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f]
      flat[y * stride + x] = (row[x] + pred) & 255
    }
  }
  const out = new Uint8Array(w * h * 4).fill(255)
  for (let p = 0; p < w * h; p++) for (let k = 0; k < n; k++) out[p * 4 + k] = flat[p * n + k]
  return { w, h, pixels: out }
}

const adapter = await navigator.gpu.requestAdapter()
if (!adapter) { console.error('no WebGPU adapter'); Deno.exit(2) }
const device = await adapter.requestDevice()
const target = device.createTexture({
  size: [W, H], format: 'rgba8unorm', viewFormats: ['rgba8unorm-srgb'], usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
})
const canvas = { width: W, height: H, getContext: () => ({ configure() {}, getCurrentTexture: () => target }) }
navigator.gpu.getPreferredCanvasFormat = () => 'rgba8unorm'
const engine = await loadEngine(fetchBytes)
const dir = new URL('../build/verify-web/', import.meta.url)
await Deno.mkdir(dir, { recursive: true })
let failed = 0
const pictures = {}
console.log(`adapter: ${adapter.info.description || adapter.info.device}`)
for (const [i, name] of DEMOS.entries()) {
  const demo = new Demo(engine, i, ASSETS[name] ? await fetchBytes(ASSETS[name]) : undefined)
  const renderer = new Renderer(device, canvas, fetchText, engine)
  renderer.upload(demo.assets())
  for (let t = 0; t < TICKS[name]; t++) demo.step()
  const frame = demo.frame(W, H)
  await renderer.prepare(frame)
  device.pushErrorScope('validation')
  renderer.draw(frame)
  const invalid = await device.popErrorScope()
  const buffer = device.createBuffer({ size: ROW * H, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ })
  const encoder = device.createCommandEncoder()
  encoder.copyTextureToBuffer({ texture: target }, { buffer, bytesPerRow: ROW }, [W, H])
  device.queue.submit([encoder.finish()])
  await buffer.mapAsync(GPUMapMode.READ)
  const mapped = new Uint8Array(buffer.getMappedRange())
  const web = new Uint8Array(W * H * 4)
  for (let y = 0; y < H; y++) web.set(mapped.subarray(y * ROW, y * ROW + W * 4), y * W * 4)
  buffer.unmap()
  demo.close()

  const png = new URL(`${name}.png`, dir).pathname
  const run = await new Deno.Command('build/pulse', { args: ['capture', name, '--tick', String(TICKS[name]), '--out', png], stdout: 'null' }).output()
  if (!run.success) throw Error(`pulse capture ${name} failed: ${new TextDecoder().decode(run.stderr)}`)
  const desktop = decodePng(await Deno.readFile(png)).pixels
  let differ = 0
  for (let p = 0; p < web.length; p += 4) if (web[p] !== desktop[p] || web[p + 1] !== desktop[p + 1] || web[p + 2] !== desktop[p + 2]) differ++
  pictures[name] = web
  const lit = web.some((x, k) => k % 4 !== 3 && x !== web[k % 4])
  const ok = !invalid && differ === 0 && lit
  if (!ok) failed++
  console.log(`${ok ? 'pass' : 'FAIL'}  web.${name}: tick ${TICKS[name]}, ${frame.draws.length} draws; ${differ} of ${W * H} pixels differ from pulse capture${invalid ? `; ${invalid.message}` : ''}`)
}
// Negative control: the same comparison must catch a picture of another tick.
const early = new URL('crates-tick0.png', dir).pathname
await new Deno.Command('build/pulse', { args: ['capture', 'crates', '--out', early], stdout: 'null' }).output()
const before = decodePng(await Deno.readFile(early)).pixels
let caught = 0
for (let p = 0; p < before.length; p += 4) if (pictures.crates[p] !== before[p] || pictures.crates[p + 1] !== before[p + 1] || pictures.crates[p + 2] !== before[p + 2]) caught++
if (caught === 0) failed++
console.log(`${caught ? 'pass' : 'FAIL'}  web.negative_control: the web picture of the crates at tick 45 differs from pulse capture at tick 0 in ${caught} pixels`)
Deno.exit(failed ? 1 : 0)
