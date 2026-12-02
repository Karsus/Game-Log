// @vitest-environment jsdom
import React from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import GameDetail from './GameDetail'

const context = vi.hoisted(() => ({ data: {}, mutate: vi.fn() }))
vi.mock('../state', () => ({ useApp: () => context }))
afterEach(cleanup)

it('opens the selected copy as a complete read-only record', () => {
  const game = { _id: 'game', title: 'Mario Kart 64', genres: [], releases: [], wishlistPlatforms: [] }
  const copy = { _id: 'first', gameId: game._id, platformId: 'n64', format: 'physical', state: 'owned', edition: 'Standard edition' }
  context.data = {
    games: [game], platforms: [{ _id: 'n64', name: 'Nintendo 64' }], hunts: [],
    copies: [copy, {
      ...copy, _id: 'second', edition: 'Collector edition', region: 'NTSC', packaging: 'not-applicable',
      storefront: 'other', storefrontOther: 'Local game shop', condition: 'good', state: 'lent',
      acquiredOn: '2026-12-01', price: 0, currency: 'MXN', location: 'Shelf B', lentTo: 'Alex',
      notes: 'Original cartridge.\nManual included.',
    }],
  }
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
  render(<MemoryRouter initialEntries={['/games/game']}><Routes><Route path="/games/:id" element={<GameDetail />} /></Routes></MemoryRouter>)

  function openCopy(edition) {
    const row = screen.getByRole('row', { name: edition })
    const actions = within(row).getAllByRole('cell').at(-1)
    fireEvent.click(within(actions).getByRole('button', { name: 'View details' }))
    return within(screen.getByRole('dialog', { name: 'Copy details' }))
  }
  const details = openCopy(/Collector edition/)
  for (const value of ['Nintendo 64', 'Physical', 'Collector edition', 'Local game shop', 'NTSC', 'Not applicable',
    'Good', 'Lent', '01/12/2026', '0', 'MXN', 'Shelf B', 'Alex']) {
    expect(details.getByText(value)).toBeTruthy()
  }
  expect(details.getByText(/Original cartridge/).textContent).toBe('Original cartridge.\nManual included.')
  expect(details.queryByRole('textbox')).toBeNull()
  fireEvent.click(details.getByRole('button', { name: 'Close dialog' }))
  expect(screen.queryByRole('dialog')).toBeNull()

  const first = openCopy(/Standard edition/)
  expect(first.getByText('Purchase price').nextElementSibling.textContent).toBe('—')
  expect(first.queryByText('Shelf B')).toBeNull()

  const dialog = screen.getByRole('dialog', { name: 'Copy details' })
  vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue({ top: 100, left: 100, bottom: 400, right: 500 })
  const inside = { clientX: 150, clientY: 150, button: 0 }
  const outside = { clientX: 20, clientY: 30, button: 0 }
  fireEvent.pointerDown(dialog, inside)
  fireEvent.click(dialog, inside)
  fireEvent.pointerDown(first.getByText('Nintendo 64'), inside)
  fireEvent.click(dialog, outside)
  expect(dialog.open).toBe(true)
  fireEvent.pointerDown(dialog, outside)
  fireEvent.click(dialog, outside)
  expect(screen.queryByRole('dialog')).toBeNull()

  const row = screen.getByRole('row', { name: /Standard edition/ })
  fireEvent.click(within(row).getByRole('button', { name: 'Edit copy' }))
  const editor = screen.getByRole('dialog', { name: 'Edit owned copy' })
  fireEvent.pointerDown(editor, outside)
  fireEvent.click(editor, outside)
  expect(editor.open).toBe(true)
  expect(context.mutate).not.toHaveBeenCalled()
})
