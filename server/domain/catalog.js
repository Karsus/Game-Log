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
  const copyRequired = platforms.length > 0 || !!format || ownership === 'owned'
  if (copyRequired || ownership === 'unowned' || ownership === 'library') {
    const copies = { ...owner, state: active }
    if (platforms.length) copies.platformId = { $in: platforms }
    if (format) copies.format = format
    const ownedIds = await models.GameCopy.distinct('gameId', copies)
    const owned = { _id: { $in: ownedIds } }
    if (copyRequired) terms.push(owned)
    else if (ownership === 'library') terms.push({ $or: [{ $nor: wishlistConditions }, owned] })
    if (ownership === 'unowned') terms.push({ _id: { $nin: ownedIds } })
  }
  if (ownership === 'wishlist') terms.push(platforms.length ? { wishlistPlatforms: { $in: platforms } } : { $or: wishlistConditions })
  else if (ownership === 'subscription') terms.push({ 'subscriptions.0': { $exists: true } })
  else if (!['all', 'library', 'owned', 'unowned'].includes(ownership)) {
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
  const progressOrder = { lastProgressAt: -1, _id: 1 }
  const recentHunts = models.Hunt.aggregate([
    { $match: { userId, lastProgressAt: { $type: 'date' } } },
    { $sort: progressOrder },
    { $project: { gameId: 1, platformId: 1, status: 1, lastProgressAt: 1, expectedDifficulty: 1, earned: 1, total: 1, goal: 1, hasPlatinum: 1 } },
    { $group: { _id: '$gameId', hunt: { $first: '$$ROOT' } } },
    { $replaceWith: '$hunt' },
    { $sort: progressOrder },
    { $limit: 4 },
  ])
  const [recent, hunts, inProgress, copies, hardware, completed, platinums, wished, total] = await Promise.all([
    models.LibraryGame.find(owner).sort({ createdAt: -1, _id: 1 }).limit(6).select('title cover releaseYear').lean(),
    recentHunts, models.Hunt.exists({ ...owner, status: 'in-progress' }), inventory(models.GameCopy, '$gameId'), inventory(models.HardwareUnit, '$platformId'),
    models.Hunt.countDocuments({ ...owner, status: 'completed' }), models.Hunt.countDocuments({ ...owner, 'completion.platinum': true }),
    models.LibraryGame.countDocuments({ ...owner, $or: wishlistConditions }), models.LibraryGame.countDocuments(owner),
  ])
  const otherIds = hunts.map(h => h.gameId).filter(id => !recent.some(g => String(g._id) === String(id)))
  const other = otherIds.length ? await models.LibraryGame.find({ ...owner, _id: { $in: otherIds } }).select('title cover releaseYear').lean() : []
  return { games: [...recent, ...other], hunts, copies: [], hardware: [], overview: {
    ownedTitles: copies[0]?.distinct ?? 0, copyCount: copies[0]?.units ?? 0,
    ownedPlatforms: hardware[0]?.distinct ?? 0, unitCount: hardware[0]?.units ?? 0, hasInProgressHunt: Boolean(inProgress), completed, platinums, wished, total,
  } }
}
module.exports = { libraryPage, overviewData }
