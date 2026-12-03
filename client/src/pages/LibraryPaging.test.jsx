// @vitest-environment jsdom
import React from 'react'
import { afterEach, beforeEach, it, expect, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Library from './Library'
import { api, download } from '../lib/api'

const context = vi.hoisted(() => ({ user: { preferences: {} }, data: { overview: { total: 51 }, games: [], copies: [], hunts: [], platforms: [] } }))
vi.mock('../state', () => ({ useApp: () => context }))
vi.mock('../lib/api', async original => ({ ...await original(), api: vi.fn(), download: vi.fn() }))
const games = Array.from({ length: 51 }, (_, i) => ({ _id: String(i), title: `Game ${String(i).padStart(2, '0')}`, releases: [], wishlistPlatforms: [] }))
function page(path) {
  const params = new URL(path, 'https://example.test').searchParams
  const matches = games.filter(g => g.title.includes(params.get('q')))
  const start = Number(params.get('after')), end = start + 24
  return { games: matches.slice(start, end), copies: [], total: matches.length, nextPage: end < matches.length ? String(end) : null }
}
beforeEach(() => { vi.resetAllMocks(); api.mockImplementation(async path => page(path)) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('fetches one page at a time, scrolls through table and card views, and exports all matches', async () => {
  let intersect
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback) { intersect = () => callback([{ isIntersecting: true }]) }
    observe() {}
    disconnect() {}
  })
  render(<MemoryRouter><Library /></MemoryRouter>)
  await screen.findByRole('heading', { name: 'Game 23' })
  expect(screen.queryByRole('link', { name: /Game 24/ })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Table view' }))
  expect(api).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByRole('button', { name: 'Export' }))
  await waitFor(() => expect(download).toHaveBeenCalledOnce())
  expect(download.mock.calls[0][1].split('\r\n')).toHaveLength(52)
  expect(screen.getAllByRole('row')).toHaveLength(25)
  await act(async () => intersect())
  expect(screen.getAllByRole('row')).toHaveLength(49)
  fireEvent.click(screen.getByRole('button', { name: 'Load more games' }))
  await screen.findByRole('link', { name: /Game 50/ })
  expect(screen.queryByRole('button', { name: 'Load more games' })).toBeNull()
})

it('retries a failed page and ignores late results after a search change', async () => {
  render(<MemoryRouter><Library /></MemoryRouter>)
  await screen.findByRole('heading', { name: 'Game 00' })
  api.mockRejectedValueOnce(new Error('Connection interrupted'))
  fireEvent.click(screen.getByRole('button', { name: 'Load more games' }))
  await screen.findByText('Connection interrupted')
  let resolvePage
  api.mockImplementationOnce(path => new Promise(resolve => { resolvePage = () => resolve(page(path)) }))
  fireEvent.click(screen.getByRole('button', { name: 'Retry loading games' }))
  fireEvent.change(screen.getByLabelText('Search games'), { target: { value: 'Game 50' } })
  await screen.findByRole('heading', { name: 'Game 50' })
  await act(async () => resolvePage())
  expect(screen.getAllByRole('link')).toHaveLength(1)
  expect(screen.queryByRole('alert')).toBeNull()
})
