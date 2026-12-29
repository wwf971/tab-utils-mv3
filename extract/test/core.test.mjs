import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseHTML } from 'linkedom'

import { pageReadBuild, readFind, readInfo, readLines, readOutline, readSearch, readText, readWhole } from '../core/page-read.js'
import { markdownOf } from '../core/html-markdown.js'
import { recipeCheck, recipeFit, recipeRun, runReport } from '../core/recipe-run.js'
import { chatWrite, headingNest, headingShift, mdxEscape, timeShow } from '../core/chat-write.js'
import { verbatimCheck, wordListOf } from '../core/verbatim.js'
import { FIXTURE_SHADOW_TURN, FIXTURE_TITLE, fixtureHtml, fixtureRecipe } from './fixture.mjs'

function readOf(html) {
  return pageReadBuild(parseHTML(html).document)
}

test('the reading form numbers what is read and leaves out what is not', () => {
  const read = readOf(fixtureHtml())
  const info = readInfo(read)
  assert.equal(info.title, FIXTURE_TITLE)
  assert.ok(info.lineCount > 60 && info.lineCount < 400)
  const whole = readLines(read, 1, info.lineCount).data.text
  assert.ok(!whole.includes('neverRead'), 'a script is never read')
  assert.ok(!whole.includes('display:none'), 'a style is never read')
  assert.ok(whole.includes('data-turn-key=t1'))
  const part = readLines(read, 5, 9)
  assert.equal(part.code, 0)
  assert.equal(part.data.text.split('\n').length, 5)
  assert.equal(readLines(read, 100000).code, -3)
})

test('the whole of the reading form is one text, a line a line', () => {
  const read = readOf(fixtureHtml())
  const lineList = readWhole(read).split('\n')
  assert.equal(lineList.length, readInfo(read).lineCount)
  assert.equal(`${'12'.padStart(5)}  ${lineList[11]}`, readLines(read, 12, 12).data.text)
})

test('what a page draws in a shadow root is read where it is seen', () => {
  const read = readOf(fixtureHtml({ turnExtra: FIXTURE_SHADOW_TURN }))
  assert.equal(readInfo(read).shadowCount, 2, 'the tree, and the one inside it')
  assert.equal(read.document.querySelectorAll('template').length, 0)
  assert.equal(readFind(read, { selector: 'box-renderer[data-shadow-root=closed] h3' }).data.total, 1, 'a selector reaches into it')
  const recipe = fixtureRecipe()
  recipe.block.push({ select: '[data-w-component=bold]', as: 'strong' }, { select: '[data-w-component=divider]', as: 'divider' })
  const run = recipeRun(read, recipe)
  assert.equal(run.data.check.isPassed, true, JSON.stringify(run.data.check.itemList))
  assert.equal(run.data.chat.messageList.at(-1).text, 'The **spring tide** comes on Friday.\n\n---\n\n### Before you go\n\n- Read the notice\n- Charge the lamp\n\nTurn back at the red buoy.', 'the slot is filled, what no slot shows is not read')
})

test('outline, search, find and text name the parts of the page by line', () => {
  const read = readOf(fixtureHtml())
  const outline = readOutline(read, { depth: 5 })
  assert.equal(outline.code, 0)
  assert.ok(outline.data.text.includes('data-turn-key=t1'))
  assert.ok(!outline.data.text.includes('more of this shape'), 'two of a shape are both shown')
  const long = readOf(`<html><body><main>${[1, 2, 3, 4, 5].map((n) => `<section data-turn-key="u${n}"><p>ask ${n}</p></section><section data-turn-key="a${n}" data-model="m"><p>answer ${n}</p></section>`).join('')}</main></body></html>`)
  const folded = readOutline(long).data.text
  assert.equal(folded.split('\n').filter((line) => line.includes('data-turn-key')).length, 2, 'a shape that comes back is shown once')
  assert.equal(folded.split('\n').filter((line) => line.includes('4 more of this shape')).length, 2)

  const search = readSearch(read, { query: 'high tide' })
  assert.equal(search.code, 0)
  assert.ok(search.data.total >= 2)
  assert.ok(search.data.foundList.every((one) => one.line > 0 && one.near.toLowerCase().includes('high tide')))
  assert.equal(readSearch(read, { query: 'data-model', where: 'text' }).data.total, 0)
  assert.equal(readSearch(read, { query: 'data-model', where: 'element' }).data.total, 2)
  assert.equal(readSearch(read, { query: '(', isPattern: true }).code, -1)

  const find = readFind(read, { selector: '[data-response-body]' })
  assert.equal(find.data.total, 2)
  const text = readText(read, { line: find.data.foundList[1].line })
  assert.ok(text.data.text.startsWith('On Tuesday it is 06:25.'))
  assert.equal(readFind(read, { selector: 'p[' }).code, -1)
  // read on from an offset
  const first = readText(read, { line: find.data.foundList[0].line, max: 50 })
  assert.equal(first.data.isCut, true)
  const next = readText(read, { line: find.data.foundList[0].line, max: 50, offset: 50 })
  assert.notEqual(next.data.text, first.data.text)
})

