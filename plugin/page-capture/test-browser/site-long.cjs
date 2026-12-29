// Pages that draw only the part of a long list that is on the screen, as chat sites do. What is
// scrolled away is taken out of the page, so a capture of the page as it is holds a fraction of it.
//
//   /chat      the list as ChatGPT draws it (looked at in December 2026): a box of its own scrolls,
//              the turns drawn stand in a column whose margin is the height of those before them, a
//              turn's height is guessed until it was drawn once, an answer is drawn a moment later in
//              a closed shadow root with a sheet a script made, older turns are asked of the site when
//              the reader comes near the top, and the page opens at its end
//   /rows      rows at places of their own (position: absolute), named by data-index
//   /spacers   rows between two paddings, named by nothing, in the document's own scroll
//   /plain     a long page that is all there
const http = require('node:http')

const chatPage = (count) => `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Long chat</title>
<style>
body { margin: 0; font-family: sans-serif; }
header { height: 50px; }
.thread { height: calc(100vh - 110px); overflow-y: auto; overflow-anchor: none; }
.room { display: flow-root; position: relative; }
.column { display: flex; flex-direction: column; }
.turn { padding: 4px 20px; }
.question { color: rgb(10, 20, 30); }
footer { height: 60px; }
</style></head><body>
<header>Head of the page</header>
<div class="thread"><div class="room"><div class="column"></div></div></div>
<footer><textarea placeholder="Ask"></textarea></footer>
<script>
const total = ${count}
const heightGuessed = 194, gap = 12, overscan = 300
const thread = document.querySelector('.thread'), room = document.querySelector('.room'), column = document.querySelector('.column')
// the last 30 turns are there at first; the site gives twenty older ones at a time
let first = Math.max(0, total - 30)
const heightOf = new Map()
const drawn = new Map()
let isAsking = false
const sheet = new CSSStyleSheet()
sheet.replaceSync('p { color: rgb(200, 30, 40); }')
const picture = await0()
function await0() { return URL.createObjectURL(new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><rect width="9" height="9" fill="red"/></svg>'], { type: 'image/svg+xml' })) }
const topOf = (index) => { let top = 0; for (let at = first; at < index; at += 1) top += (heightOf.get(at) ?? heightGuessed) + gap; return top }
const observer = new ResizeObserver((entryList) => {
  let isChanged = false
  for (const entry of entryList) {
    const index = Number(entry.target.dataset.at)
    // a height once known stays until the turn is whole again
    if (!entry.target.dataset.whole && heightOf.has(index)) continue
    const height = entry.target.offsetHeight
    if (height > 0 && heightOf.get(index) !== height) { heightOf.set(index, height); isChanged = true }
  }
  if (isChanged) draw()
})
function turnMake(index) {
  const item = document.createElement('div')
  item.dataset.virtualizedTurn = ''
  const inner = document.createElement('div')
  inner.dataset.turnKey = 'turn-' + index
  inner.className = 'turn'
  inner.dataset.at = index
  inner.innerHTML = '<div><div class="question">question ' + index + '.</div></div>'
  const box = inner.firstElementChild
  item.append(inner)
  setTimeout(() => {
    const host = document.createElement('dil-renderer')
    host.style.display = 'block'
    const root = host.attachShadow({ mode: 'closed' })
    root.adoptedStyleSheets = [sheet]
    let html = ''
    for (let line = 0; line < 2 + (index * 7) % 23; line += 1) html += '<p>answer ' + index + ' line ' + line + '.</p>'
    if (index % 10 === 0) html += '<img alt="picture ' + index + '" src="' + picture + '">'
    root.innerHTML = html
    inner.dataset.whole = '1'
    box.append(host)
  }, 60)
  observer.observe(inner)
  return item
}
function draw() {
  const top = thread.scrollTop - overscan, bottom = thread.scrollTop + thread.clientHeight + overscan
  let at = first, y = 0, from = -1, to = first - 1, marginTop = 0
  for (; at < total; at += 1) {
    const height = heightOf.get(at) ?? heightGuessed
    if (y + height >= top && y <= bottom) { if (from < 0) { from = at; marginTop = y } to = at }
    y += height + gap
  }
  room.style.height = y + 'px'
  room.toggleAttribute('data-virtualized-turns-below', to < total - 1)
  column.style.marginTop = marginTop + 'px'
  for (const [index, item] of drawn) if (index < from || index > to) { observer.unobserve(item.firstElementChild); item.remove(); drawn.delete(index) }
  let before = null
  for (let index = to; index >= from && from >= 0; index -= 1) {
    let item = drawn.get(index)
    if (!item) { item = turnMake(index); drawn.set(index, item) }
    if (item.nextElementSibling !== before || item.parentElement !== column) column.insertBefore(item, before)
    item.style.cssText = 'height:' + (heightOf.get(index) ?? heightGuessed) + 'px;contain:size;overflow-y:clip;margin-top:' + (index === from ? 0 : gap) + 'px'
    before = item
  }
}
let isWaiting = false
thread.addEventListener('scroll', () => {
  if (!isWaiting) { isWaiting = true; requestAnimationFrame(() => { isWaiting = false; draw() }) }
  if (thread.scrollTop < 150 && first > 0 && !isAsking) {
    isAsking = true
    fetch('/older').then(() => {
      const atBefore = thread.scrollTop - topOf(first)
      const firstBefore = first
      first = Math.max(0, first - 20)
      draw()
      thread.scrollTop = topOf(firstBefore) + atBefore
      draw()
      isAsking = false
    })
  }
})
draw()
thread.scrollTop = thread.scrollHeight
draw()
setTimeout(() => { thread.scrollTop = thread.scrollHeight }, 250)
// what the page counts of itself: the test asks whether it is as it was
const middleGet = () => { const turn = document.elementFromPoint(600, 50 + thread.clientHeight / 2)?.closest('[data-turn-key]'); return turn ? { key: turn.dataset.turnKey, top: Math.round(turn.getBoundingClientRect().top) } : null }
window.stateGet = () => ({ middle: middleGet(), drawnCount: column.children.length, scrollTop: Math.round(thread.scrollTop), scrollHeight: thread.scrollHeight, first, childCount: room.children.length, roomStyle: room.getAttribute('style'), columnClass: column.className, columnStyle: column.getAttribute('style') })
</script>
</body></html>`

