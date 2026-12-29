// What reads a line of text in a language. What the network has learned of each is Tesseract's, and is in trained/: it is
// loaded when the language is needed.

import { partsIn } from '../read/bytes.js'
import { readModel } from './model.js'
import { readerOf } from './network.js'

const TRAINED = {
  eng: () => import('./trained/eng.js'),
  fra: () => import('./trained/fra.js'),
  deu: () => import('./trained/deu.js'),
  spa: () => import('./trained/spa.js'),
  ita: () => import('./trained/ita.js'),
  por: () => import('./trained/por.js'),
  nld: () => import('./trained/nld.js'),
  pol: () => import('./trained/pol.js'),
  ron: () => import('./trained/ron.js'),
  rus: () => import('./trained/rus.js'),
  ukr: () => import('./trained/ukr.js'),
}

/** The last ones used: a book in two languages goes from one to the other. */
const ready = new Map()
/** What reads a line in a language: { read, height } for scan.js. */
export async function readerIn(name) {
  if (!ready.has(name)) {
    const [network, characters, codes] = partsIn(await TRAINED[name]())
    const model = readModel({ network, characters, codes })
    ready.set(name, { name, read: readerOf(model), height: model.height })
    if (ready.size > 3) ready.delete(ready.keys().next().value)
  }
  return ready.get(name)
}