test('markdown keeps lists, code, tables, quotes, links and emphasis', () => {
  const { document } = parseHTML(fixtureHtml())
  const recipe = fixtureRecipe()
  const text = markdownOf(document.querySelector('[data-response-body]'), { dropList: recipe.drop, blockList: recipe.block })
  assert.ok(text.includes('High tide is at **05:40**, so *dawn* works. See the [tide office](https://example.org/tides?pier=1).'))
  assert.ok(text.includes('### What to bring'))
  assert.ok(text.includes('- A lamp\n  - and spare cells\n- Gloves'))
  assert.ok(text.includes('3. Check the wind\n4. Tell someone'))
  assert.ok(text.includes('```python\ndef tide(hour):\n    return hour * 2\n```'))
  assert.ok(!text.includes('Copy code'))
  assert.ok(text.includes('Run it with `tide(5)`.'))
  assert.ok(text.includes('| Day | High |\n| --- | --- |\n| Mon | 05:40 |\n| Tue | 06:25 |'))
  assert.ok(text.includes('> Never row alone.'))
  assert.ok(text.includes('The height follows $h = a\\sin(\\omega t)$ roughly.'))
  assert.ok(!text.includes('hidden draft'))

  const plain = markdownOf(document.querySelectorAll('[data-response-body]')[1], {})
  assert.ok(plain.includes('```sh\necho "row"\necho "home"\n```'))
})

test('markdown keeps a line break and parts paragraphs', () => {
  const { document } = parseHTML('<div id="a">one<br>two<br><br>three <b> bold </b>end<p>a <code>x`y</code></p></div>')
  assert.equal(markdownOf(document.querySelector('#a')), 'one\\\ntwo\n\nthree **bold** end\n\na `` x`y ``')
})

test('a recipe is checked for its shape before it is run', () => {
  assert.deepEqual(recipeCheck(fixtureRecipe()), [])
  assert.ok(recipeCheck(null).length > 0)
  const problemList = recipeCheck({ kind: 'page', message: [{ role: 'user' }], drop: 'button', block: [{ select: 'pre', as: 'script' }], script: 'x' })
  assert.ok(problemList.some((one) => one.includes('"script" is not known')))
  assert.ok(problemList.some((one) => one.startsWith('kind is one of')))
  assert.ok(problemList.some((one) => one.includes('message[0].select')))
  assert.ok(problemList.some((one) => one.startsWith('drop is a list')))
  assert.ok(problemList.some((one) => one.includes('block[0].as')))
  const read = readOf(fixtureHtml())
  assert.equal(recipeRun(read, { kind: 'chat', message: [] }).code, -1)
  const bad = recipeRun(read, { kind: 'chat', message: [{ role: 'user', select: 'div[' }] })
  assert.equal(bad.code, -1)
  assert.ok(bad.message.includes('does not read'))
})

