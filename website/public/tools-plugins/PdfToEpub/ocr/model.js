// Reads the files Tesseract is trained into (`eng.traineddata` and so on, from tesseract-ocr/tessdata_fast): the network
// that reads a line of text, and which character each of its answers stands for. The network itself is in network.js.

class Reader {
  constructor(bytes) {
    this.bytes = bytes
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    this.at = 0
  }
  byte() {
    return this.view.getUint8(this.at++)
  }
  int() {
    this.at += 4
    return this.view.getInt32(this.at - 4, true)
  }
  double() {
    this.at += 8
    return this.view.getFloat64(this.at - 8, true)
  }
  text() {
    const length = this.int()
    this.at += length
    return new TextDecoder().decode(this.bytes.subarray(this.at - length, this.at))
  }
}

const WHOLE = 1 // the weights are whole numbers from -127 to 127
const CURRENT = 128 // the way of writing them since Tesseract 4

/** One table of weights: `rows` answers from `columns` inputs, the last of which is the bias. */
function readWeights(r) {
  const mode = r.byte()
  if (!(mode & CURRENT) || !(mode & WHOLE)) throw new Error('Only the “fast” files of Tesseract’s can be read')
  const rows = r.int()
  const columns = r.int()
  r.byte()
  const weights = new Int8Array(r.bytes.slice(r.at, r.at + rows * columns).buffer)
  r.at += rows * columns
  // Written for sums that were divided by 127 first, which is done here once and for all.
  const scales = Float64Array.from({ length: r.int() }, () => r.double() / 127)
  return { rows, columns, weights, scales }
}

const LAYER_RATES = 64

function readLayer(r) {
  if (r.byte() !== 0) throw new Error('This file of Tesseract’s is too old')
  const type = r.text()
  r.at += 2 // how it was trained
  const flags = r.int()
  const inputs = r.int()
  const outputs = r.int()
  r.int() // how many weights
  r.text() // its name
  const layer = { type, inputs, outputs }
  switch (type) {
    case 'Series':
    case 'Parallel':
    case 'RTLReversed':
    case 'TTBReversed':
    case 'XYTranspose':
      layer.inside = Array.from({ length: r.int() }, () => readLayer(r))
      if (flags & LAYER_RATES) {
        const rates = r.int()
        r.at += 4 * rates
      }
      return layer
    case 'Input':
      r.int() // one line at a time
      layer.height = r.int()
      r.at += 12
      return layer
    case 'Convolve':
      layer.halfX = r.int()
      layer.halfY = r.int()
      return layer
    case 'Maxpool':
    case 'Reconfig':
      layer.scaleX = r.int()
      layer.scaleY = r.int()
      return layer
    case 'LSTM':
    case 'SummLSTM':
      if (r.int() !== inputs + outputs) throw new Error('This network is of a kind that is not known here')
      layer.gates = Array.from({ length: 4 }, () => readWeights(r)) // the input, and the gates in, forget and out
      return layer
    case 'Tanh':
    case 'Relu':
    case 'Logistic':
    case 'Linear':
    case 'Softmax':
      layer.weights = readWeights(r)
      return layer
    default:
      throw new Error(`This network has a layer that is not known here: ${type}`)
  }
}

/** The characters, one to a line, each with much about it that is not needed. The first is the space, called NULL. */
function readCharacters(bytes) {
  const [count, ...lines] = new TextDecoder().decode(bytes).split('\n')
  return lines.slice(0, Number(count)).map((line) => {
    const name = line.split(' ')[0]
    if (name === 'NULL') return ' '
    return name === 'Joined' || name.startsWith('|Broken') ? '' : name
  })
}

/**
 * The network does not answer with characters but with codes: one for each in most scripts, a few in a row for one of the
 * thousands in Chinese. Gives back which character each row of codes is, under the codes joined with commas.
 */
function readCodes(bytes, characters, nothing) {
  const r = new Reader(bytes)
  const byCode = new Map()
  let longest = 1
  const count = r.int()
  for (let i = 0; i < count; i++) {
    r.byte()
    const codes = Array.from({ length: r.int() }, () => r.int())
    if (!characters[i] || codes.includes(nothing)) continue
    const key = codes.join()
    if (!byCode.has(key)) byCode.set(key, characters[i])
    longest = Math.max(longest, codes.length)
  }
  return { byCode, longest }
}

/** What `partsOf` gave back, ready to be used by network.js. */
export function readModel(parts) {
  const r = new Reader(parts.network)
  const network = readLayer(r)
  r.text() // the network in words
  r.at += 12 // how long it was trained
  const nothing = r.int()
  const height = network.inside.find((l) => l.type === 'Input')?.height
  if (!height) throw new Error('This network does not say how high a line is')
  return { network, height, nothing, ...readCodes(parts.codes, readCharacters(parts.characters), nothing) }
}
