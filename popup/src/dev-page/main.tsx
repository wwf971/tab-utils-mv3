// Import order matters: the mocked browser first, then the real background
// duplicate module over it, then the bridge sending messages to that module.
import './devBrowserMock'
import '../../../background/tab-duplicate.js'
import './devBackgroundBridge'
import React from 'react'
import ReactDOM from 'react-dom/client'
import {
  ExtensionDevPage,
  type ExtensionDevSurface
} from '@wwf971/tab-manage-frontend-common'
import App from '../App'
import { TabItemExamples } from './TabItemExamples'
import './dev.css'
import '../theme.css'

const surfaces: ExtensionDevSurface[] = [
  {
    id: 'popup',
    label: 'Popup',
    description: 'Deployed extension popup at 620px width',
    preset: 'popup-620',
    content: <App />
  },
  {
    id: 'tab-item',
    label: 'Tab Item',
    description: 'Configurable list, grid, responsive, status, highlight, and close modes',
    preset: 'tab',
    content: <TabItemExamples />
  }
]

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ExtensionDevPage title="Tab Utils" surfaces={surfaces} />
  </React.StrictMode>
)
