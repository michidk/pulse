// Loads Pulse's two WebAssembly modules and speaks the byte layout of `pkg/web/wire.blood`.
//
// pulse.wasm is the engine and the examples, written in Blood. physics.wasm is the Rapier shim of pkg/physics/native,
// built for the web. Pulse imports the shim's five functions; this file passes them across, copying float arrays
// between the two memories, because each module has its own.

const decoder = new TextDecoder()

export const DEMOS = ['triangle', 'cube', 'scene', 'particles', 'crates', 'blocks', 'lighting']
/// The GLB file an example reads, if it reads one.
export const ASSETS = { scene: 'assets/demo.glb' }

export const NONE = 0xffffffff
export const FLAG = { DEPTH: 1, DEPTH_WRITE: 2, CULL_BACK: 4, MIRRORED: 8 }
export const BLEND = ['opaque', 'alpha', 'additive']
/// The fragment function of each step of post processing, by its number in a frame.
export const POST_ENTRY = ['fs_down', 'fs_up', 'fs_finish']
/// Where a step of post processing reads or writes: the HDR picture, else bloom picture `i` as `i + 1`, or the target.
export const POST_HDR = 0
export const POST_TARGET = 0xffffffff

/// Instantiates both modules. `fetchBytes(path)` returns the bytes of a file of the site.
export async function loadEngine(fetchBytes) {
  const physics = (await WebAssembly.instantiate(await fetchBytes('physics.wasm'), {})).instance.exports
  let pulse = null
  const floats = (exports, ptr, len) => new Float32Array(exports.memory.buffer, ptr >>> 0, len >>> 0)
  // Copies `len` floats from Pulse at `ptr` into room in the shim, calls `use` with that room, and frees it.
  const withRoom = (len, use) => {
    const room = physics.pulse_physics_alloc(len) >>> 0
    try { return use(room) } finally { physics.pulse_physics_dealloc(room, len) }
  }
  const env = {
    // A world is a 64-bit handle on both sides, a BigInt here, passed through as it is.
    pulse_physics_new: physics.pulse_physics_new,
    pulse_physics_free: physics.pulse_physics_free,
    pulse_physics_step: physics.pulse_physics_step,
    pulse_physics_add: (world, shape, dynamic, ptr, len) => withRoom(len, (room) => {
      floats(physics, room, len).set(floats(pulse, ptr, len))
      return physics.pulse_physics_add(world, shape, dynamic, room, len)
    }),
    pulse_physics_poses: (world, ptr, len) => withRoom(len, (room) => {
      const count = physics.pulse_physics_poses(world, room, len)
      floats(pulse, ptr, len).set(floats(physics, room, len))
      return count
    }),
  }
  pulse = (await WebAssembly.instantiate(await fetchBytes('pulse.wasm'), { env })).instance.exports
  if (typeof pulse.__wasm_call_ctors === 'function') pulse.__wasm_call_ctors()
  // An export that copies text out says how long it is when given no room.
  const text = (copy) => {
    const n = copy(0, 0) >>> 0
    const ptr = pulse.blood_alloc(n, 16) >>> 0
    try {
      copy(ptr, n)
      return decoder.decode(new Uint8Array(pulse.memory.buffer, ptr, n))
    } finally { pulse.blood_free(ptr, n) }
  }
  // What goes after the text of every shader file, as on the desktop (`pulse.shader_source`), the shader of post
  // processing (`pulse.POST_SHADER`), the one of gizmos (`pulse.GIZMO_SHADER`, which a frame names `pulse:gizmo`),
  // the lit shader (`pulse.PBR_SHADER`, named `pulse:pbr`) and those of the shadow maps (`pulse.SHADOW_SHADER` and
  // `pulse.POINT_SHADOW_SHADER`).
  return {
    pulse, physics, prelude: text(pulse.pulse_web_prelude), postShader: text(pulse.pulse_web_post_shader),
    gizmoShader: text(pulse.pulse_web_gizmo_shader), pbrShader: text(pulse.pulse_web_pbr_shader), shadowShader: text(pulse.pulse_web_shadow_shader),
    pointShadowShader: text(pulse.pulse_web_point_shadow_shader),
  }
}

/// Says where Blood stopped, after a trap.
export function trapOf(pulse, err) {
  try {
    const ptr = pulse.__blood_last_trap_ptr() >>> 0
    const view = new DataView(pulse.memory.buffer, ptr, 16)
    const [fn, len] = [view.getUint32(8, true), view.getUint32(12, true)]
    if (len > 0) return Error(`${err.message} in ${decoder.decode(new Uint8Array(pulse.memory.buffer, fn, len))}`)
  } catch {}
  return err
}

