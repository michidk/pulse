// Draws the frames of pkg/web/wire.blood with WebGPU: the same WGSL files, vertex layouts, blending and depth rules
// as pkg/render and pkg/gpu on the desktop. The uniforms, and the steps of post processing, arrive ready-made from
// Blood.

import { FLAG, NONE, POST_HDR, POST_TARGET } from './engine.js'

const HDR = 'rgba16float'

const VERTEX = {
  arrayStride: 44,
  attributes: [
    { shaderLocation: 0, offset: 0, format: 'float32x3' },
    { shaderLocation: 1, offset: 12, format: 'float32x3' },
    { shaderLocation: 2, offset: 24, format: 'float32x2' },
    { shaderLocation: 3, offset: 32, format: 'float32x3' },
  ],
}
const INSTANCE = {
  arrayStride: 32,
  stepMode: 'instance',
  attributes: [
    { shaderLocation: 0, offset: 0, format: 'float32x4' },
    { shaderLocation: 1, offset: 16, format: 'float32x4' },
  ],
}
const BLENDS = {
  opaque: undefined,
  alpha: {
    color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
    alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
  },
  additive: {
    color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
    alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
  },
}

/// Asks the browser for a GPU. Returns null when it has no WebGPU.
export async function openGpu() {
  if (!navigator.gpu) return null
  const adapter = await navigator.gpu.requestAdapter()
  if (!adapter) return null
  return adapter.requestDevice()
}

export class Renderer {
  /// `fetchText(path)` reads a shader of the site; the engine's `prelude` goes after it, and its `postShader` does
  /// the post processing.
  constructor(device, canvas, fetchText, engine) {
    this.device = device
    this.canvas = canvas
    this.fetchText = fetchText
    this.prelude = engine.prelude
    this.gizmoShader = engine.gizmoShader
    this.pbrShader = engine.pbrShader
    this.shadowShader = engine.shadowShader
    this.pointShadowShader = engine.pointShadowShader
    this.shadow = null
    this.postShader = engine.postShader
    this.postModule = null
    this.post = null
    this.context = canvas.getContext('webgpu')
    // The picture is written in sRGB, as on the desktop: shaders work in linear light and the target encodes.
    const base = navigator.gpu.getPreferredCanvasFormat()
    this.format = `${base}-srgb`
    this.context.configure({ device, format: base, viewFormats: [this.format], alphaMode: 'opaque' })
    this.shaders = new Map()
    this.pipelines = new Map()
    this.slots = new Map()
    this.sampler = device.createSampler({ addressModeU: 'repeat', addressModeV: 'repeat', magFilter: 'linear', minFilter: 'linear' })
    this.meshes = []
    this.textures = []
    this.depth = null
    // What the lit shader reads for a material without a texture, as on the desktop: one white pixel.
    const white = device.createTexture({ size: [1, 1], format: 'rgba8unorm-srgb', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST })
    device.queue.writeTexture({ texture: white }, new Uint8Array([255, 255, 255, 255]), { bytesPerRow: 4 }, [1, 1])
    this.white = white.createView()
  }

  /// Puts the meshes and textures of an example on the GPU, in place of those before.
  upload({ meshes, textures }) {
    for (const m of this.meshes) { m.vertices.destroy(); m.indices.destroy() }
    for (const t of this.textures) t.texture.destroy()
    this.slots.clear()
    const buffer = (bytes, usage) => {
      const b = this.device.createBuffer({ size: Math.max(4, bytes.length + 3) & ~3, usage: usage | GPUBufferUsage.COPY_DST })
      this.device.queue.writeBuffer(b, 0, bytes, 0, bytes.length & ~3)
      return b
    }
    this.meshes = meshes.map((m) => ({
      vertices: buffer(m.vertices, GPUBufferUsage.VERTEX), indices: buffer(m.indices, GPUBufferUsage.INDEX), count: m.indices.length / 4,
    }))
    this.textures = textures.map((t) => {
      const texture = this.device.createTexture({
        size: [t.width, t.height], format: t.srgb ? 'rgba8unorm-srgb' : 'rgba8unorm',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      })
      this.device.queue.writeTexture({ texture }, t.pixels, { bytesPerRow: t.width * 4 }, [t.width, t.height])
      return { texture, view: texture.createView() }
    })
  }

