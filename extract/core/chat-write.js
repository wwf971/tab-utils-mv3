// A chat that was found on a page, written as a file. The chat is kept in one neutral shape; the
// FORM it is written in is chosen by whoever reads the file, so one extract can be written again
// in another form without touching the page.
//
//   chat: { kind: 'chat', title, url, timeMs, zoneMin, messageList: [{ role, format, text, model, timeMs, timeText }] }
//   form: see FORM_DEFAULT
//
//   chatWrite(chat, form) -> { text, extension, mime }

export const FORM_LIST = [
  { id: 'heading', label: 'Markdown, a heading a message', extension: 'md' },
  { id: 'label', label: 'Markdown, a name in bold a message', extension: 'md' },
  { id: 'mdx', label: 'MDX, a component a message', extension: 'mdx' }
]

export const FORM_DEFAULT = {
  form: 'heading',
  // the head of the file
  isFrontMatter: false,
  isTitleShown: true,
  isSourceShown: true,
  // a message
  roleName: { user: 'User', assistant: 'Assistant', system: 'System', tool: 'Tool' },
  isModelShown: true,
  isTimeShown: true,
  headingLevel: 2,
  // headings inside a message go below the heading of the message
  isHeadingShifted: true,
  // lines of a text that was typed: 'hard' keeps every line break, 'keep' leaves the text as it is
  plainBreak: 'hard',
  // mdx
  componentChat: 'Chat',
  componentMessage: 'Message',
  isMathKept: true
}

export function formRead(form) {
  const source = form && typeof form === 'object' ? form : {}
  const out = { ...FORM_DEFAULT, ...source, roleName: { ...FORM_DEFAULT.roleName, ...(source.roleName ?? {}) } }
  if (!FORM_LIST.some((one) => one.id === out.form)) out.form = FORM_DEFAULT.form
  out.headingLevel = Math.max(1, Math.min(5, Math.floor(Number(out.headingLevel) || 2)))
  if (!/^[A-Z][A-Za-z0-9]*$/.test(String(out.componentChat))) out.componentChat = FORM_DEFAULT.componentChat
  if (!/^[A-Z][A-Za-z0-9]*$/.test(String(out.componentMessage))) out.componentMessage = FORM_DEFAULT.componentMessage
  return out
}

// a moment with the zone it is said in: 2026-12-28 18:08 +09
export function timeShow(timeMs, zoneMin) {
  if (!Number.isFinite(timeMs) || timeMs <= 0) return ''
  const zone = Number.isFinite(zoneMin) ? zoneMin : -new Date(timeMs).getTimezoneOffset()
  const at = new Date(timeMs + zone * 60000)
  const two = (value) => String(value).padStart(2, '0')
  const hour = Math.floor(Math.abs(zone) / 60)
  const minute = Math.abs(zone) % 60
  return `${at.getUTCFullYear()}-${two(at.getUTCMonth() + 1)}-${two(at.getUTCDate())} ${two(at.getUTCHours())}:${two(at.getUTCMinutes())} ${zone < 0 ? '-' : '+'}${two(hour)}${minute ? `:${two(minute)}` : ''}`
}

// every line of a text that is not inside a code fence, changed by a function
function outsideFence(text, change) {
  let fence = ''
  return String(text).split('\n').map((line) => {
    const found = line.match(/^\s*(`{3,}|~{3,})/)
    if (fence) {
      if (found && found[1][0] === fence[0] && found[1].length >= fence.length && /^\s*[`~]+\s*$/.test(line)) fence = ''
      return line
    }
    if (found) {
      fence = found[1]
      return line
    }
    return change(line)
  }).join('\n')
}

