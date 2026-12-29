// Whether a written text holds the words of a page, and only those. A recipe copies, an assistant
// may retype: either way the words are compared, so nothing is taken on trust.
//
// A word here is a run of letters and digits (in any script: a run of Chinese or Japanese between
// two marks is one word). The words of one side are looked for, in order, in the other side taken
// as one long text; a word found only earlier than expected has MOVED, one found nowhere is LOST.

const WORD = /[\p{L}\p{N}]+/gu

export function wordListOf(text) {
  return String(text ?? '').match(WORD) ?? []
}

// the words of several pieces of text, each piece on its own (never glued to the next)
export function wordListOfParts(partList) {
  const out = []
  for (const part of partList ?? []) out.push(...wordListOf(part))
  return out
}

// markdown without the marks that sit inside words (emphasis, code ticks, escapes), so that a word
// written half in bold is still one word
export function markdownBare(markdown) {
  return String(markdown ?? '').replace(/[*`~\\]/g, '')
}

// markdown without what it adds to the words it holds: link addresses, the language after a fence,
// the numbers of a numbered list, front matter. What is left is what was copied.
export function markdownWordsOnly(markdown) {
  let text = String(markdown ?? '')
  text = text.replace(/^---\n[\s\S]*?\n---\n/, '')
  text = text.replace(/^(\s*)(`{3,}|~{3,})[^\n`]*$/gm, '$1$2')
  text = text.replace(/!?\[([^\]]*)\]\([^)\s]*(?:\s+"[^"]*")?\)/g, '$1')
  text = text.replace(/<((?:https?|mailto):[^>\s]+)>/g, '$1')
  text = text.replace(/^(\s*(?:>\s*)*)\d+[.)]\s/gm, '$1')
  text = text.replace(/<br\s*\/?>/g, ' ')
  return markdownBare(text)
}

// The words of wordList looked for in haystack, in order.
//   -> { wordCount, charCount, lostCount, lostCharCount, movedCount, lostList: [{ word, at, near }] }
// near: the words around a lost one, to find it by.
export function wordsFind(wordList, haystack, option = {}) {
  const text = String(haystack ?? '')
  const listMax = option.listMax ?? 12
  const lostList = []
  let cursor = 0
  let lostCount = 0
  let lostCharCount = 0
  let movedCount = 0
  let charCount = 0
  wordList.forEach((word, index) => {
    charCount += word.length
    const at = text.indexOf(word, cursor)
    if (at >= 0) {
      cursor = at + word.length
      return
    }
    if (text.indexOf(word) >= 0) {
      movedCount += 1
      return
    }
    lostCount += 1
    lostCharCount += word.length
    if (lostList.length < listMax) {
      lostList.push({
        word: word.length > 60 ? `${word.slice(0, 60)}…` : word,
        at: index,
        near: [...wordList.slice(Math.max(0, index - 3), index), `[${word.length > 40 ? `${word.slice(0, 40)}…` : word}]`, ...wordList.slice(index + 1, index + 4)].join(' ')
      })
    }
  })
  return { wordCount: wordList.length, charCount, lostCount, lostCharCount, movedCount, lostList }
}

// A written text against the page it was written from, both ways.
//   sourcePartList: the pieces of text of the page (or of the part of it that was to be written)
//   written:        the markdown
//   -> { lost, added, isSame }
//      lost:  words of the page the written text does not hold
//      added: words of the written text the page does not hold
export function verbatimCheck({ sourcePartList, written }, option = {}) {
  const sourceWordList = wordListOfParts(sourcePartList)
  const lost = wordsFind(sourceWordList, markdownBare(written), option)
  const added = wordsFind(wordListOf(markdownWordsOnly(written)), (sourcePartList ?? []).join(''), option)
  return { lost, added, isSame: lost.lostCount === 0 && added.lostCount === 0 }
}
