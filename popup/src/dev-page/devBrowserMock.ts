import { installExtensionBrowserMock } from '@wwf971/tab-manage-frontend-common'

// The mocked browser of the dev page, installed before any other module runs
// (main.tsx imports this first). Its tabs include duplicates for the
// Duplicates tab: one video under several addresses, a Bilibili video part,
// the same page with and without a #part, an arXiv paper as abstract and PDF.

interface DevTab {
  tabSourceId: number
  title: string
  url: string
  favIconUrl?: string
  isActive?: boolean
  isPinned?: boolean
}

const windowsTabs: DevTab[][] = [
  [
    {
      tabSourceId: 101,
      title: 'Google Search Console performance report',
      url: 'https://search.google.com/search-console/performance/search-analytics',
      isActive: true
    },
    {
      tabSourceId: 102,
      title: 'YouTube music playlist for focused work',
      url: 'https://www.youtube.com/playlist?list=PL-example-focused-work',
      isPinned: true
    },
    {
      tabSourceId: 103,
      title: 'Never Gonna Give You Up - YouTube',
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s'
    },
    {
      tabSourceId: 104,
      title: 'Rust ownership explained (part 2) - bilibili',
      url: 'https://www.bilibili.com/video/BV1GJ411x7h7?p=2&spm_id_from=333.788'
    },
    {
      tabSourceId: 105,
      title: 'Array.prototype.map() - JavaScript | MDN',
      url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/map#examples'
    },
    {
      tabSourceId: 106,
      title: 'Never Gonna Give You Up - YouTube',
      url: 'https://youtu.be/dQw4w9WgXcQ?si=shared-link'
    },
    {
      tabSourceId: 107,
      title: 'Attention Is All You Need (arXiv abstract)',
      url: 'https://arxiv.org/abs/1706.03762'
    }
  ],
  [
    {
      tabSourceId: 201,
      title: 'X developer platform API documentation',
      url: 'https://developer.x.com/en/docs/x-api',
      isActive: true
    },
    {
      tabSourceId: 202,
      title: 'Array.prototype.map() - JavaScript | MDN',
      url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/map'
    },
    {
      tabSourceId: 203,
      title: 'Rust ownership explained (part 2) - bilibili',
      url: 'https://www.bilibili.com/video/BV1GJ411x7h7?p=2'
    },
    {
      tabSourceId: 204,
      title: 'Rust ownership explained (part 1) - bilibili',
      url: 'https://www.bilibili.com/video/BV1GJ411x7h7'
    },
    {
      tabSourceId: 205,
      title: 'Attention Is All You Need (PDF)',
      url: 'https://arxiv.org/pdf/1706.03762v7'
    },
    {
      tabSourceId: 206,
      title: 'Never Gonna Give You Up',
      url: 'https://m.youtube.com/watch?v=dQw4w9WgXcQ'
    },
    {
      tabSourceId: 207,
      title: 'X developer platform API documentation',
      url: 'https://developer.x.com/en/docs/x-api',
      isPinned: true
    }
  ]
]

installExtensionBrowserMock({
  storageValues: {
    enable_move_new_tab_next_to_current: true,
    enable_badge_show_current_window_tab_count: true,
    enable_badge_show_total_tab_count: true
  },
  browserTabs: windowsTabs.flatMap((tabs, windowIndex) => tabs.map((tab, tabIndex) => ({
    tabSourceId: tab.tabSourceId,
    windowSourceId: windowIndex + 1,
    windowIndex,
    tabIndex,
    title: tab.title,
    url: tab.url,
    favIconUrl: tab.favIconUrl ?? '',
    isActive: tab.isActive === true,
    isSelected: tab.isActive === true,
    isPinned: tab.isPinned === true,
    isWindowFocused: windowIndex === 0,
    groupSourceId: null
  })))
})

// What background/tab-duplicate.js needs from the background api, answered
// from the mocked browser state.
const chromeMock = (globalThis as unknown as {
  chrome: { runtime: { sendMessage: (message: unknown) => Promise<{ result?: object }> } }
}).chrome
;(globalThis as unknown as { TabSnapshot: object }).TabSnapshot = {
  cloneValue: <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T,
  toErrorText: (error: unknown) => (error instanceof Error ? error.message : String(error)),
  ensureBrowserState: async () => {
    const response = await chromeMock.runtime.sendMessage({ action: 'browserStateGet' })
    return { stateId: 'dev-page', stateRevision: 1, tabFocusedSourceId: null, ...response.result }
  }
}