// the headings of a text moved so many levels down (never below the sixth)
export function headingShift(text, by) {
  if (!by) return text
  return outsideFence(text, (line) => line.replace(/^(#{1,6})(?=\s)/, (mark) => '#'.repeat(Math.min(6, mark.length + by))))
}

// the highest heading of a text (1: #), 0 when it has none
export function headingLevelTop(text) {
  let top = 0
  outsideFence(text, (line) => {
    const found = line.match(/^(#{1,6})\s/)
    if (found && (top === 0 || found[1].length < top)) top = found[1].length
    return line
  })
  return top
}

// the headings of a message put below the heading of the message: moved down just as far as its
// highest heading needs (a message whose headings are lower already is left as it is)
export function headingNest(text, levelOfMessage) {
  const top = headingLevelTop(text)
  return top > 0 && top <= levelOfMessage ? headingShift(text, levelOfMessage + 1 - top) : text
}

// A text made safe to stand in an MDX file: outside code, the characters MDX reads as its own
// ({ } <) are escaped, an address in angle brackets becomes a link, a <br> is closed.
export function mdxEscape(text, option = {}) {
  const isMathKept = option.isMathKept !== false
  const escapeProse = (prose) => prose
    .replace(/<((?:https?|mailto):[^>\s]+)>/g, '[$1]($1)')
    .replace(/<br\s*\/?>/g, '\u0000')
    .replace(/[{}<]/g, '\\$&')
    .replace(/\u0000/g, '<br />')
  return outsideFence(text, (line) => {
    // code in a line, and formulas, are left as they are
    const pattern = isMathKept ? /(`+)[\s\S]*?\1|\$\$[^$]+\$\$|\$(?!\s)[^$\n]+?(?<!\s)\$/g : /(`+)[\s\S]*?\1/g
    let out = ''
    let last = 0
    for (const found of line.matchAll(pattern)) {
      out += escapeProse(line.slice(last, found.index)) + found[0]
      last = found.index + found[0].length
    }
    return out + escapeProse(line.slice(last))
  })
}

function attributeText(value) {
  return String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/[\r\n]+/g, ' ')
}

function yamlText(value) {
  return JSON.stringify(String(value))
}

function messageBody(message, form, isMdx) {
  let text = String(message.text ?? '').replace(/\r\n?/g, '\n').trim()
  if (message.format === 'text') {
    if (form.plainBreak === 'hard') text = text.split(/\n{2,}/).map((part) => part.split('\n').map((line) => line.trimEnd()).join('\\\n')).join('\n\n')
  } else if (form.isHeadingShifted && form.form === 'heading') {
    text = headingNest(text, form.headingLevel)
  }
  return isMdx ? mdxEscape(text, { isMathKept: form.isMathKept }) : text
}

function roleNameOf(role, form) {
  const name = form.roleName[role]
  if (typeof name === 'string' && name.trim()) return name.trim()
  return role ? role[0].toUpperCase() + role.slice(1) : 'Message'
}

function messageNote(message, chat, form) {
  const partList = []
  if (form.isModelShown && message.model) partList.push(message.model)
  if (form.isTimeShown) {
    const shown = message.timeMs ? timeShow(message.timeMs, chat.zoneMin) : (message.timeText ?? '')
    if (shown) partList.push(shown)
  }
  return partList
}

export function chatWrite(chat, formInput) {
  const form = formRead(formInput)
  const kind = FORM_LIST.find((one) => one.id === form.form)
  const isMdx = form.form === 'mdx'
  const title = String(chat.title ?? '').trim()
  const url = String(chat.url ?? '').trim()
  const timeText = chat.timeMs ? timeShow(chat.timeMs, chat.zoneMin) : String(chat.timeText ?? '')
  const out = []
  if (form.isFrontMatter) {
    const lineList = ['---']
    if (title) lineList.push(`title: ${yamlText(title)}`)
    if (url) lineList.push(`source: ${yamlText(url)}`)
    if (timeText) lineList.push(`time: ${yamlText(timeText)}`)
    lineList.push(`messages: ${chat.messageList.length}`, '---')
    out.push(lineList.join('\n'))
  }
  if (form.isTitleShown && title && !isMdx) out.push(`# ${title.replace(/\n+/g, ' ')}`)
  if (form.isSourceShown && !isMdx) {
    const lineList = []
    if (url) lineList.push(`Source: <${url}>`)
    if (timeText) lineList.push(`Time: ${timeText}`)
    if (lineList.length > 0) out.push(lineList.join('\\\n'))
  }
  if (isMdx) {
    const attributeList = []
    if (form.isTitleShown && title) attributeList.push(`title="${attributeText(title)}"`)
    if (form.isSourceShown && url) attributeList.push(`url="${attributeText(url)}"`)
    if (form.isSourceShown && timeText) attributeList.push(`time="${attributeText(timeText)}"`)
    out.push(`<${form.componentChat}${attributeList.length ? ` ${attributeList.join(' ')}` : ''}>`)
  }
  chat.messageList.forEach((message, index) => {
    const body = messageBody(message, form, isMdx)
    const noteList = messageNote(message, chat, form)
    const name = roleNameOf(message.role, form)
    if (form.form === 'heading') {
      out.push(`${'#'.repeat(form.headingLevel)} ${name}${noteList.length ? ` (${noteList.join(' · ')})` : ''}`)
      if (body) out.push(body)
    } else if (form.form === 'label') {
      if (index > 0) out.push('---')
      out.push(`**${name}**${noteList.length ? ` (${noteList.join(' · ')})` : ''}`)
      if (body) out.push(body)
    } else {
      const attributeList = [`role="${attributeText(message.role)}"`]
      if (form.isModelShown && message.model) attributeList.push(`model="${attributeText(message.model)}"`)
      const shown = form.isTimeShown ? (message.timeMs ? timeShow(message.timeMs, chat.zoneMin) : (message.timeText ?? '')) : ''
      if (shown) attributeList.push(`time="${attributeText(shown)}"`)
      out.push(`<${form.componentMessage} ${attributeList.join(' ')}>`)
      if (body) out.push(body)
      out.push(`</${form.componentMessage}>`)
    }
  })
  if (isMdx) out.push(`</${form.componentChat}>`)
  return { text: `${out.join('\n\n')}\n`, extension: kind.extension, mime: isMdx ? 'text/mdx' : 'text/markdown' }
}

// a name for the file of a chat: its title, without what a file name cannot hold
export function chatFileName(chat, extension) {
  return `${fileNameClean(chat.title) || 'chat'}.${extension}`
}

// a title as a part of a file name: without what a file name cannot hold, no longer than it should be
export function fileNameClean(title) {
  return String(title ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)
}
