// A page can draw a part of itself in a SHADOW ROOT: a tree of its own hung on an element (its
// host), which the browser shows in the place of what the element holds. ChatGPT draws its answers
// so since December 2026. A page kept as one file has such a tree as
//
//   <host> <template shadowrootmode="open|closed"> … </template>  what the element itself holds </host>
//
// and a document that is only parsed (DOMParser) leaves the template as it is written: its inside is
// no part of the document, no selector finds it, no word of it is read. shadowFlatten puts each such
// tree where the browser shows it, so a page is read as it is seen:
//
//   - the tree becomes the content of its host, which is marked data-shadow-root=open|closed
//   - a <slot> gives its place to what the host holds for it (its own content when there is nothing)
//   - what the host holds and no slot shows is not seen on the page: it stays, marked hidden
//
// The document handed in is changed: it is one that was parsed to be read, never the page shown.

const NODE_ELEMENT = 1
const NODE_TEXT = 3
const TEMPLATE_SELECT = 'template[shadowrootmode], template[shadowroot]'

const nodeListOf = (node) => Array.from(node?.childNodes ?? [])

const tagOf = (node) => String(node?.localName ?? '').toLowerCase()

// the elements under a node, without going into a template (what is in one belongs to another tree)
function elementListOutside(root, tag) {
  const found = []
  const walk = (node) => {
    for (const child of nodeListOf(node)) {
      if (child.nodeType !== NODE_ELEMENT) continue
      if (tagOf(child) === tag) found.push(child)
      if (tagOf(child) !== 'template') walk(child)
    }
  }
  walk(root)
  return found
}

function shadowPlace(document, template) {
  const host = template.parentNode
  if (!host || host.nodeType !== NODE_ELEMENT) return null
  // a browser keeps the inside of a template in its content; a library may leave it as its children
  const inside = template.content && nodeListOf(template.content).length > 0 ? template.content : template
  const mode = String(template.getAttribute('shadowrootmode') ?? template.getAttribute('shadowroot') ?? '') || 'open'
  const treeList = nodeListOf(inside)
  const heldList = nodeListOf(host).filter((node) => node !== template)
  template.remove()
  const tree = document.createElement('div')
  for (const node of treeList) tree.appendChild(node)

  const slotNameOf = (node) => (node.nodeType === NODE_ELEMENT ? String(node.getAttribute('slot') ?? '') : '')
  const shownSet = new Set()
  for (const slot of elementListOutside(tree, 'slot')) {
    const name = String(slot.getAttribute('name') ?? '')
    const givenList = heldList.filter((node) => !shownSet.has(node) && (node.nodeType === NODE_ELEMENT || node.nodeType === NODE_TEXT) && slotNameOf(node) === name)
    const isGiven = givenList.some((node) => node.nodeType === NODE_ELEMENT || String(node.nodeValue ?? node.textContent ?? '').trim())
    if (isGiven) for (const node of givenList) shownSet.add(node)
    for (const node of isGiven ? givenList : nodeListOf(slot)) slot.parentNode.insertBefore(node, slot)
    slot.remove()
  }
  for (const node of heldList) {
    if (shownSet.has(node)) continue
    if (node.nodeType === NODE_ELEMENT) node.setAttribute('hidden', '')
    else node.remove?.()
  }
  for (const node of nodeListOf(tree)) host.appendChild(node)
  host.setAttribute('data-shadow-root', mode)
  return host
}

// -> how many shadow roots were put in their place
export function shadowFlatten(document) {
  let count = 0
  // a tree can hold hosts of its own: they are found once it stands in the document
  const flatten = (root) => {
    const templateList = elementListOutside(root, 'template').filter((template) => template.matches(TEMPLATE_SELECT))
    for (const template of templateList) {
      const host = shadowPlace(document, template)
      if (!host) continue
      count += 1
      flatten(host)
    }
  }
  if (document?.documentElement) flatten(document.documentElement)
  return count
}
