// Draws the room and the books with WebGL. It knows nothing of the library: only shapes, pictures and light.
import { canvasOf, grainOf } from './art.js'
import { lightView, modelAt, multiply, perspective, viewFrom, aroundY, STILL } from './math.js'
import { bookMesh } from './book.js'
import { BOOKS, BOOK_SHADOWS, GLASS, GLOWS, HAND, ROOM, ROOM_SHADOWS, shadowLooks } from './shaders.js'

/** Numbers for each book and for each thing that shines, in the order the shaders take them. */
export const EACH = 21
export const EACH_GLOW = 10
const SPINE = [512, 96]
const COVER = [256, 384]
const PLATE = [480, 72]
const PICTURE = [512, 512]

/** Room for `most` pictures of one size, given out by name. When it is full, the one unused for longest goes. */
class Shelf {
  constructor(gl, [width, height], most) {
    Object.assign(this, { gl, width, height, most, layers: new Map() })
    // Smaller and smaller ones of a picture, for when it is seen from further away.
    this.smaller = [1, 2, 3, 4, 5].map((i) => canvasOf(Math.max(1, width >> i), Math.max(1, height >> i)))
    this.texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texture)
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, this.smaller.length + 1, gl.SRGB8_ALPHA8, width, height, most)
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    const sharp = gl.getExtension('EXT_texture_filter_anisotropic')
    if (sharp) gl.texParameterf(gl.TEXTURE_2D_ARRAY, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 4)
  }
  /** Where the picture `name` is, or -1. `now`: it is in use at this time. */
  at(name, now) {
    const kept = this.layers.get(name)
    if (!kept) return -1
    if (now) kept.used = now
    return kept.layer
  }
  /** Keep a picture. False if all the room is taken by ones that are in use now. */
  put(name, picture, now) {
    const { gl } = this
    let layer = this.layers.get(name)?.layer ?? this.layers.size
    if (layer >= this.most) {
      let oldest = null
      for (const [other, kept] of this.layers) if (!oldest || kept.used < oldest.used) oldest = { other, ...kept }
      if (oldest.used >= now) return false
      this.layers.delete(oldest.other)
      layer = oldest.layer
    }
    this.layers.set(name, { layer, used: now })
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texture)
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, this.width, this.height, 1, gl.RGBA, gl.UNSIGNED_BYTE, picture)
    this.smaller.forEach((canvas, i) => {
      const { width, height } = canvas
      canvas.getContext('2d').drawImage(this.smaller[i - 1] ?? picture, 0, 0, width, height)
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, i + 1, 0, 0, layer, width, height, 1, gl.RGBA, gl.UNSIGNED_BYTE, canvas)
    })
    return true
  }
  drop(name) {
    // Its layer stays its own, as the oldest one there is.
    const kept = this.layers.get(name)
    if (!kept) return
    this.layers.delete(name)
    this.layers.set(Symbol('empty'), { layer: kept.layer, used: -1 })
  }
  free() {
    this.gl.deleteTexture(this.texture)
  }
}

