// Runs on a thread of its own: the shapes that take long to make. The app does not wait for them there.
import { handMesh } from './hand.js'
import { furnish, parts } from './room.js'

const MAKES = { hand: handMesh, parts, room: furnish }

onmessage = ({ data: { id, make, given } }) => postMessage({ id, made: MAKES[make](given) })
