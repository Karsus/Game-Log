import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from './api'
import { activeCopy, catalogGames } from './domain'

const PAGE_SIZE = 24

function pageEntries({ games, copies }) {
  const byGame = new Map(games.map(game => [game._id, []]))
  for (const copy of copies) {
    if (activeCopy(copy)) byGame.get(copy.gameId)?.push(copy)
  }
  return games.map(game => ({ game, copies: byGame.get(game._id) }))
}

export function useLibraryPages({ overview, games, copies, hunts }, filters, query) {
  const readPage = useMemo(() => {
    if (overview) {
      const params = new URLSearchParams({ q: query, platforms: filters.platforms.join(','), ownership: filters.ownership,
        format: filters.format, sort: filters.sort, direction: filters.direction })
      return (after, signal) => api(`/library/page?${params}${after ? `&after=${encodeURIComponent(after)}` : ''}`, 'GET', undefined, { signal })
    }
    // Other screens may already have fetched the collection for this session.
    const matches = catalogGames({ games, copies, hunts }, filters, query)
    return offset => {
      const end = offset + PAGE_SIZE
      return { games: matches.slice(offset, end), copies, total: matches.length, nextPage: end < matches.length ? end : null }
    }
  }, [overview, games, copies, hunts, filters, query])
  const [page, setPage] = useState(null)
  const next = useRef(null)
  const loadMore = useCallback(() => next.current?.(), [])
  useEffect(() => {
    let active = true, pending = false, nextPage = 0, total = null, entries = []
    const seen = new Set()
    const abort = new AbortController()
    function publish(loading, error = '') {
      setPage({ readPage, entries, nextPage, total, loading, error })
    }
    async function load() {
      if (!active || pending || nextPage === null) return
      pending = true
      if (overview) publish(true)
      try {
        const request = readPage(nextPage, abort.signal)
        const result = overview ? await request : request
        if (!active) return
        const fresh = pageEntries(result).filter(({ game }) => !seen.has(game._id))
        for (const { game } of fresh) seen.add(game._id)
        entries = entries.concat(fresh)
        nextPage = result.nextPage
        total = result.total
        publish(false)
      } catch (error) {
        if (active) publish(false, error.message)
      } finally {
        pending = false
      }
    }
    next.current = load
    load()
    return () => { active = false; next.current = null; abort.abort() }
  }, [readPage, overview])
  const current = page?.readPage === readPage ? page : { entries: [], nextPage: 0, total: null, loading: true, error: '' }
  async function allEntries() {
    let cursor = current.nextPage
    const all = new Map(current.entries.map(entry => [entry.game._id, entry]))
    while (cursor !== null) {
      const result = await readPage(cursor)
      for (const entry of pageEntries(result)) all.set(entry.game._id, entry)
      cursor = result.nextPage
    }
    return [...all.values()]
  }
  return { ...current, loadMore, allEntries }
}