test('a recipe that fits finds every message and passes its check', () => {
  const read = readOf(fixtureHtml())
  const answer = recipeRun(read, fixtureRecipe())
  assert.equal(answer.code, 0)
  const { chat, check, previewList } = answer.data
  assert.equal(chat.title, FIXTURE_TITLE)
  assert.equal(chat.timeText, '2026-06-27T10:15:00+09:00')
  assert.equal(chat.timeMs, Date.parse('2026-06-27T10:15:00+09:00'))
  assert.deepEqual(chat.messageList.map((message) => message.role), ['user', 'assistant', 'user', 'assistant'])
  assert.equal(chat.messageList[0].format, 'text')
  assert.equal(chat.messageList[0].text, 'When is high tide at the pier?\nI row at dawn.')
  assert.equal(chat.messageList[1].model, 'model-5-large')
  assert.equal(chat.messageList[3].text, 'On Tuesday it is 06:25.\n\n```sh\necho "row"\necho "home"\n```')
  assert.equal(check.isPassed, true, JSON.stringify(check, null, 1))
  assert.equal(check.coverage.share, 1)
  assert.equal(check.lostCount, 0)
  assert.deepEqual(check.roleCount, { user: 2, assistant: 2 })
  assert.equal(check.blockCount.code, 1)
  assert.equal(check.blockCount.math, 1)
  assert.equal(previewList.length, 4)
  assert.ok(previewList[1].line > previewList[0].line)
  const report = runReport(answer.data)
  assert.equal(report.isPassed, true)
  assert.ok(report.checkList.every((line) => line.startsWith('ok · ')))
})

test('a run says what a weak recipe misses', () => {
  const read = readOf(fixtureHtml())
  // no drop, no block rules, the whole page as the area
  const weak = { kind: 'chat', message: [{ role: 'user', select: '[data-user-message-bubble=true]', content: 'text' }, { role: 'assistant', select: '[data-response-body]' }] }
  const { check } = recipeRun(read, weak).data
  assert.equal(check.isPassed, false)
  const byName = Object.fromEntries(check.itemList.map((item) => [item.name, item]))
  assert.equal(byName.messages.isPassed, true)
  assert.equal(byName.coverage.isPassed, false)
  assert.ok(check.uncoveredList.some((one) => one.text.includes('You said:')), 'a label outside a message is listed')
  assert.ok(check.uncoveredList.every((one) => one.line > 0))
  assert.equal(byName.words.isPassed, false)
  assert.ok(check.lostList.some((one) => one.word === 'Copy'), 'a button of a code block is shown but not written')

  // a page of another kind
  const other = readOf('<html><head><title>x</title></head><body><main><p>Nothing here</p></main></body></html>')
  const miss = recipeRun(other, fixtureRecipe()).data
  assert.equal(miss.check.isPassed, false)
  assert.equal(miss.check.itemList[0].name, 'fit')
  assert.equal(miss.check.itemList[0].isPassed, false)
  assert.equal(recipeFit(other, fixtureRecipe()).isFit, false)
  assert.ok(miss.check.noteList.some((one) => one.includes('names nothing')))
})

test('a message inside another is left out, and same-role messages can be joined', () => {
  const read = readOf(fixtureHtml())
  const nested = { ...fixtureRecipe(), message: [{ role: 'assistant', select: '[data-turn-response], [data-response-body]' }, { role: 'user', select: '[data-user-message-bubble=true]', content: 'text' }] }
  const { check } = recipeRun(read, nested).data
  assert.equal(check.itemList.find((item) => item.name === 'nested').isPassed, false)
  assert.equal(check.messageCount, 4)

  const twice = readOf(fixtureHtml({ turnExtra: '<div data-turn-response="true"><div data-response-body="true"><p>One more thing.</p></div></div>' }))
  assert.equal(recipeRun(twice, fixtureRecipe()).data.chat.messageList.length, 5)
  const joined = recipeRun(twice, { ...fixtureRecipe(), isSameRoleJoined: true }).data.chat.messageList
  assert.equal(joined.length, 4)
  assert.ok(joined[3].text.endsWith('One more thing.'))
})

