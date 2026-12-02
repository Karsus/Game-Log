// @vitest-environment jsdom
import React, { StrictMode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import App from './App'
import { AppProvider } from './state'
import { api } from './lib/api'

vi.mock('./lib/api', async importOriginal => ({ ...await importOriginal(), api: vi.fn() }))
vi.mock('./lib/useMembershipClock', () => ({ useMembershipClock: () => Date.parse('2026-11-01T12:00:00Z') }))

const bannerText = 'THE NEXT CHALLENGE IS YOURS'
let account, sessionUser, demoMode, bootstrapError

beforeEach(() => {
  vi.clearAllMocks()
  account = { _id: 'player-1', name: 'Player One', email: 'player@example.test', preferences: { theme: 'dark' } }
  sessionUser = null
  demoMode = false
  bootstrapError = null
  api.mockImplementation(async (path, method, body) => {
    if (path === '/auth/session') return { user: sessionUser, demoMode }
    if (path === '/auth/login' || path === '/auth/register') { sessionUser = account; return { user: account } }
    if (path === '/auth/logout') { sessionUser = null; return { ok: true } }
    if (path === '/bootstrap') {
      if (bootstrapError) throw bootstrapError
      return { user: sessionUser, games: [], copies: [], hardware: [], hunts: [], platforms: [] }
    }
    if (path === '/preferences') { sessionUser = { ...sessionUser, preferences: body }; return sessionUser }
    if (path === '/auth/forgot-password') return { message: 'Check your email for a reset link.' }
    if (path === '/auth/reset-password') return { ok: true }
    throw new Error(`Unexpected request: ${method} ${path}`)
  })
})

afterEach(cleanup)

function openApp(path = '/') {
  const router = createMemoryRouter([{ path: '*', element: <AppProvider><App /></AppProvider> }], { initialEntries: [path] })
  const view = render(<StrictMode><RouterProvider router={router} /></StrictMode>)
  return { ...view, router }
}

async function signIn() {
  await screen.findByRole('button', { name: 'Sign in', exact: true })
  fireEvent.change(screen.getByLabelText('Email address'), { target: { value: account.email } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password-for-test' } })
  fireEvent.click(screen.getByRole('button', { name: 'Sign in', exact: true }))
}

it('shows the unchanged banner once and keeps it hidden after navigation and browser Back', async () => {
  const { router } = openApp()
  await signIn()
  expect(await screen.findByText(bannerText)).toBeTruthy()
  expect(screen.getByRole('heading', { name: /Every game has a story\.\s*Keep track of yours\./ })).toBeTruthy()
  expect(screen.getByText('From the consoles you collect to the last trophy you earn.')).toBeTruthy()
  expect(screen.getByRole('link', { name: /Games owned/ })).toBeTruthy()
  const huntLink = screen.getByRole('link', { name: 'Open your hunt board' })
  expect(huntLink.getAttribute('href')).toBe('/hunts')
  fireEvent.click(huntLink)
  expect(await screen.findByRole('heading', { name: 'Trophy hunts' })).toBeTruthy()
  expect(screen.queryByText(bannerText)).toBeNull()
  await act(async () => { await router.navigate(-1) })
  expect(screen.getByRole('heading', { name: 'Welcome back, Player.' })).toBeTruthy()
  expect(screen.queryByText(bannerText)).toBeNull()
  fireEvent.click(screen.getByRole('link', { name: 'Trophy hunts', exact: true }))
  fireEvent.click(screen.getByRole('link', { name: 'Overview' }))
  expect(screen.queryByText(bannerText)).toBeNull()
})

it('keeps the banner visible through Strict Mode effects and ordinary context rerenders', async () => {
  openApp()
  await signIn()
  expect(await screen.findByText(bannerText)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Toggle color theme' }))
  await waitFor(() => expect(document.documentElement.dataset.theme).toBe('light'))
  expect(screen.getByText(bannerText)).toBeTruthy()
})

it('preserves the login destination and waits for the first Overview visit', async () => {
  const { router } = openApp('/hunts?q=adventure')
  await signIn()
  expect(await screen.findByRole('heading', { name: 'Trophy hunts' })).toBeTruthy()
  expect(router.state.location.pathname).toBe('/hunts')
  expect(router.state.location.search).toBe('?q=adventure')
  expect(screen.queryByText(bannerText)).toBeNull()
  fireEvent.click(screen.getByRole('link', { name: 'Overview' }))
  expect(await screen.findByText(bannerText)).toBeTruthy()
  await act(async () => { await router.navigate(-1) })
  await act(async () => { await router.navigate(1) })
  expect(screen.queryByText(bannerText)).toBeNull()
})

it('hides the banner on refresh with a restored session and enables it after another sign-in', async () => {
  const view = openApp()
  await signIn()
  expect(await screen.findByText(bannerText)).toBeTruthy()
  // A refresh replaces the React tree while preserving the server session.
  view.unmount()
  openApp()
  expect(await screen.findByRole('heading', { name: 'Welcome back, Player.' })).toBeTruthy()
  expect(screen.queryByText(bannerText)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
  await signIn()
  expect(await screen.findByText(bannerText)).toBeTruthy()
})

it('enables the banner for demo sign-in', async () => {
  demoMode = true
  openApp()
  fireEvent.click(await screen.findByRole('button', { name: 'Fill demo sign-in' }))
  fireEvent.click(screen.getByRole('button', { name: 'Sign in', exact: true }))
  expect(await screen.findByText(bannerText)).toBeTruthy()
  expect(api).toHaveBeenCalledWith('/auth/login', 'POST', expect.objectContaining({ email: 'demo@gamelog.local' }))
})

it('keeps failed sign-ins on the login form without showing the banner', async () => {
  openApp()
  await screen.findByRole('button', { name: 'Sign in', exact: true })
  api.mockRejectedValueOnce(new Error('Email or password is incorrect'))
  await signIn()
  expect((await screen.findByRole('alert')).textContent).toContain('Email or password is incorrect')
  expect(screen.queryByText(bannerText)).toBeNull()
  expect(api).not.toHaveBeenCalledWith('/bootstrap')
})

it('does not enable the banner when initialization fails after sign-in', async () => {
  bootstrapError = new Error('Could not load your collection')
  openApp()
  await signIn()
  expect((await screen.findByRole('alert')).textContent).toContain('Could not load your collection')
  expect(screen.queryByText(bannerText)).toBeNull()
  bootstrapError = null
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByRole('heading', { name: 'Welcome back, Player.' })).toBeTruthy()
  expect(screen.queryByText(bannerText)).toBeNull()
})

it('does not carry pending eligibility through logout into registration', async () => {
  openApp('/hunts')
  await signIn()
  await screen.findByRole('heading', { name: 'Trophy hunts' })
  fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Create an account' }))
  fireEvent.change(screen.getByLabelText('Your name'), { target: { value: account.name } })
  fireEvent.change(screen.getByLabelText('Email address'), { target: { value: account.email } })
  fireEvent.change(screen.getByLabelText('Password (10+ characters)'), { target: { value: 'password-for-test' } })
  fireEvent.click(screen.getByRole('button', { name: 'Create account', exact: true }))
  await screen.findByRole('heading', { name: 'Trophy hunts' })
  fireEvent.click(screen.getByRole('link', { name: 'Overview' }))
  expect(screen.getByRole('heading', { name: 'Welcome back, Player.' })).toBeTruthy()
  expect(screen.queryByText(bannerText)).toBeNull()
})

it('leaves password recovery on the authentication screens without enabling the banner', async () => {
  const { router } = openApp()
  fireEvent.click(await screen.findByRole('button', { name: 'Forgot password?' }))
  fireEvent.change(screen.getByLabelText('Email address'), { target: { value: account.email } })
  fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }))
  expect(await screen.findByText('Check your email for a reset link.')).toBeTruthy()
  expect(screen.queryByText(bannerText)).toBeNull()
  await act(async () => { await router.navigate('/reset-password?token=test-token') })
  fireEvent.change(screen.getByLabelText('Password (10+ characters)'), { target: { value: 'new-password-for-test' } })
  fireEvent.click(screen.getByRole('button', { name: 'Reset password', exact: true }))
  expect(await screen.findByText('Password reset. Sign in with your new password.')).toBeTruthy()
  expect(screen.queryByText(bannerText)).toBeNull()
  expect(api).not.toHaveBeenCalledWith('/bootstrap')
})
