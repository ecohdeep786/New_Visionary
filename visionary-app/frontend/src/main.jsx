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
if (state) ReactDOM.hydrateRoot(root, application)
else ReactDOM.createRoot(root).render(application)
