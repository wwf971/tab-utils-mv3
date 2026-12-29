// The bundle given to the page's own world (MAIN) in every frame: the engine's hooks, which let it
// scroll through a page so pictures loaded on scroll are there, and note the fonts a script makes.
// It is the engine's file as it is; a page is given it once.

import 'single-file-core/single-file-hooks-frames.js'
import { FLAG_HOOKS } from './content-protocol'

const scope = globalThis as unknown as Record<string, unknown>
scope[FLAG_HOOKS] = true