test('a chat is written in the form that was chosen', () => {
  const read = readOf(fixtureHtml())
  const chat = { ...recipeRun(read, fixtureRecipe()).data.chat, url: 'https://chat.example.org/c/abc', zoneMin: 540 }
  const heading = chatWrite(chat, {})
  assert.equal(heading.extension, 'md')
  assert.ok(heading.text.startsWith(`# ${FIXTURE_TITLE}\n\nSource: <https://chat.example.org/c/abc>\\\nTime: 2026-06-27 10:15 +09\n\n## User\n\nWhen is high tide at the pier?\\\nI row at dawn.\n\n## Assistant (model-5-large)\n\n`))
  assert.ok(heading.text.includes('\n### What to bring'), 'a heading of a message that is below the heading of the message already stays')
  assert.ok(chatWrite(chat, { headingLevel: 3 }).text.includes('\n#### What to bring'), 'one that is not goes below it')

  const label = chatWrite(chat, { form: 'label', roleName: { user: 'Me', assistant: 'Bot' }, isModelShown: false, plainBreak: 'keep', isFrontMatter: true })
  assert.ok(label.text.startsWith('---\ntitle: "Tide tables for a rowing trip"\nsource: "https://chat.example.org/c/abc"\ntime: "2026-06-27 10:15 +09"\nmessages: 4\n---\n'))
  assert.ok(label.text.includes('**Me**\n\nWhen is high tide at the pier?\nI row at dawn.\n\n---\n\n**Bot**\n\n'))
  assert.ok(label.text.includes('### What to bring'))

  const mdx = chatWrite(chat, { form: 'mdx', componentMessage: 'Turn' })
  assert.equal(mdx.extension, 'mdx')
  assert.ok(mdx.text.startsWith(`<Chat title="${FIXTURE_TITLE}" url="https://chat.example.org/c/abc" time="2026-06-27 10:15 +09">\n\n<Turn role="user">\n\n`))
  assert.ok(mdx.text.includes('<Turn role="assistant" model="model-5-large">'))
  assert.ok(mdx.text.trimEnd().endsWith('</Turn>\n\n</Chat>'))
  assert.ok(mdx.text.includes('$h = a\\sin(\\omega t)$'), 'a formula is left as it is')
})

test('mdx escaping leaves code alone', () => {
  assert.equal(mdxEscape('a {b} <c> `{d}` <https://e.org/x> 1 < 2'), 'a \\{b\\} \\<c> `{d}` [https://e.org/x](https://e.org/x) 1 \\< 2')
  assert.equal(mdxEscape('```js\nconst a = {}\n```\n{x}'), '```js\nconst a = {}\n```\n\\{x\\}')
  assert.equal(mdxEscape('| a<br>b |'), '| a<br />b |')
  assert.equal(mdxEscape('$x_{1}$ and {y}'), '$x_{1}$ and \\{y\\}')
  assert.equal(mdxEscape('$x_{1}$', { isMathKept: false }), '$x_\\{1\\}$')
  assert.equal(headingShift('# a\n```\n# not\n```\n###### b', 2), '### a\n```\n# not\n```\n###### b')
  assert.equal(headingNest('# a\n## b', 2), '### a\n#### b')
  assert.equal(headingNest('### a', 2), '### a')
  assert.equal(headingNest('no heading', 2), 'no heading')
})

test('a moment is shown with its zone', () => {
  const at = Date.UTC(2026, 11, 28, 9, 8)
  assert.equal(timeShow(at, 540), '2026-12-28 18:08 +09')
  assert.equal(timeShow(at, -330), '2026-12-28 03:38 -05:30')
  assert.equal(timeShow(0, 540), '')
})

test('a written text is compared with the page word by word', () => {
  assert.deepEqual(wordListOf('High tide: 05:40 — 満潮は朝です。'), ['High', 'tide', '05', '40', '満潮は朝です'])
  const sourcePartList = ['High tide is at ', '05:40', ', so ', 'dawn', ' works.', 'What to bring']
  const same = verbatimCheck({ sourcePartList, written: 'High tide is at **05:40**, so *dawn* works.\n\n### What to bring' })
  assert.equal(same.isSame, true)
  const changed = verbatimCheck({ sourcePartList, written: 'High tide is at 05:40, so sunrise works.\n\n1. [What to bring](https://example.org/bring)' })
  assert.equal(changed.lost.lostCount, 1)
  assert.equal(changed.lost.lostList[0].word, 'dawn')
  assert.ok(changed.lost.lostList[0].near.includes('[dawn]'))
  assert.equal(changed.added.lostCount, 1, 'a link address and a list number are not words that were added')
  assert.equal(changed.added.lostList[0].word, 'sunrise')
})
