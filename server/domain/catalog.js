const { z, catalogFilter, objectId } = require('./validation')
const { httpError } = require('./security')
const { GAME_PASS_TIERS, PS_PLUS_TIERS } = require('./memberships')

const active = { $in: ['owned', 'lent'] }
const gameFields = 'title cover releases.platformId wishlist wishlistPlatforms createdAt rating subscriptions'
const wishlistConditions = [{ wishlist: true }, { 'wishlistPlatforms.0': { $exists: true } }]
const copyFields = 'gameId platformId state format storefront storefrontOther'
const size = 24

function afterGame(token, byDate, direction) {
  let value
  try { value = JSON.parse(Buffer.from(z.string().max(4096).parse(token), 'base64url').toString('utf8')) }
  catch { throw httpError(400, 'Invalid library page') }
  const { title, id, date } = z.object({ title: z.string(), id: objectId, date: z.iso.datetime().optional() }).parse(value)
  const comparison = direction === 1 ? '$gt' : '$lt'
  if (!byDate) return { $or: [{ title: { [comparison]: title } }, { title, _id: { $gt: id } }] }
  if (!date) throw httpError(400, 'Invalid library page date')
  const createdAt = new Date(date)
  return { $or: [{ createdAt: { [comparison]: createdAt } }, { createdAt, title: { $gt: title } }, { createdAt, title, _id: { $gt: id } }] }
}

async function libraryPage(models, owner, query) {
  const filters = catalogFilter.parse({ ...query, platforms: query.platforms ? z.string().parse(query.platforms).split(',') : [] })
  const search = z.string().parse(query.q ?? '')
  const { platforms, ownership, format } = filters
  const terms = [owner]
  if (search) terms.push({ title: { $regex: RegExp.escape(search), $options: 'i' } })
  const platform = platforms.length ? { platformId: { $in: platforms } } : {}
  const copies = { ...owner, ...platform, state: active }
  const wished = platforms.length ? { wishlistPlatforms: { $in: platforms } } : { $or: wishlistConditions }
  const [ownedIds, huntedIds, formatIds, ownedTitles] = await Promise.all([
    platforms.length || ['owned', 'unowned'].includes(ownership) ? models.GameCopy.distinct('gameId', copies) : [],
    platforms.length ? models.Hunt.distinct('gameId', { ...owner, ...platform }) : [],
    format ? models.GameCopy.distinct('gameId', { ...copies, format }) : [],
    ownership === 'library' ? models.GameCopy.distinct('gameId', { ...owner, state: active }) : [],
  ])
  if (platforms.length) terms.push({ $or: [{ 'releases.platformId': { $in: platforms } }, wished, { _id: { $in: [...ownedIds, ...huntedIds] } }] })
  if (format) terms.push({ _id: { $in: formatIds } })
  if (ownership === 'owned' || ownership === 'unowned') terms.push({ _id: { [ownership === 'owned' ? '$in' : '$nin']: ownedIds } })
  else if (ownership === 'wishlist') terms.push(wished)
  else if (ownership === 'library') terms.push({ $or: [{ $nor: wishlistConditions }, { _id: { $in: ownedTitles } }] })
  else if (ownership === 'subscription') terms.push({ 'subscriptions.0': { $exists: true } })
  else if (ownership !== 'all') {
    const services = ownership === 'game-pass' ? ['game-pass', ...GAME_PASS_TIERS] : ownership === 'ps-plus' ? PS_PLUS_TIERS : [ownership]
    terms.push({ 'subscriptions.service': { $in: services } })
  }
  const where = { $and: terms }
  const direction = filters.direction === 'desc' ? -1 : 1
  const byDate = filters.sort === 'added'
  const sort = byDate ? { createdAt: direction, title: 1, _id: 1 } : { title: direction, _id: 1 }
  const pageFilter = query.after ? { $and: [...terms, afterGame(query.after, byDate, direction)] } : where
  const [games, total] = await Promise.all([
    models.LibraryGame.find(pageFilter).collation({ locale: 'en' }).sort(sort).limit(size + 1).select(gameFields).lean(),
    models.LibraryGame.countDocuments(where),
  ])
  let nextPage = null
  if (games.length > size) {
    games.pop()
    const last = games.at(-1)
    nextPage = Buffer.from(JSON.stringify({ title: last.title, id: last._id, date: byDate ? last.createdAt : undefined })).toString('base64url')
  }
  const pageCopies = games.length ? await models.GameCopy.find({ ...owner, state: active, gameId: { $in: games.map(g => g._id) } }).select(copyFields).lean() : []
  return { games, copies: pageCopies, total, nextPage }
}

async function overviewData(models, owner) {
  const userId = models.Account.schema.path('_id').cast(owner.userId)
  function inventory(Model, field) {
    return Model.aggregate([
      { $match: { userId, state: active } },
      { $group: { _id: field, count: { $sum: 1 } } },
      { $group: { _id: null, distinct: { $sum: 1 }, units: { $sum: '$count' } } },
    ])
  }
  const current = status => models.Hunt.find({ ...owner, status }).sort({ updatedAt: -1, _id: 1 }).limit(4)
    .select('gameId platformId status updatedAt expectedDifficulty earned total goal hasPlatinum').lean()
  const [recent, inProgress, priority, copies, hardware, completed, platinums, wished, total] = await Promise.all([
    models.LibraryGame.find(owner).sort({ createdAt: -1, _id: 1 }).limit(6).select('title cover releaseYear').lean(),
    current('in-progress'), current('priority'), inventory(models.GameCopy, '$gameId'), inventory(models.HardwareUnit, '$platformId'),
    models.Hunt.countDocuments({ ...owner, status: 'completed' }), models.Hunt.countDocuments({ ...owner, 'completion.platinum': true }),
    models.LibraryGame.countDocuments({ ...owner, $or: wishlistConditions }), models.LibraryGame.countDocuments(owner),
  ])
  const hunts = [...inProgress, ...priority].slice(0, 4)
  const otherIds = hunts.map(h => h.gameId).filter(id => !recent.some(g => String(g._id) === String(id)))
  const other = otherIds.length ? await models.LibraryGame.find({ ...owner, _id: { $in: otherIds } }).select('title cover releaseYear').lean() : []
  return { games: [...recent, ...other], hunts, copies: [], hardware: [], overview: {
    ownedTitles: copies[0]?.distinct ?? 0, copyCount: copies[0]?.units ?? 0,
    ownedPlatforms: hardware[0]?.distinct ?? 0, unitCount: hardware[0]?.units ?? 0, completed, platinums, wished, total,
  } }
}
module.exports = { libraryPage, overviewData }
