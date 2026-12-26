// The examples page: a list of the six examples, the same keys as `pulse run`, and dragging to turn the camera.
import { ASSETS, DEMOS, Demo, loadEngine, trapOf } from './engine.js'
import { Renderer, openGpu } from './render.js'

const ORBIT_KEYS = 'Drag or <kbd>←</kbd> <kbd>→</kbd> <kbd>↑</kbd> <kbd>↓</kbd> to orbit the camera'
const INFO = {
  triangle: {
    title: 'Triangle', tag: 'One draw call',
    summary: 'A single draw with no vertex buffer. The vertex shader derives the three corners from the vertex index.',
    keys: '',
  },
  cube: {
    title: 'Rotating cube', tag: 'Mesh, camera, depth',
    summary: 'An indexed mesh, a perspective camera and a depth test. The cube turns a fixed angle per tick, so a given tick looks the same on every machine.',
    keys: '',
  },
  scene: {
    title: 'glTF scene', tag: 'GLB, texture, light',
    summary: 'A GLB file loaded by Pulse\'s own glTF reader: a node hierarchy, shared meshes, a checker texture and a directional light.',
    keys: `${ORBIT_KEYS} · <kbd>J</kbd> <kbd>L</kbd> <kbd>I</kbd> <kbd>K</kbd> to move the light`,
  },
  particles: {
    title: 'Particles', tag: 'Instanced, additive',
    summary: 'Particles simulated on the CPU in WebAssembly and drawn in one instanced, additive draw. The pointer attracts them.',
    keys: 'Point at the picture to attract them · <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> for 1k, 10k or 100k particles',
    choices: ['1k', '10k', '100k'],
  },
  crates: {
    title: 'Crates', tag: 'Rapier physics',
    summary: 'Rigid bodies simulated by Rapier, which runs as a second WebAssembly module. A ball knocks down a wall of 20 crates.',
    keys: `${ORBIT_KEYS} · <kbd>R</kbd> to throw again`,
  },
  blocks: {
    title: 'Blocks', tag: 'Voxels, first person',
    summary: 'An endless world of blocks, 160 blocks out, that grows chunk by chunk as you walk, new chunks in parallel, with pigs wandering about. Every block with an open face is one instance of a single draw; the ring and the outline are gizmos. Digging, building and the pigs make sounds, mixed in Blood and heard from where they are.',
    keys: 'Click to take the mouse (<kbd>Esc</kbd> gives it back) · mouse or arrows to look · <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> to walk · <kbd>Space</kbd> to jump · <kbd>3</kbd> to fly or land · click to dig · right click to build · <kbd>4</kbd>–<kbd>9</kbd> to choose a block · <kbd>P</kbd> to pause',
    walks: true,
  },
  lighting: {
    title: 'Lighting', tag: 'PBR, shadows, lamps',
    summary: 'Pulse\'s lit shader: metallic and rough surfaces after Cook and Torrance, a low sun whose shadow map gives soft-edged shadows, three colored lamps that circle the balls and cast their own shadows, a checkered crate whose texture the lit shader reads, and light from the sky. Roughness rises from left to right, plastic in front and gold behind; the picture is drawn in HDR and finished with bloom and the ACES curve.',
    keys: `${ORBIT_KEYS} · <kbd>J</kbd> <kbd>L</kbd> <kbd>I</kbd> <kbd>K</kbd> to turn the sun`,
  },
}

const TICK_MS = 1000 / 60
const MAX_TICKS_PER_FRAME = 5
const ORBIT_PER_TICK = 0.03
const DRAG_RADIANS_PER_PIXEL = 0.008
// How far the view turns for a pixel of mouse movement while a first-person example holds the mouse.
const LOOK_RADIANS_PER_PIXEL = 0.0025
// Sound as Blood mixes it (`pulse.SAMPLE_RATE`), and how far ahead of what plays it is queued, in seconds.
const SAMPLE_RATE = 48000
const SOUND_AHEAD = 0.1
const sound = { ctx: null, next: 0 }

const $ = (id) => document.getElementById(id)
const canvas = $('canvas')
const notice = $('notice')
const base = new URL('.', import.meta.url)
const fetchBytes = async (path) => {
  const r = await fetch(new URL(path, base))
  if (!r.ok) throw Error(`${path}: ${r.status} ${r.statusText}`)
  return new Uint8Array(await r.arrayBuffer())
}
const fetchText = async (path) => new TextDecoder().decode(await fetchBytes(path))

