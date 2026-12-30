import React from 'react'
import ReactDOM from 'react-dom/client'
import App, { productRoutes } from '@/App.jsx'
import { createBrowserRouter, RouterProvider } from 'react-router-dom'
import { firebaseAuth } from '@/api/firebase/authAdapter'
import '@/index.css'

const root = document.getElementById('root')
const state = document.getElementById('visionary-server-state')
const initialSession = state ? JSON.parse(state.textContent) : undefined
firebaseAuth.restoreServerProfile(initialSession?.account)
const router = createBrowserRouter(productRoutes)
const application = <App initialSession={initialSession} router={router}><RouterProvider router={router} /></App>
state?.remove()

// Reveal the shell only after the initial route modules (and the CSS they
// inject in dev) are ready, so the SSR markup never paints unstyled.
function mount() {
  if (state) ReactDOM.hydrateRoot(root, application)
  else ReactDOM.createRoot(root).render(application)
  const reveal = () => document.body.classList.remove('v-cloak')
  requestAnimationFrame(() => requestAnimationFrame(reveal))
  // Embedded and background tabs can suspend animation frames indefinitely.
  // Matched route styles are already loaded, so never keep mounted UI hidden.
  setTimeout(reveal, 100)
}
async function preloadMatchedRoutes() {
  await Promise.all(router.state.matches.map(async match => {
    const type = match.route.element?.type
    if (typeof type?.preload !== 'function') return
    try { await type.preload() } catch { /* the route boundary owns the failure */ }
  }))
}
const safety = setTimeout(() => document.body.classList.remove('v-cloak'), 8000)
function ready() {
  preloadMatchedRoutes().finally(() => { clearTimeout(safety); mount() })
}
if (router.state.initialized) {
  ready()
} else {
  const unsubscribe = router.subscribe(next => {
    if (!next.initialized) return
    unsubscribe()
    ready()
  })
}
