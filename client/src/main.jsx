import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter, useLocation } from 'react-router-dom'
import { AppProvider } from './state'
import App from './App'
import './App.css'

function RoutedApp() {
  const path = useLocation().pathname.replace(/\/$/, '').toLowerCase()
  return <AppProvider overviewOnly={path === '' || path === '/games'}><App /></AppProvider>
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode><BrowserRouter><RoutedApp /></BrowserRouter></React.StrictMode>
)