function show(html) {
  notice.innerHTML = html
  notice.hidden = !html
}

function escape(text) {
  return String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
}

const state = {
  engine: null, renderer: null, demo: null, name: null, paused: false,
  held: new Set(), drag: null, dragTurn: [0, 0], dragFrom: null, pointer: null, choice: 0, chosen: 0, click: 0, owed: 0, last: 0, failed: false,
}

function setPaused(paused) {
  state.paused = paused
  $('pause').textContent = paused ? 'Play' : 'Pause'
  $('pause').setAttribute('aria-pressed', String(paused))
}

function renderList() {
  $('list').replaceChildren(...DEMOS.map((name) => {
    const li = document.createElement('li')
    li.innerHTML = `<a href="#${name}" data-demo="${name}"><img src="screenshots/${name}.png" alt="" width="72" height="54">
      <span><b>${INFO[name].title}</b><small>${INFO[name].tag}</small></span></a>`
    return li
  }))
}

async function select(name) {
  if (state.name === name && state.demo) return
  if (document.pointerLockElement) document.exitPointerLock()
  history.replaceState(null, '', `#${name}`)
  for (const a of document.querySelectorAll('.list a')) {
    if (a.dataset.demo !== name) a.removeAttribute('aria-current')
    else {
      a.setAttribute('aria-current', 'page')
      // On a phone the examples are a strip that scrolls sideways: keep the chosen one in view.
      a.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }
  notice.querySelector('.fallback')?.setAttribute('src', `screenshots/${name}.png`)
  const info = INFO[name]
  $('title').textContent = info.title
  $('summary').textContent = info.summary
  $('keys').innerHTML = info.keys
  const choices = $('choices')
  choices.replaceChildren(...(info.choices ?? []).map((label, i) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = label
    b.setAttribute('aria-keyshortcuts', String(i + 1))
    b.addEventListener('click', () => choose(i + 1))
    return b
  }))
  state.demo?.close()
  state.demo = null
  state.name = name
  state.choice = state.chosen = 0
  setPaused(false)
  if (!state.engine) return
  try {
    const asset = ASSETS[name] ? await fetchBytes(ASSETS[name]) : undefined
    if (state.name !== name) return
    const demo = new Demo(state.engine, DEMOS.indexOf(name), asset)
    state.renderer.upload(demo.assets())
    // Drawn only once its shaders are compiled; the frame loop runs while this waits.
    await state.renderer.prepare(demo.frame(1, 1))
    if (state.name !== name) { demo.close(); return }
    state.demo = demo
    state.failed = false
    show('')
  } catch (err) {
    fail(err)
  }
}

function choose(n) {
  state.choice = state.chosen = n
  markChoice()
}

function markChoice() {
  ;[...$('choices').children].forEach((b, i) => b.setAttribute('aria-pressed', String(state.chosen === i + 1)))
}

function fail(err) {
  state.failed = true
  const e = state.engine ? trapOf(state.engine.pulse, err) : err
  console.error(e)
  show(`<p>The demo stopped.</p><p class="error">${escape(e.message)}</p>`)
}

function input() {
  const pull = (more, less) => (state.held.has(more) ? ORBIT_PER_TICK : 0) - (state.held.has(less) ? ORBIT_PER_TICK : 0)
  const orbit = [pull('ArrowRight', 'ArrowLeft') + state.dragTurn[0], pull('ArrowUp', 'ArrowDown') + state.dragTurn[1]]
  state.dragTurn = [0, 0]
  const key = (more, less) => (state.held.has(more) ? 1 : 0) - (state.held.has(less) ? 1 : 0)
  const click = state.click
  state.click = 0
  return {
    orbit, light: [pull('KeyL', 'KeyJ'), pull('KeyI', 'KeyK')], choice: state.choice, pointer: state.pointer, aspect: canvas.clientWidth / canvas.clientHeight || 1,
    walk: [key('KeyD', 'KeyA'), key('KeyW', 'KeyS')], jump: state.held.has('Space'), click,
  }
}

function resize() {
  const scale = Math.min(window.devicePixelRatio || 1, 2)
  const w = Math.max(1, Math.round(canvas.clientWidth * scale))
  const h = Math.max(1, Math.round(canvas.clientHeight * scale))
  if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h]
}