/// One running example.
export class Demo {
  constructor(engine, index, asset = new Uint8Array()) {
    this.e = engine.pulse
    const n = asset.length
    const ptr = n ? this.e.blood_alloc(n, 16) >>> 0 : 0
    if (n) new Uint8Array(this.e.memory.buffer, ptr, n).set(asset)
    this.handle = this.e.pulse_web_open(index, ptr, n)
    if (n) this.e.blood_free(ptr, n)
    const why = this.e.pulse_web_error(this.handle) >>> 0
    if (why) {
      const message = decoder.decode(this.read(why))
      this.close()
      throw Error(message)
    }
  }

  /// Copies out the `len` bytes the last call made.
  read(len) {
    if (!len) return new Uint8Array()
    const ptr = this.e.blood_alloc(len, 16) >>> 0
    try {
      this.e.pulse_web_read(this.handle, ptr, len)
      return new Uint8Array(this.e.memory.buffer, ptr, len).slice()
    } finally { this.e.blood_free(ptr, len) }
  }

  assets() { return parseAssets(this.read(this.e.pulse_web_assets(this.handle) >>> 0)) }
  /// What to draw on a picture of `width` by `height` pixels.
  frame(width, height) { return parseFrame(this.read(this.e.pulse_web_frame(this.handle, width, height) >>> 0)) }
  tick() { return Number(this.e.pulse_web_tick(this.handle)) }
  /// The next `frames` of sound, two channels at 48 kHz, left then right for each frame.
  audio(frames) {
    const b = this.read(this.e.pulse_web_audio(this.handle, frames) >>> 0)
    return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4)
  }
  reset() { this.e.pulse_web_reset(this.handle) }

  /// One tick. `input`: `orbit` and `light` as [x, y] radians, `choice` 1 to 9, `pointer` as [x, y] from 0 to 1,
  /// `aspect`, the picture's width over height, `walk` as [right, forward] from -1 to 1, `jump`, and `click` 1 for the
  /// left button or 2 for the right.
  step(input = {}) {
    const [ox, oy] = input.orbit ?? [0, 0]
    const [lx, ly] = input.light ?? [0, 0]
    const p = input.pointer
    const [wx, wy] = input.walk ?? [0, 0]
    this.e.pulse_web_step(this.handle, ox, oy, lx, ly, input.choice ?? 0, p ? 1 : 0, p?.[0] ?? 0, p?.[1] ?? 0, input.aspect ?? 1, wx, wy, input.jump ? 1 : 0, input.click ?? 0)
  }

  close() {
    if (this.handle) this.e.pulse_web_close(this.handle)
    this.handle = 0n
  }
}

class Reader {
  constructor(bytes) {
    this.b = bytes
    this.v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    this.at = 0
  }
  u32() { const x = this.v.getUint32(this.at, true); this.at += 4; return x }
  f32() { const x = this.v.getFloat32(this.at, true); this.at += 4; return x }
  run() {
    const n = this.u32()
    const out = this.b.subarray(this.at, this.at + n)
    this.at += (n + 3) & ~3
    return out
  }
}

export function parseAssets(bytes) {
  const r = new Reader(bytes)
  if (r.u32() !== 0x41534c50) throw Error('not the assets of an example')
  const meshes = []
  for (let n = r.u32(); n > 0; n--) meshes.push({ vertices: r.run(), indices: r.run() })
  const textures = []
  for (let n = r.u32(); n > 0; n--) textures.push({ width: r.u32(), height: r.u32(), srgb: r.u32() === 1, pixels: r.run() })
  return { meshes, textures }
}

export function parseFrame(bytes) {
  const r = new Reader(bytes)
  if (r.u32() !== 0x46534c50) throw Error('not a frame')
  const count = r.u32()
  const clear = [r.f32(), r.f32(), r.f32(), r.f32()]
  const draws = []
  for (let i = 0; i < count; i++) {
    const shader = decoder.decode(r.run())
    const flags = r.u32()
    draws.push({
      shader, flags, blend: BLEND[(flags >> 8) & 3],
      mesh: r.u32(), texture: r.u32(), vertices: r.u32(), instances: r.u32(),
      uniform: r.run(), instanceBytes: r.run(),
    })
  }
  const levels = []
  for (let n = r.u32(); n > 0; n--) levels.push([r.u32(), r.u32()])
  const steps = []
  for (let n = r.u32(); n > 0; n--) steps.push({ entry: POST_ENTRY[r.u32()], source: r.u32(), second: r.u32(), dest: r.u32(), uniform: r.run() })
  // The shadow maps: the far light's size and the size of a face of the point lights' map (both 0 when no draw is
  // lit), whether the far light and a point light cast, and the meshes that cast, seen from the far light.
  const size = r.u32()
  const face = r.u32()
  const casting = r.u32()
  const [sun, points] = [(casting & 1) !== 0, (casting & 2) !== 0]
  const casters = []
  for (let n = r.u32(); n > 0; n--) casters.push({ mesh: r.u32(), flags: r.u32(), uniform: r.run() })
  return { clear, draws, post: { levels, steps }, shadow: { size, face, sun, points, casters } }
}
