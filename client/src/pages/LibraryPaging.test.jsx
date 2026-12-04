// @vitest-environment jsdom
import React from 'react'
import { afterEach, beforeEach, it, expect, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Library from './Library'
import { api, download } from '../lib/api'

const context = vi.hoisted(() => ({ user: { preferences: {} }, data: {} }))
vi.mock('../state', () => ({ useApp: () => context }))
vi.mock('../lib/api', async original => ({ ...await original(), api: vi.fn(), download: vi.fn() }))
const games = Array.from({ length: 51 }, (_, i) => ({ _id: String(i), title: `Game ${String(i).padStart(2, '0')}`, releases: [], wishlistPlatforms: [] }))
function page(path) {
  const params = new URL(path, 'https://example.test').searchParams
  const matches = games.filter(g => g.title.includes(params.get('q')))
  const start = Number(params.get('after')), end = start + 24
  return { games: matches.slice(start, end), copies: [], total: matches.length, nextPage: end < matches.length ? String(end) : null }
}
beforeEach(() => {
  vi.resetAllMocks()
  api.mockImplementation(async path => page(path))
  context.data = { overview: { total: 51 }, games: [], copies: [], hunts: [], platforms: [] }
})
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
  expect(new URL(api.mock.calls[0][0], 'https://example.test').searchParams.get('ownership')).toBe('library')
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

it('hides only unowned wishlist games by default and shows the right platforms on their cards', () => {
  const game = { ...games[0], title: 'Control Resonant', releases: [{ platformId: 'ps5' }, { platformId: 'xbox' }], wishlistPlatforms: ['ps5', 'pc'] }
  const mixed = { ...game, _id: 'mixed', title: 'Another edition' }
  const general = { ...game, _id: 'general', title: 'Undecided platform', wishlist: true, wishlistPlatforms: [] }
  context.data = {
    games: [game, mixed, general, games[1]], hunts: [],
    copies: [{ gameId: mixed._id, platformId: 'xbox', state: 'owned' }, { gameId: game._id, platformId: 'xbox', state: 'sold' }],
    platforms: [{ _id: 'ps5', name: 'PlayStation 5' }, { _id: 'xbox', name: 'Xbox Series X/S' }, { _id: 'pc', name: 'PC' }],
  }
  render(<MemoryRouter><Library /></MemoryRouter>)
  const filter = screen.getByRole('combobox', { name: 'Ownership filter' })
  expect(screen.getByRole('heading', { name: games[1].title })).toBeTruthy()
  expect(within(screen.getByRole('link', { name: /Another edition/ })).getByText('Xbox Series X/S')).toBeTruthy()
  expect(screen.queryByRole('heading', { name: game.title })).toBeNull()
  expect(screen.queryByRole('heading', { name: general.title })).toBeNull()
  for (const ownership of ['wishlist', 'all']) {
    fireEvent.change(filter, { target: { value: ownership } })
    const card = within(screen.getByRole('link', { name: /Control Resonant/ }))
    expect(card.getByText('PlayStation 5 · PC')).toBeTruthy()
    expect(card.queryByText(/Xbox Series/)).toBeNull()
    const generalCard = within(screen.getByRole('link', { name: /Undecided platform/ }))
    expect(generalCard.getByLabelText('Wishlisted')).toBeTruthy()
    expect(generalCard.queryByText(/PlayStation 5|Xbox Series/)).toBeNull()
  }
  fireEvent.click(screen.getByRole('button', { name: 'Restore defaults' }))
  expect(screen.queryByRole('heading', { name: game.title })).toBeNull()
})