// FPS and CPU time per frame, averaged over half a second; the graph shows the time between the last 60 frames.
const stats = { since: 0, frames: 0, cpu: 0, gaps: [], last: 0 }
const GRAPH_MS = 50

function measure(now, cpu, draws, tick) {
  if (stats.last) stats.gaps.push(now - stats.last)
  if (stats.gaps.length > 60) stats.gaps.shift()
  stats.last = now
  stats.frames++
  stats.cpu += cpu
  $('tick').textContent = tick
  if (now - stats.since >= 500) {
    if (stats.since) {
      $('fps').textContent = Math.round(stats.frames * 1000 / (now - stats.since))
      $('cpu').textContent = `${(stats.cpu / stats.frames).toFixed(1)} ms`
      $('draws').textContent = draws
    }
    Object.assign(stats, { since: now, frames: 0, cpu: 0 })
  }
  const g = $('graph').getContext('2d'), { width: w, height: h } = g.canvas, bar = w / 60
  g.clearRect(0, 0, w, h)
  stats.gaps.forEach((ms, i) => {
    const tall = Math.min(ms / GRAPH_MS, 1) * h
    g.fillStyle = ms > 20 ? '#dc1f3a' : '#6b7385'
    g.fillRect(i * bar, h - tall, bar - 0.5, tall)
  })
  g.fillStyle = '#ffffff40'
  g.fillRect(0, h - (1000 / 60 / GRAPH_MS) * h, w, 1)
}

// A browser plays sound only once the person has done something on the page.
function unlockSound() {
  if (!sound.ctx) {
    try { sound.ctx = new AudioContext({ sampleRate: SAMPLE_RATE }) } catch { return }
  }
  if (sound.ctx.state === 'suspended') sound.ctx.resume()
}

// Queues what Blood mixed. Without sound, it still takes as much as played, so sounds end on time.
function playSound(demo, elapsedMs) {
  const ctx = sound.ctx
  if (!ctx || ctx.state !== 'running') {
    const frames = Math.min(Math.round(elapsedMs * SAMPLE_RATE / 1000), SAMPLE_RATE)
    if (frames > 0) demo.audio(frames)
    return
  }
  if (sound.next < ctx.currentTime) sound.next = ctx.currentTime + 0.02
  const frames = Math.floor((ctx.currentTime + SOUND_AHEAD - sound.next) * SAMPLE_RATE)
  if (frames <= 0) return
  const samples = demo.audio(frames)
  const buffer = ctx.createBuffer(2, frames, SAMPLE_RATE)
  const [left, right] = [buffer.getChannelData(0), buffer.getChannelData(1)]
  for (let i = 0; i < frames; i++) {
    left[i] = samples[i * 2]
    right[i] = samples[i * 2 + 1]
  }
  const source = ctx.createBufferSource()
  source.buffer = buffer
  source.connect(ctx.destination)
  source.start(sound.next)
  sound.next += frames / SAMPLE_RATE
}

function frame(now) {
  requestAnimationFrame(frame)
  const demo = state.demo
  if (!demo || state.failed) { state.last = now; return }
  try {
    const began = performance.now()
    const elapsed = now - (state.last || now)
    // Whole ticks of 1/60 s, as many as the clock is owed, so the speed does not follow the display's rate.
    state.owed = Math.min(state.owed + now - (state.last || now), TICK_MS * MAX_TICKS_PER_FRAME)
    state.last = now
    if (state.paused) state.owed = 0
    while (state.owed >= TICK_MS) {
      demo.step(input())
      state.choice = 0
      state.owed -= TICK_MS
    }
    resize()
    const picture = demo.frame(canvas.width, canvas.height)
    state.renderer.draw(picture)
    playSound(demo, elapsed)
    measure(now, performance.now() - began, picture.draws.length, demo.tick())
  } catch (err) {
    fail(err)
  }
}

