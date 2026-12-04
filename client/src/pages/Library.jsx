import React, { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, LibraryBig, LayoutGrid, List, Heart, Download } from 'lucide-react'
import { useApp } from '../state'
import { formatDate } from '../lib/dates'
import { isWishlist, platformName } from '../lib/domain'
import { subscriptionAccessLabel } from '../lib/memberships'
import { storefrontLabel } from '../lib/storefronts'
import { api, download, csv } from '../lib/api'
import { useLibraryPages } from '../lib/useLibraryPages'
import { Button, Cover, Empty, ErrorMessage, PageHeading } from '../components/ui'
import { GameEditor } from '../components/editors'
import GameAccess from '../components/GameAccess'
import { Filters, useFilters } from '../components/filters'
export default function Library() {
  const { data, user, membershipNow } = useApp(), controls = useFilters('catalog')
  const [view, setView] = useState('grid'), [knownGames, setKnownGames] = useState(null)
  const [action, setAction] = useState(''), [actionError, setActionError] = useState('')
  const { entries, total, nextPage, loading, error, loadMore, allEntries } = useLibraryPages(data, controls.filters, controls.query)
  const hasMore = nextPage !== null
  const footer = useRef(null)
  useEffect(() => {
    if (!hasMore || loading || error || !footer.current || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { observer.disconnect(); loadMore() }
    }, { rootMargin: '300px' })
    observer.observe(footer.current)
    return () => observer.disconnect()
  }, [nextPage, hasMore, loading, error, loadMore])

  function platforms(copies, usePcStorefronts = false) {
    const platformIds = [...new Set(copies.map(copy => copy.platformId))]
    const pcStores = usePcStorefronts
      ? [...new Set(copies.filter(copy => copy.platformId === 'pc').map(storefrontLabel).filter(Boolean))]
      : []
    return platformIds.flatMap(id => id === 'pc' && pcStores.length ? pcStores : platformName(data, id)).join(' · ')
  }
  async function addGame() {
    setAction('add'); setActionError('')
    try { setKnownGames(data.overview ? await api('/library/identities') : data.games) }
    catch (e) { setActionError(e.message) }
    finally { setAction('') }
  }
  function cardPlatforms(game, copies) {
    if (copies.length) return platforms(copies, true)
    if (isWishlist(game)) return (game.wishlistPlatforms ?? []).map(id => platformName(data, id)).join(' · ')
    return game.releases.slice(0, 2).map(r => platformName(data, r.platformId)).join(' · ') || 'Add a platform'
  }
  async function exportCsv() {
    setAction('export'); setActionError('')
    try {
      const matches = hasMore ? await allEntries() : entries
      const rows = matches.map(({ game, copies }) => [game.title, copies.length ? 'Yes' : 'No', isWishlist(game) ? 'Yes' : 'No',
        platforms(copies), game.rating, subscriptionAccessLabel(game, user?.memberships || data.user?.memberships, membershipNow)])
      download('game-log-catalog.csv', csv([['Game', 'Owned', 'Wishlist', 'Platforms', 'Rating', 'Subscription access'], ...rows]), 'text/csv')
    } catch (e) { setActionError(e.message) }
    finally { setAction('') }
  }
  const hasGames = (data.overview?.total ?? data.games.length) > 0
  return <>
    <PageHeading eyebrow="YOUR COLLECTION" title="Game library" actions={<Button variant="primary" onClick={addGame} disabled={!!action}><Plus size={17} />Add game</Button>}>Every edition. Every platform. All in one place.</PageHeading>
    <Filters scope="catalog" {...controls} />
    <div className="section-bar">
      <span role="status">{total !== null && <><strong>{hasMore ? `${entries.length} of ${total}` : total}</strong> {total === 1 ? 'game' : 'games'} in view</>}</span>
      <div><Button onClick={exportCsv} disabled={!total || !!action} busy={action === 'export'}><Download size={14} />Export</Button>
        <div className="segmented">
          <button aria-label="Card view" aria-pressed={view === 'grid'} onClick={() => setView('grid')}><LayoutGrid size={16} /></button>
          <button aria-label="Table view" aria-pressed={view === 'table'} onClick={() => setView('table')}><List size={16} /></button>
        </div>
      </div>
    </div>
    <ErrorMessage>{actionError || error}</ErrorMessage>
    {total === 0 && <Empty icon={LibraryBig} title={hasGames ? 'No games match these filters' : 'Your next great collection starts here'}
      action={!hasGames && <Button variant="primary" onClick={addGame} disabled={!!action}><Plus size={16} />Add your first game</Button>}>
      {hasGames ? 'Adjust the search or clear your filters to see more games.' : 'Add a favorite, record a subscription or owned copy, or start with your wishlist.'}
    </Empty>}
    {!!entries.length && (view === 'grid' ? <div className="game-grid">
      {entries.map(({ game, copies }) => <Link className="game-card" key={game._id} to={`/games/${game._id}`}>
        <Cover game={game} /><div className="game-card-info">
          <div className="game-tags"><GameAccess game={game} activeCopies={copies} includeCopyDetails hidePcStorefronts activeOnly />{isWishlist(game) && <Heart size={13} aria-label="Wishlisted" />}</div>
          <h3>{game.title}</h3><p>{cardPlatforms(game, copies)}</p>
        </div>
      </Link>)}
    </div> : <div className="table-wrap"><table>
      <thead><tr><th>Game</th><th>Collection / access</th><th>Owned on</th><th>My rating</th><th>Added</th></tr></thead>
      <tbody>{entries.map(({ game, copies }) => <tr key={game._id}>
        <td><Link className="game-cell" to={`/games/${game._id}`}><Cover game={game} small /><strong>{game.title}</strong></Link></td>
        <td><GameAccess game={game} activeCopies={copies} includeCopyDetails />{isWishlist(game) ? ' · Wishlist' : ''}</td>
        <td>{platforms(copies) || '—'}</td><td>{game.rating == null ? '—' : `${game.rating}/10`}</td>
        <td>{formatDate(game.createdAt, { timeZone: user?.memberships?.timeZone })}</td>
      </tr>)}</tbody>
    </table></div>)}
    {hasMore && <div className="library-more" ref={footer}>
      <Button onClick={loadMore} disabled={loading}>{loading ? 'Loading games…' : error ? 'Retry loading games' : 'Load more games'}</Button>
    </div>}
    {knownGames && <GameEditor knownGames={knownGames} onClose={() => setKnownGames(null)} />}
  </>
}