  /// Fetches and compiles every shader a frame names that was not seen before. Says which failed and why.
  async prepare(frame) {
    for (const d of frame.draws) {
      if (this.shaders.has(d.shader)) continue
      const own = { 'pulse:gizmo': this.gizmoShader, 'pulse:pbr': this.pbrShader }[d.shader]
      const code = (own ?? await this.fetchText(d.shader)) + this.prelude
      const module = this.device.createShaderModule({ label: d.shader, code })
      const errors = (await module.getCompilationInfo()).messages.filter((m) => m.type === 'error')
      if (errors.length) throw Error(errors.map((m) => `${d.shader}:${m.lineNum}:${m.linePos}: ${m.message}`).join('\n'))
      this.shaders.set(d.shader, module)
    }
    for (const [name, code, wanted] of [['pulse:shadow', this.shadowShader, frame.shadow.size], ['pulse:point_shadow', this.pointShadowShader, frame.shadow.points]]) {
      if (!wanted || this.shaders.has(name)) continue
      const module = this.device.createShaderModule({ label: name, code: code + this.prelude })
      const errors = (await module.getCompilationInfo()).messages.filter((m) => m.type === 'error')
      if (errors.length) throw Error(errors.map((m) => `${name}:${m.lineNum}:${m.linePos}: ${m.message}`).join('\n'))
      this.shaders.set(name, module)
    }
    if (frame.post.steps.length && !this.postModule) {
      const module = this.device.createShaderModule({ label: 'pulse post processing', code: this.postShader })
      const errors = (await module.getCompilationInfo()).messages.filter((m) => m.type === 'error')
      if (errors.length) throw Error(errors.map((m) => `post processing:${m.lineNum}:${m.linePos}: ${m.message}`).join('\n'))
      this.postModule = module
    }
  }

  pipeline(d, format) {
    const key = `${d.shader}|${d.flags}|${d.mesh !== NONE}|${d.instances > 0}|${format}`
    let p = this.pipelines.get(key)
    if (p) return p
    const module = this.shaders.get(d.shader)
    const depth = (d.flags & FLAG.DEPTH) !== 0
    p = this.device.createRenderPipeline({
      label: key,
      layout: 'auto',
      vertex: { module, entryPoint: 'vs_main', buffers: d.instances ? [INSTANCE] : d.mesh !== NONE ? [VERTEX] : [] },
      fragment: { module, entryPoint: 'fs_main', targets: [{ format, blend: BLENDS[d.blend] }] },
      primitive: {
        topology: 'triangle-list', frontFace: d.flags & FLAG.MIRRORED ? 'cw' : 'ccw', cullMode: d.flags & FLAG.CULL_BACK ? 'back' : 'none',
      },
      depthStencil: {
        format: 'depth32float', depthWriteEnabled: depth && (d.flags & FLAG.DEPTH_WRITE) !== 0, depthCompare: depth ? 'less' : 'always',
      },
    })
    this.pipelines.set(key, p)
    return p
  }

  /// The uniform buffer, bind group and instance buffer of draw `i`, kept from frame to frame.
  slot(i, d, pipeline) {
    const key = `${i}|${pipeline.label}|${d.texture}`
    let s = this.slots.get(key)
    if (!s) {
      s = {}
      if (d.uniform.length) {
        s.uniform = this.device.createBuffer({ size: d.uniform.length, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
        const entries = [{ binding: 0, resource: { buffer: s.uniform } }]
        // The lit shader always reads a texture, white without one, then the two shadow maps.
        if (d.texture !== NONE || d.shader === 'pulse:pbr') {
          entries.push({ binding: 1, resource: d.texture !== NONE ? this.textures[d.texture].view : this.white }, { binding: 2, resource: this.sampler })
        }
        if (d.shader === 'pulse:pbr') entries.push({ binding: 3, resource: this.shadow.view }, { binding: 4, resource: this.shadow.points.view })
        s.group = this.device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries })
      }
      this.slots.set(key, s)
    }
    if (d.instances && (!s.instances || s.instances.size < d.instanceBytes.length)) {
      s.instances?.destroy()
      // Half as much again, so that a count that creeps up does not make a new buffer every frame.
      s.instances = this.device.createBuffer({ size: d.instanceBytes.length * 1.5 & ~3, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST })
    }
    return s
  }