function wireInput() {
  window.addEventListener('keydown', (e) => {
    unlockSound()
    if (e.target instanceof HTMLButtonElement && (e.code === 'Space' || e.code === 'Enter')) return
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const demo = state.demo
    const walks = INFO[state.name]?.walks
    if (e.code.startsWith('Arrow') || ['KeyJ', 'KeyL', 'KeyI', 'KeyK', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code) || (walks && e.code === 'Space')) {
      state.held.add(e.code)
      e.preventDefault()
    } else if (e.code === 'Space' || (walks && e.code === 'KeyP')) {
      setPaused(!state.paused)
      e.preventDefault()
    } else if (e.code === 'KeyN' && demo) {
      demo.step(input())
    } else if (e.code === 'KeyR' && demo) {
      demo.reset()
      state.choice = state.chosen
    } else if (/^Digit[1-9]$/.test(e.code)) {
      choose(Number(e.code.slice(5)))
    }
  })
  window.addEventListener('keyup', (e) => state.held.delete(e.code))
  window.addEventListener('blur', () => state.held.clear())
  $('pause').addEventListener('click', () => setPaused(!state.paused))
  $('step').addEventListener('click', () => state.demo?.step(input()))
  $('reset').addEventListener('click', () => { state.demo?.reset(); state.choice = state.chosen })

  const pointAt = (e) => {
    const r = canvas.getBoundingClientRect()
    state.pointer = [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]
  }
  // A first-person example takes the mouse on the first click (Esc gives it back): then the mouse looks around, as in
  // pulse run, and every press is a click.
  const looking = () => document.pointerLockElement === canvas
  canvas.addEventListener('pointerdown', (e) => {
    unlockSound()
    if (looking()) {
      if (e.button === 0 || e.button === 2) state.click = e.button === 0 ? 1 : 2
      return
    }
    if (INFO[state.name]?.walks && e.pointerType === 'mouse') {
      canvas.requestPointerLock()
      return
    }
    // A touch has no hover: a tap gives no pointermove, so the touch itself places the pointer.
    pointAt(e)
    state.drag = [e.clientX, e.clientY]
    state.dragFrom = [e.clientX, e.clientY, e.button]
    canvas.setPointerCapture(e.pointerId)
  })
  canvas.addEventListener('pointermove', (e) => {
    if (looking()) {
      state.dragTurn[0] += e.movementX * LOOK_RADIANS_PER_PIXEL
      state.dragTurn[1] -= e.movementY * LOOK_RADIANS_PER_PIXEL
      return
    }
    pointAt(e)
    if (!state.drag) return
    // An orbit camera turns the world under the finger; a first-person one looks the way it goes.
    const way = INFO[state.name]?.walks ? -1 : 1
    state.dragTurn[0] -= (e.clientX - state.drag[0]) * DRAG_RADIANS_PER_PIXEL * way
    state.dragTurn[1] += (e.clientY - state.drag[1]) * DRAG_RADIANS_PER_PIXEL * way
    state.drag = [e.clientX, e.clientY]
  })
  const release = () => { state.drag = null }
  canvas.addEventListener('pointerup', (e) => {
    if (looking()) return
    // A press that did not move is a click: 1 for the left button, 2 for the right.
    const from = state.dragFrom
    if (from && Math.hypot(e.clientX - from[0], e.clientY - from[1]) < 6 && (from[2] === 0 || from[2] === 2)) state.click = from[2] === 0 ? 1 : 2
    state.dragFrom = null
    release()
  })
  canvas.addEventListener('contextmenu', (e) => { if (INFO[state.name]?.walks) e.preventDefault() })
  canvas.addEventListener('pointercancel', release)
  canvas.addEventListener('pointerleave', () => { if (!state.drag) state.pointer = null })
}

async function start() {
  renderList()
  wireInput()
  const first = DEMOS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'scene'
  window.addEventListener('hashchange', () => { if (DEMOS.includes(location.hash.slice(1))) select(location.hash.slice(1)) })
  await select(first)
  const device = await openGpu().catch(() => null)
  if (!device) {
    show(`<img class="fallback" src="screenshots/${first}.png" alt="The example as the desktop build draws it">
      <p>This browser has no WebGPU, so the examples cannot run here; above is the desktop build's picture. WebGPU is in
      current Chrome, Edge and Safari, and in Firefox when turned on.</p>`)
    return
  }
  device.lost.then((info) => { if (info.reason !== 'destroyed') fail(Error(`the GPU was lost: ${info.message}`)) })
  device.addEventListener('uncapturederror', (e) => fail(Error(e.error.message)))
  try {
    state.engine = await loadEngine(fetchBytes)
    state.renderer = new Renderer(device, canvas, fetchText, state.engine)
  } catch (err) {
    fail(err)
    return
  }
  const name = state.name
  state.name = null
  await select(name)
  markChoice()
  requestAnimationFrame(frame)
}

start()
