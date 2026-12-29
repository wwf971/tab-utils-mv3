import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'
// the look every panel shares: after every other stylesheet, so its rules stand over a library's
import './theme.css'
import { pageViewApply } from './viewMode'

pageViewApply()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)

