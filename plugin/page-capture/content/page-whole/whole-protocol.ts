// What the part that makes a page whole (content-whole.ts) and the background (PageWhole.ts) say to
// each other, through one port that is open as long as the page is held whole: the port closed, for
// whatever reason, gives the page back as it was.
//
//   background -> page   { type: 'open' }      read the page to its end and hold it whole
//                        { type: 'shown' }     the tab is the one shown in its window now
//   page -> background   { type: 'progress', text }
//                        { type: 'hidden' }    the page draws nothing while its tab is not shown
//                        { type: 'ready', ...WholeReady }

export const FLAG_WHOLE = '__tabUtilsPageWhole'
export const PORT_WHOLE = 'page-whole'

export interface WholeReady {
  // the page is held whole: it was read by scrolling, what it had taken out is back in it
  isMade: boolean
  // the parts of its list, when it had one that draws only a part of itself
  partCount: number
  // something may be missing all the same, and why; '' when nothing is
  missingText: string
}

export const WHOLE_READY_NONE: WholeReady = Object.freeze({ isMade: false, partCount: 0, missingText: '' })
