import React from 'react'
import { useApp } from '../state'
import { activeCopy } from '../lib/domain'
import { subscriptionAccess } from '../lib/memberships'
import { storefrontLabel } from '../lib/storefronts'

export default function GameAccess({ game, platformId, activeCopies, includeOwnership = true, includeCopyDetails = false, hidePcStorefronts = false, activeOnly = false }) {
  const { data, user, membershipNow } = useApp()
  const copies = activeCopies ?? (includeOwnership ? data.copies.filter(copy =>
    copy.gameId === game._id && (!platformId || copy.platformId === platformId) && activeCopy(copy)
  ) : [])
  const owned = copies.length > 0
  const formats = includeCopyDetails ? ['physical', 'digital'].filter(format => copies.some(copy => copy.format === format)) : []
  const badgeCopies = hidePcStorefronts ? copies.filter(copy => copy.platformId !== 'pc') : copies
  const storefronts = includeCopyDetails ? [...new Set(badgeCopies.map(storefrontLabel).filter(Boolean))] : []
  const sources = subscriptionAccess(game, user?.memberships || data.user?.memberships, membershipNow).filter(source => !activeOnly || source.active)
  return <span className="access-badges">
    {owned && <span className="access-badge owned-tag">Owned</span>}
    {formats.map(format => <span key={format} className="access-badge">{format === 'physical' ? 'Physical' : 'Digital'}</span>)}
    {storefronts.map(store => <span key={store} className="access-badge">{store}</span>)}
    {sources.map(source => <span key={source.service} className={`access-badge ${source.active ? 'access-active' : 'access-inactive'}`}>
      {source.label} · {source.active ? 'Active' : 'Inactive'}
    </span>)}
    {!owned && !sources.length && includeOwnership && <span className="muted">Not owned</span>}
  </span>
}