const rowPage = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Long rows</title>
<style>body { margin: 0; } .box { height: 500px; overflow: auto; overflow-anchor: none; } .rows { position: relative; } .row { position: absolute; left: 0; right: 0; height: 40px; }</style></head><body>
<h1>Rows</h1><div class="box"><div class="rows"></div></div>
<script>
const total = 300, box = document.querySelector('.box'), rows = document.querySelector('.rows')
rows.style.height = total * 40 + 'px'
function draw() {
  const from = Math.max(0, Math.floor(box.scrollTop / 40) - 3), to = Math.min(total - 1, Math.ceil((box.scrollTop + box.clientHeight) / 40) + 3)
  for (const row of [...rows.children]) if (Number(row.dataset.index) < from || Number(row.dataset.index) > to) row.remove()
  for (let index = from; index <= to; index += 1) {
    if (rows.querySelector('[data-index="' + index + '"]')) continue
    const row = document.createElement('div')
    row.className = 'row'; row.dataset.index = index; row.style.transform = 'translateY(' + index * 40 + 'px)'
    row.innerHTML = '<span>row ' + index + '.</span>'
    rows.append(row)
  }
}
box.addEventListener('scroll', draw); draw()
</script></body></html>`

const spacerPage = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Long feed</title>
<style>html { overflow-anchor: none; } body { margin: 0; } .item { height: 90px; }</style></head><body>
<h1 style="height:40px;margin:0">Feed</h1><div class="feed"></div>
<script>
const total = 120, feed = document.querySelector('.feed')
const drawn = new Map()
function draw() {
  const from = Math.max(0, Math.floor((scrollY - 40) / 90) - 2), to = Math.min(total - 1, Math.ceil((scrollY + innerHeight - 40) / 90) + 2)
  for (const [index, item] of drawn) if (index < from || index > to) { item.remove(); drawn.delete(index) }
  let before = null
  for (let index = to; index >= from; index -= 1) {
    let item = drawn.get(index)
    if (!item) { item = document.createElement('article'); item.className = 'item'; item.textContent = 'entry ' + index + '.'; drawn.set(index, item) }
    if (item.nextElementSibling !== before || !item.isConnected) feed.insertBefore(item, before)
    before = item
  }
  feed.style.paddingTop = from * 90 + 'px'
  feed.style.paddingBottom = (total - 1 - to) * 90 + 'px'
}
addEventListener('scroll', () => requestAnimationFrame(draw)); draw()
</script></body></html>`

const plainPage = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Long plain page</title></head><body>
${Array.from({ length: 200 }, (_, index) => `<p>paragraph ${index}.</p>`).join('\n')}
<script>window.scrollList = []; addEventListener('scroll', () => window.scrollList.push(Math.round(scrollY)))</script>
</body></html>`

async function siteLongStart({ turnCount = 44 } = {}) {
  const server = http.createServer((request, response) => {
    const path = new URL(request.url, 'http://x').pathname
    if (path === '/older') { setTimeout(() => response.end('ok'), 120); return }
    const page = path === '/chat' ? chatPage(turnCount) : path === '/rows' ? rowPage : path === '/spacers' ? spacerPage : path === '/plain' ? plainPage : ''
    if (!page) { response.statusCode = 404; response.end('no'); return }
    response.setHeader('Content-Type', 'text/html; charset=utf-8')
    response.end(page)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { url: (path) => `http://127.0.0.1:${server.address().port}${path}`, turnCount, stop: () => server.close() }
}

module.exports = { siteLongStart }
