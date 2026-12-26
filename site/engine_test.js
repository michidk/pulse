// Runs every example in Bun, without a GPU: both modules load, each example starts, steps and makes frames that
// parse, and the physics example moves its bodies. `bun test site/` from the root of the repository, after
// `just web`.
import { expect, test } from 'bun:test'
import { ASSETS, DEMOS, Demo, loadEngine } from './engine.js'

const root = new URL('..', import.meta.url).pathname
const fetchBytes = async (path) => {
  const local = path.endsWith('.wasm') ? `${root}build/web/${path}` : `${root}${path}`
  return new Uint8Array(await Bun.file(local).arrayBuffer())
}
const engine = await loadEngine(fetchBytes)

for (const [index, name] of DEMOS.entries()) {
  test(`${name} starts, steps and draws`, async () => {
    const asset = ASSETS[name] ? await fetchBytes(ASSETS[name]) : undefined
    const demo = new Demo(engine, index, asset)
    const { meshes, textures } = demo.assets()
    for (let i = 0; i < 30; i++) demo.step({ orbit: [0.01, 0] })
    expect(demo.tick()).toBe(30)
    const frame = demo.frame(800, 600)
    expect(frame.draws.length).toBeGreaterThan(0)
    for (const d of frame.draws) {
      // A shader file of the example, or the engine's own for gizmos or lit surfaces.
      expect(d.shader.endsWith('.wgsl') || ['pulse:gizmo', 'pulse:pbr'].includes(d.shader)).toBe(true)
      if (d.mesh !== 0xffffffff) expect(d.mesh).toBeLessThan(meshes.length)
      if (d.texture !== 0xffffffff) expect(d.texture).toBeLessThan(textures.length)
      if (d.instances) expect(d.instanceBytes.length).toBe(d.instances * 32)
    }
    demo.reset()
    expect(demo.tick()).toBe(0)
    demo.close()
  })
}

test('the crates fall and are knocked over through the Rapier module, the same way twice', () => {
  const run = () => {
    const demo = new Demo(engine, DEMOS.indexOf('crates'))
    const start = demo.frame(1, 1).draws.map((d) => new Float32Array(d.uniform.slice().buffer, 64, 16)[13])
    for (let i = 0; i < 150; i++) demo.step()
    const later = demo.frame(1, 1).draws.map((d) => new Float32Array(d.uniform.slice().buffer, 64, 16)[13])
    demo.close()
    return { start, later }
  }
  const a = run()
  const b = run()
  // The height of each body: the ground stays, crates move.
  expect(a.later[0]).toBe(a.start[0])
  expect(a.later.filter((y, i) => Math.abs(y - a.start[i]) > 0.3).length).toBeGreaterThanOrEqual(3)
  expect(b.later).toEqual(a.later)
})

test('a file that is not GLB is refused with the reader\'s message', () => {
  expect(() => new Demo(engine, DEMOS.indexOf('scene'), new TextEncoder().encode('not a model'))).toThrow(/not a GLB file/)
})

test('digging in blocks makes a sound that the page takes as samples, and then silence', () => {
  const demo = new Demo(engine, DEMOS.indexOf('blocks'))
  const loudest = (s) => s.reduce((m, x) => Math.max(m, Math.abs(x)), 0)
  demo.frame(800, 600)
  expect(loudest(demo.audio(4800))).toBe(0)
  demo.step({ click: 1 })
  const sound = demo.audio(9600)
  expect(sound.length).toBe(19200)
  expect(loudest(sound)).toBeGreaterThan(0.05)
  expect(loudest(demo.audio(4800))).toBe(0)
  demo.close()
})
