// Draws the frames of pkg/web/wire.blood with WebGPU: the same WGSL files, vertex layouts, blending and depth rules
// as pkg/render and pkg/gpu on the desktop. The uniforms arrive ready-made from Blood.

import { FLAG, NONE } from './engine.js'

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
  /// `fetchText(path)` reads a shader of the site.
  constructor(device, canvas, fetchText) {
    this.device = device
    this.canvas = canvas
    this.fetchText = fetchText
    this.context = canvas.getContext('webgpu')
    // The picture is written in sRGB, as on the desktop: shaders work in linear light and the target encodes. The
    // target is a texture of our own, copied to the canvas byte for byte, because some browsers ignore an sRGB view
    // of the canvas's texture and show the linear values, far too dark.
    const base = navigator.gpu.getPreferredCanvasFormat()
    this.format = `${base}-srgb`
    this.context.configure({ device, format: base, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_DST, alphaMode: 'opaque' })
    this.target = null
    this.shaders = new Map()
    this.pipelines = new Map()
    this.slots = new Map()
    this.sampler = device.createSampler({ addressModeU: 'repeat', addressModeV: 'repeat', magFilter: 'linear', minFilter: 'linear' })
    this.meshes = []
    this.textures = []
    this.depth = null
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
      const code = await this.fetchText(d.shader)
      const module = this.device.createShaderModule({ label: d.shader, code })
      const errors = (await module.getCompilationInfo()).messages.filter((m) => m.type === 'error')
      if (errors.length) throw Error(errors.map((m) => `${d.shader}:${m.lineNum}:${m.linePos}: ${m.message}`).join('\n'))
      this.shaders.set(d.shader, module)
    }
  }

  pipeline(d) {
    const key = `${d.shader}|${d.flags}|${d.mesh !== NONE}|${d.instances > 0}`
    let p = this.pipelines.get(key)
    if (p) return p
    const module = this.shaders.get(d.shader)
    const depth = (d.flags & FLAG.DEPTH) !== 0
    p = this.device.createRenderPipeline({
      label: key,
      layout: 'auto',
      vertex: { module, entryPoint: 'vs_main', buffers: d.instances ? [INSTANCE] : d.mesh !== NONE ? [VERTEX] : [] },
      fragment: { module, entryPoint: 'fs_main', targets: [{ format: this.format, blend: BLENDS[d.blend] }] },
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
        if (d.texture !== NONE) {
          entries.push({ binding: 1, resource: this.textures[d.texture].view }, { binding: 2, resource: this.sampler })
        }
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

  draw(frame) {
    const { width, height } = this.canvas
    if (!this.depth || this.depth.width !== width || this.depth.height !== height) {
      this.depth?.destroy()
      this.target?.destroy()
      this.depth = this.device.createTexture({ size: [width, height], format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT })
      this.target = this.device.createTexture({
        size: [width, height], format: this.format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
      })
    }
    const encoder = this.device.createCommandEncoder()
    const [r, g, b, a] = frame.clear
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view: this.target.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r, g, b, a },
      }],
      depthStencilAttachment: { view: this.depth.createView(), depthLoadOp: 'clear', depthClearValue: 1, depthStoreOp: 'discard' },
    })
    frame.draws.forEach((d, i) => {
      const pipeline = this.pipeline(d)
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
    encoder.copyTextureToTexture({ texture: this.target }, { texture: this.context.getCurrentTexture() }, [width, height])
    this.device.queue.submit([encoder.finish()])
  }
}