  /// The pipeline of a step of post processing: on the HDR format, but the finish on the target's.
  postPipeline(entry) {
    const key = `post|${entry}`
    let p = this.pipelines.get(key)
    if (p) return p
    p = this.device.createRenderPipeline({
      label: key,
      layout: 'auto',
      vertex: { module: this.postModule, entryPoint: 'vs_main' },
      fragment: {
        module: this.postModule, entryPoint: entry,
        targets: [{ format: entry === 'fs_finish' ? this.format : HDR, blend: entry === 'fs_up' ? BLENDS.additive : undefined }],
      },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
    })
    this.pipelines.set(key, p)
    return p
  }

  /// The HDR picture, its depth, the bloom pictures, and a uniform and bind group for each step, made again when the
  /// size or the plan changes.
  postKit(post, width, height) {
    const key = `${width}x${height}|${post.levels.length}`
    if (this.post?.key === key) return this.post
    if (this.post) for (const t of [this.post.hdr, this.post.depth, ...this.post.levels]) t.destroy()
    const picture = ([w, h]) => this.device.createTexture({
      size: [w, h], format: HDR, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    })
    const hdr = picture([width, height])
    const levels = post.levels.map(picture)
    const depth = this.device.createTexture({ size: [width, height], format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT })
    const at = (i) => (i === POST_HDR ? hdr : levels[i - 1]).createView()
    const sampler = this.device.createSampler({ magFilter: 'linear', minFilter: 'linear' })
    const steps = post.steps.map((s) => {
      const uniform = this.device.createBuffer({ size: s.uniform.length, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
      const entries = [{ binding: 0, resource: { buffer: uniform } }, { binding: 1, resource: sampler }, { binding: 2, resource: at(s.source) }]
      if (s.entry === 'fs_finish') entries.push({ binding: 3, resource: at(s.second) })
      const group = this.device.createBindGroup({ layout: this.postPipeline(s.entry).getBindGroupLayout(0), entries })
      return { uniform, group, view: s.dest === POST_TARGET ? null : at(s.dest) }
    })
    this.post = { key, hdr, depth, levels, steps, hdrView: hdr.createView() }
    return this.post
  }

  /// As pkg/render does it: the shadow maps, made once and each cleared to depth 1. The far light's has each caster
  /// seen from the light when it casts shadows; the point lights', when one casts, has each caster drawn 24 times.
  drawShadow(encoder, shadow) {
    if (!this.shadow) {
      const map = (width, height) => {
        const texture = (format, usage) => this.device.createTexture({ size: [width, height], format, usage })
        const color = texture(HDR, GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING)
        return { view: color.createView(), depth: texture('depth32float', GPUTextureUsage.RENDER_ATTACHMENT).createView(), slots: [] }
      }
      this.shadow = map(shadow.size, shadow.size)
      this.shadow.points = map(shadow.face * 6, shadow.face * 4)
    }
    const pipeline = (name) => this.device.createRenderPipeline({
      label: name, layout: 'auto',
      vertex: { module: this.shaders.get(name), entryPoint: 'vs_main', buffers: [VERTEX] },
      fragment: { module: this.shaders.get(name), entryPoint: 'fs_main', targets: [{ format: HDR }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' },
    })
    const run = (m, name, casts, instances) => {
      m.pipeline ??= pipeline(name)
      const pass = encoder.beginRenderPass({
        colorAttachments: [{ view: m.view, loadOp: 'clear', storeOp: 'store', clearValue: { r: 1, g: 0, b: 0, a: 1 } }],
        depthStencilAttachment: { view: m.depth, depthLoadOp: 'clear', depthClearValue: 1, depthStoreOp: 'discard' },
      })
      pass.setPipeline(m.pipeline)
      if (casts) {
        shadow.casters.forEach((c, i) => {
          if (!m.slots[i]) {
            const uniform = this.device.createBuffer({ size: c.uniform.length, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
            m.slots[i] = { uniform, group: this.device.createBindGroup({ layout: m.pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: uniform } }] }) }
          }
          this.device.queue.writeBuffer(m.slots[i].uniform, 0, c.uniform)
          const mesh = this.meshes[c.mesh]
          pass.setBindGroup(0, m.slots[i].group)
          pass.setVertexBuffer(0, mesh.vertices)
          pass.setIndexBuffer(mesh.indices, 'uint32')
          pass.drawIndexed(mesh.count, instances)
        })
      }
      pass.end()
    }
    run(this.shadow, 'pulse:shadow', shadow.sun, 1)
    if (shadow.points) run(this.shadow.points, 'pulse:point_shadow', true, 24)
  }

  draw(frame) {
    const { width, height } = this.canvas
    const target = this.context.getCurrentTexture().createView({ format: this.format })
    const encoder = this.device.createCommandEncoder()
    if (frame.shadow.size) this.drawShadow(encoder, frame.shadow)
    const [r, g, b, a] = frame.clear
    const clearValue = { r, g, b, a }
    if (!frame.post.steps.length) {
      if (!this.depth || this.depth.width !== width || this.depth.height !== height) {
        this.depth?.destroy()
        this.depth = this.device.createTexture({ size: [width, height], format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT })
      }
      this.drawScene(encoder, frame, target, this.depth, this.format, clearValue)
    } else {
      // As pkg/render does it: the draws on the HDR picture, then each step, the finish on the target.
      const kit = this.postKit(frame.post, width, height)
      this.drawScene(encoder, frame, kit.hdrView, kit.depth, HDR, clearValue)
      frame.post.steps.forEach((s, i) => {
        const k = kit.steps[i]
        this.device.queue.writeBuffer(k.uniform, 0, s.uniform)
        const pass = encoder.beginRenderPass({
          colorAttachments: [{
            view: k.view ?? target, storeOp: 'store',
            // A step down fills its picture; a step up adds to what the step down left there.
            loadOp: s.entry === 'fs_up' ? 'load' : 'clear', clearValue: { r: 0, g: 0, b: 0, a: 1 },
          }],
        })
        pass.setPipeline(this.postPipeline(s.entry))
        pass.setBindGroup(0, k.group)
        pass.draw(3)
        pass.end()
      })
    }
    this.device.queue.submit([encoder.finish()])
  }

  drawScene(encoder, frame, view, depth, format, clearValue) {
    const pass = encoder.beginRenderPass({
      colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store', clearValue }],
      depthStencilAttachment: { view: depth.createView(), depthLoadOp: 'clear', depthClearValue: 1, depthStoreOp: 'discard' },
    })
    frame.draws.forEach((d, i) => {
      const pipeline = this.pipeline(d, format)
      const s = this.slot(i, d, pipeline)
      pass.setPipeline(pipeline)
      if (s.uniform) {
        this.device.queue.writeBuffer(s.uniform, 0, d.uniform)
        pass.setBindGroup(0, s.group)
      }
      if (d.instances) {
        this.device.queue.writeBuffer(s.instances, 0, d.instanceBytes)
        pass.setVertexBuffer(0, s.instances)
        pass.draw(d.vertices, d.instances)
      } else if (d.mesh !== NONE) {
        const m = this.meshes[d.mesh]
        pass.setVertexBuffer(0, m.vertices)
        pass.setIndexBuffer(m.indices, 'uint32')
        pass.drawIndexed(m.count)
      } else {
        pass.draw(d.vertices)
      }
    })
    pass.end()
  }
}