/** `drawn`: the pictures on the walls, in the order of PICTURE in room.js. `parts`: what moves there, from room.js too. */
export function createStage(canvas, { mobile, drawn, parts }) {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' })
  if (!gl) throw new Error('There is no WebGL 2 here')

  // ---- Programs. They are all begun before any is waited for: the card can prepare them side by side.
  const looks = shadowLooks(mobile)
  function program({ corner, dot }) {
    const made = gl.createProgram()
    for (const [kind, source] of [[gl.VERTEX_SHADER, corner], [gl.FRAGMENT_SHADER, dot]]) {
      const shader = gl.createShader(kind)
      gl.shaderSource(shader, source.replace('precision highp float;\n', `precision highp float;\n${looks}`))
      gl.compileShader(shader)
      gl.attachShader(made, shader)
    }
    gl.linkProgram(made)
    const places = new Map()
    const at = (name) => (places.has(name) ? places : places.set(name, gl.getUniformLocation(made, name))).get(name)
    return { made, at }
  }
  const [books, bookShadows, room, roomShadows, hand, glass, glows] = [BOOKS, BOOK_SHADOWS, ROOM, ROOM_SHADOWS, HAND, GLASS, GLOWS].map(program)
  for (const { made } of [books, bookShadows, room, roomShadows, hand, glass, glows])
    if (!gl.getProgramParameter(made, gl.LINK_STATUS) && !gl.isContextLost()) {
      const why = gl.getAttachedShaders(made).map((s) => gl.getShaderInfoLog(s)).join('\n')
      throw new Error(`The 3D view could not be prepared: ${gl.getProgramInfoLog(made)} ${why}`)
    }

  // ---- Shapes
  /** Something to draw: buffers, each with how many numbers go to each input of the shader. */
  function shape(...from) {
    const vao = gl.createVertexArray()
    gl.bindVertexArray(vao)
    const buffers = from.map(({ data, sizes, first = 0, each = 0 }) => {
      const buffer = gl.createBuffer()
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      if (data) gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
      const stride = sizes.reduce((a, b) => a + b) * 4
      let offset = 0
      sizes.forEach((size, i) => {
        gl.enableVertexAttribArray(first + i)
        gl.vertexAttribPointer(first + i, size, gl.FLOAT, false, stride, offset)
        gl.vertexAttribDivisor(first + i, each)
        offset += size * 4
      })
      return buffer
    })
    gl.bindVertexArray(null)
    const { data, sizes } = from[0]
    const long = sizes.reduce((a, b) => a + b)
    return {
      vao, buffers, corners: data ? data.length / long : 0,
      fill(data, usage = gl.STATIC_DRAW, n = 0) {
        gl.bindBuffer(gl.ARRAY_BUFFER, buffers[n])
        gl.bufferData(gl.ARRAY_BUFFER, data, usage)
        if (!n) this.corners = data.length / long
      },
    }
  }
  const ROOM_SIZES = [3, 3, 2, 4, 1]
  const mesh = bookMesh()
  const bookShape = shape({ data: mesh.data, sizes: [3, 3, 3, 4] }, { sizes: [4, 4, 4, 4, 4, 1], first: 4, each: 1 })
  const roomShape = shape({ sizes: ROOM_SIZES })
  const sheetShape = shape({ sizes: ROOM_SIZES })
  const glassShape = shape({ sizes: [3, 3, 2, 3, 1] })
  const glowShape = shape({ data: new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), sizes: [2] }, { sizes: [3, 4, 3], first: 1, each: 1 })
  const partShapes = new Map(Object.entries(parts).map(([name, data]) => [name, shape({ data, sizes: ROOM_SIZES })]))
  let handShape = null

  // ---- Pictures
  const sharpen = (most) => {
    const sharp = gl.getExtension('EXT_texture_filter_anisotropic')
    if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, most)
  }
  function picture(source, { repeat = false, plain = false } = {}) {
    const texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    const edge = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, edge)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, edge)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    sharpen(8)
    fill(texture, source, plain)
    return texture
  }
  function fill(texture, source, plain = false) {
    gl.bindTexture(gl.TEXTURE_2D, texture)
    if (source.data) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, source.width, source.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, source.data)
    else gl.texImage2D(gl.TEXTURE_2D, 0, plain ? gl.RGBA8 : gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, source)
    gl.generateMipmap(gl.TEXTURE_2D)
  }
  const blank = { width: 1, height: 1, data: new Uint8Array([225, 218, 200, 255]) }
  const wood = picture(grainOf(256, 512), { repeat: true, plain: true })
  const cover = picture(blank)
  const page = picture(blank)
  const spines = new Shelf(gl, SPINE, mobile ? 128 : 256)
  const covers = new Shelf(gl, COVER, mobile ? 56 : 112)
  const pictures = new Shelf(gl, PICTURE, drawn.length)
  drawn.forEach((p, i) => pictures.put(i, p, i))
  let plates = null

  // ---- Shadows: how far each light sees
  const SHADOW = mobile ? 1536 : 2048
  function shadowMap(size) {
    const texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, size, size)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    const frame = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texture, 0)
    gl.drawBuffers([gl.NONE])
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    return { texture, frame, size, view: null }
  }
  const keyShadow = shadowMap(SHADOW)
  const fireShadow = shadowMap(1024)
  let keyFor = ''
  /** Whether some of a piece of the room can be in a picture. */
  function inSight(view, { from, to }) {
    const out = [0, 0, 0, 0, 0]
    for (let i = 0; i < 8; i++) {
      const [x, y, z] = [i & 1 ? to[0] : from[0], i & 2 ? to[1] : from[1], i & 4 ? to[2] : from[2]]
      const [u, v, , w] = [0, 1, 2, 3].map((n) => view[n] * x + view[4 + n] * y + view[8 + n] * z + view[12 + n])
      ;[u < -w, u > w, v < -w, v > w, w < 0].forEach((is, n) => is && out[n]++)
    }
    return !out.includes(8)
  }
  function drawRoom(view) {
    const { pieces } = furnished
    for (let i = 0; i < pieces.length; i++) {
      if (!inSight(view, pieces[i])) continue
      const { first } = pieces[i]
      let { corners } = pieces[i]
      while (i + 1 < pieces.length && inSight(view, pieces[i + 1])) corners += pieces[++i].corners
      gl.drawArrays(gl.TRIANGLES, first, corners)
    }
  }
  function castFrom(map, view, count, past = false) {
    map.view = view
    gl.bindFramebuffer(gl.FRAMEBUFFER, map.frame)
    gl.viewport(0, 0, map.size, map.size)
    gl.clear(gl.DEPTH_BUFFER_BIT)
    gl.enable(gl.POLYGON_OFFSET_FILL)
    gl.polygonOffset(2, 6)
    if (past) gl.enable(gl.CULL_FACE)
    gl.useProgram(roomShadows.made)
    gl.uniformMatrix4fv(roomShadows.at('u_view'), false, view)
    gl.bindVertexArray(roomShape.vao)
    drawRoom(view)
    gl.disable(gl.CULL_FACE)
    if (count) {
      gl.useProgram(bookShadows.made)
      gl.uniformMatrix4fv(bookShadows.at('u_view'), false, view)
      gl.bindVertexArray(bookShape.vao)
      gl.drawArraysInstanced(gl.TRIANGLES, 0, bookShape.corners, count)
    }
    gl.disable(gl.POLYGON_OFFSET_FILL)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  }

  let furnished = null
  function use(p, name, unit, kind, texture) {
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(kind, texture)
    gl.uniform1i(p.at(name), unit)
    gl.activeTexture(gl.TEXTURE0 + 7) // where pictures are changed without disturbing the others
  }
  /** What every program with light needs. */
  function begin(p, { camera, eye, look, mood, time, dim, panes }) {
    gl.useProgram(p.made)
    gl.uniformMatrix4fv(p.at('u_view'), false, camera)
    gl.uniform3fv(p.at('u_eye'), eye)
    gl.uniform1f(p.at('u_time'), time)
    gl.uniform1f(p.at('u_dim'), dim)
    if (p === glows) return
    const { from, to, high, deep } = furnished.box
    gl.uniform4f(p.at('u_box'), from, to, high, deep)
    for (const name of ['sky', 'ground', 'sunFrom', 'sun']) gl.uniform3fv(p.at(`u_${name}`), look[name])
    for (const name of ['lampAt', 'lamp', 'fireAt', 'fire', 'shelf', 'pane']) gl.uniform3fv(p.at(`u_${name}`), mood[name])
    gl.uniform2f(p.at('u_south'), furnished.south.first, furnished.south.step)
    gl.uniform4fv(p.at('u_panesAt'), panes)
    gl.uniform1f(p.at('u_sunny'), look.sunny ? 1 : 0)
    gl.uniform2f(p.at('u_window'), canvas.width, canvas.height)
    gl.uniformMatrix4fv(p.at('u_keyView'), false, keyShadow.view)
    gl.uniformMatrix4fv(p.at('u_fireView'), false, fireShadow.view)
    use(p, 'u_keyShadow', 0, gl.TEXTURE_2D, keyShadow.texture)
    use(p, 'u_fireShadow', 1, gl.TEXTURE_2D, fireShadow.texture)
  }
  const still = modelAt([0, 0, 0], STILL)

  return {
    gl,
    spines,
    covers,
    SPINE,
    COVER,
    PLATE,
    resize(width, height) {
      if (canvas.width === width && canvas.height === height) return
      canvas.width = width
      canvas.height = height
    },
    /** The room, from room.js, and a picture for each plate in it. */
    setRoom(next, names) {
      furnished = next
      roomShape.fill(next.mesh)
      glassShape.fill(next.glass)
      plates?.free()
      plates = new Shelf(gl, PLATE, Math.max(1, names.length))
      names.forEach((p, i) => plates.put(i, p, i))
      keyFor = ''
      fireShadow.view = null
    },
    /** The cover and the first page of the book in the hand. */
    setHeld(front, first) {
      if (front) fill(cover, front)
      if (first) fill(page, first)
    },
    /** The shape of a hand, from hand.js. */
    setHand({ data }) {
      handShape = shape({ data, sizes: [3, 3, 4, 2] })
    },
    /**
     * `list`: EACH numbers for every book in sight, or null if they are as before. `moved`: books moved, so the shadows have
     * to be drawn again. `sheets`: pages in the air, { data, model }. `things`: [{ name, model }], the parts that move.
     * `hands`: [{ bones, model, flip }]. `shining`: EACH_GLOW numbers for everything that only shines.
     */
    draw(scene) {
      if (gl.isContextLost() || !furnished) return
      const { list, count, shown, moved, look, mood, sheets, things, hands, shining, eye } = scene
      if (list) bookShape.fill(list.subarray(0, count * EACH), gl.DYNAMIC_DRAW, 1)

      gl.enable(gl.DEPTH_TEST)
      gl.depthMask(true)
      const along = Math.round(eye[0])
      const kind = look.sunny ? `sun${along}` : `lamp${mood.lampAt}`
      if (moved || keyFor !== kind) {
        keyFor = kind
        const { deep } = furnished.box
        // The sun shines past the wall it comes through, which looks the other way. The lamp shines past its shade.
        const view = look.sunny
          ? lightView(look.sunFrom, [along, 1, deep / 2 - 0.6], 5.5, 2.6, deep / 2 + 0.55)
          : multiply(perspective(2.5, 1, 0.24, 14), viewFrom(mood.lampAt, STILL))
        castFrom(keyShadow, view, count, look.sunny)
      }
      if (!fireShadow.view) {
        const [x, y, z] = mood.fireAt
        castFrom(fireShadow, multiply(perspective(2.7, 1, 0.1, 12), viewFrom([x, y, z], aroundY(Math.PI))), 0)
      }

      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.clearColor(0, 0, 0, 1)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      // The windows nearest to the eye give the light.
      const near = [...furnished.panes].sort((a, b) => Math.abs(a.x - eye[0]) - Math.abs(b.x - eye[0])).slice(0, 3)
      const panes = new Float32Array(12)
      near.forEach((p, i) => panes.set([p.x, p.z, p.normal[0], p.normal[2]], i * 4))
      const view = { ...scene, panes }

      // First only how far away the room is: what is hidden behind something need not be coloured.
      gl.colorMask(false, false, false, false)
      gl.enable(gl.POLYGON_OFFSET_FILL)
      gl.polygonOffset(1, 2)
      gl.useProgram(roomShadows.made)
      gl.uniformMatrix4fv(roomShadows.at('u_view'), false, scene.camera)
      gl.bindVertexArray(roomShape.vao)
      drawRoom(scene.camera)
      gl.disable(gl.POLYGON_OFFSET_FILL)
      gl.colorMask(true, true, true, true)

      begin(books, view)
      gl.uniform3fv(books.at('u_accent'), look.accent)
      use(books, 'u_spines', 2, gl.TEXTURE_2D_ARRAY, spines.texture)
      use(books, 'u_covers', 3, gl.TEXTURE_2D_ARRAY, covers.texture)
      use(books, 'u_cover', 4, gl.TEXTURE_2D, cover)
      use(books, 'u_page', 5, gl.TEXTURE_2D, page)
      gl.bindVertexArray(bookShape.vao)
      gl.drawArraysInstanced(gl.TRIANGLES, 0, bookShape.corners, shown)

      if (hands.length && handShape) {
        begin(hand, view)
        gl.uniform3fv(hand.at('u_skin'), look.skin)
        gl.uniform3fv(hand.at('u_wool'), look.wool)
        gl.bindVertexArray(handShape.vao)
        for (const { bones, model, flip } of hands) {
          gl.uniformMatrix4fv(hand.at('u_bones'), false, bones)
          gl.uniformMatrix4fv(hand.at('u_model'), false, model)
          gl.uniform1f(hand.at('u_flip'), flip)
          gl.drawArrays(gl.TRIANGLES, 0, handShape.corners)
        }
      }

      begin(room, view)
      gl.uniform3fv(room.at('u_woodDark'), look.woodDark)
      gl.uniform3fv(room.at('u_woodLight'), look.woodLight)
      gl.uniform3fv(room.at('u_wall'), look.wall)
      gl.uniform4fv(room.at('u_on'), mood.on)
      gl.uniform4fv(room.at('u_blobs'), Float32Array.from({ length: 40 }, (_, i) => furnished.blobs[i >> 2]?.[i % 4] ?? 0))
      use(room, 'u_wood', 2, gl.TEXTURE_2D, wood)
      if (plates) use(room, 'u_plates', 3, gl.TEXTURE_2D_ARRAY, plates.texture)
      use(room, 'u_pictures', 4, gl.TEXTURE_2D_ARRAY, pictures.texture)
      const piece = ({ vao, corners }, model, free = 0) => {
        gl.uniformMatrix4fv(room.at('u_model'), false, model)
        gl.uniform1f(room.at('u_free'), free)
        gl.bindVertexArray(vao)
        if (vao === roomShape.vao) drawRoom(scene.camera)
        else gl.drawArrays(gl.TRIANGLES, 0, corners)
      }
      piece(roomShape, still)
      for (const { name, model } of things) piece(partShapes.get(name), model)
      if (sheets?.data.length) {
        sheetShape.fill(sheets.data, gl.DYNAMIC_DRAW)
        piece(sheetShape, sheets.model, 1)
      }

      begin(glass, view)
      for (const name of ['high', 'low', 'land']) gl.uniform3fv(glass.at(`u_${name}`), look[name])
      gl.uniform4f(glass.at('u_weather'), look.rain, look.snow, look.evening ? 1 : 0, mood.flash)
      gl.bindVertexArray(glassShape.vao)
      gl.drawArrays(gl.TRIANGLES, 0, glassShape.corners)

      if (shining.length) {
        begin(glows, view)
        glowShape.fill(shining, gl.DYNAMIC_DRAW, 1)
        gl.enable(gl.BLEND)
        gl.blendFunc(gl.ONE, gl.ONE)
        gl.depthMask(false)
        gl.bindVertexArray(glowShape.vao)
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, shining.length / EACH_GLOW)
        gl.disable(gl.BLEND)
        gl.depthMask(true)
      }
      gl.bindVertexArray(null)
    },
  }
}
