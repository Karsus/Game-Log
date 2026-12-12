const express = require('express')
const { randomUUID } = require('node:crypto')
const v = require('./domain/validation')
const { asyncRoute: route, httpError, safeUser, reconcileHunt } = require('./domain/security')
const { saveHuntWithBoard } = require('./domain/hunt-persistence')
const { deleteGameWithRelations } = require('./domain/game-deletion')
const { normalizeNotebook } = require('./domain/notebook')
const { huntProgressChanged, notebookProgressChanged } = require('./domain/hunt-progress')
const { assertGameAvailable, gameIdentityKeys, gameIdentityChanged, gameResponse } = require('./domain/game-identity')
const { IMAGE_LIMITS } = require('./images')
const { libraryPage, overviewData } = require('./domain/catalog')
function createApi({ models: m, metadata, images }) {
  const router = express.Router()
  const userFilter = req => ({ userId: req.session.userId })
  function huntResponse(record) {
    const value = record.toObject ? record.toObject() : record
    return { ...value, notebook: normalizeNotebook(value.notebook) }
  }
  async function owned(Model, id, req) {
    v.objectId.parse(id)
    const value = await Model.findOne({ _id: id, ...userFilter(req) })
    if (!value) throw httpError(404, 'Record not found')
    return value
  }
  async function checkPlatform(id, req) {
    if (!await m.PlatformRecord.exists({ _id: id, $or: [{ userId: null }, userFilter(req)] })) throw httpError(400, 'Platform not found')
  }
  async function validateReferences(value, req) {
    if (value.platformId) await checkPlatform(value.platformId, req)
    if (value.gameId) await owned(m.LibraryGame, value.gameId, req)
    for (const id of new Set([...(value.wishlistPlatforms || []), ...(value.releases || []).map(r => r.platformId)])) await checkPlatform(id, req)
  }
  function saveOnBoard(save, gameId, req) {
    return saveHuntWithBoard({
      connection: m.Hunt.db,
      save,
      enableBoard: session => m.LibraryGame.updateOne({ _id: gameId, ...userFilter(req) }, { $set: { showOnBoard: true } }, { session }),
    })
  }
  router.get('/bootstrap', route(async (req, res) => {
    async function fullCollection() {
      const [games, copies, hardware, hunts] = await Promise.all([
        m.LibraryGame.find(userFilter(req)).sort({ createdAt: -1 }).lean(), m.GameCopy.find(userFilter(req)).lean(),
        m.HardwareUnit.find(userFilter(req)).lean(), m.Hunt.find(userFilter(req)).lean(),
      ])
      return { games: games.map(gameResponse), copies, hardware, hunts: hunts.map(huntResponse) }
    }
    const [user, platforms, collection] = await Promise.all([
      m.Account.findById(req.session.userId).lean(), m.PlatformRecord.find({ $or: [{ userId: null }, userFilter(req)] }).sort({ name: 1 }).lean(),
      req.query.view === 'library' ? overviewData(m, userFilter(req)) : fullCollection(),
    ])
    if (!user) throw httpError(401, 'Please sign in again')
    res.json({ user: safeUser(user), platforms, ...collection, metadataAvailable: metadata.configured, imageUploads: { available: images.configured, ...IMAGE_LIMITS } })
  }))
  router.get('/library/page', route(async (req, res) => res.json(await libraryPage(m, userFilter(req), req.query))))
  router.get('/library/identities', route(async (req, res) => {
    res.json(await m.LibraryGame.find(userFilter(req)).select('title igdbId').lean())
  }))
  router.get('/metadata/games', route(async (req, res) => {
    const query = v.z.string().trim().min(2).max(100).parse(req.query.q)
    res.json(await metadata.search(query))
  }))
  router.put('/preferences', route(async (req, res) => {
    const value = v.preferences.parse(req.body)
    const user = await m.Account.findByIdAndUpdate(req.session.userId, { $set: { preferences: value } }, { new: true })
    res.json(safeUser(user))
  }))
  router.put('/memberships', route(async (req, res) => {
    const value = v.membershipUpdate.parse(req.body)
    const user = await m.Account.findByIdAndUpdate(req.session.userId, { $set: { memberships: value } }, { new: true, runValidators: true })
    if (!user) throw httpError(401, 'Please sign in again')
    res.json(safeUser(user))
  }))
  router.post('/platforms', route(async (req, res) => {
    const value = v.platform.parse(req.body)
    res.status(201).json(await m.PlatformRecord.create({ ...value, _id: `custom-${randomUUID()}`, ...userFilter(req) }))
  }))
  for (const [path, Model, schema] of [['games', m.LibraryGame, v.game], ['copies', m.GameCopy, v.copy], ['hardware', m.HardwareUnit, v.hardware], ['hunts', m.Hunt, v.hunt]]) {
    router.post(`/${path}`, route(async (req, res) => {
      let value = schema.parse(req.body)
      await validateReferences(value, req)
      if (path === 'games') {
        await assertGameAvailable(Model, req.session.userId, value)
        value = { ...value, ...gameIdentityKeys(value) }
      }
      if (path === 'hunts') {
        value = reconcileHunt(value, req.body)
        if (huntProgressChanged(null, value)) value.lastProgressAt = new Date()
        const enableBoard = v.z.boolean().optional().parse(req.body.enableBoard)
        if (enableBoard) {
          const created = await saveOnBoard(async session => {
            const [hunt] = await Model.create([{ ...value, ...userFilter(req) }], { session })
            return hunt
          }, value.gameId, req)
          return res.status(201).json(huntResponse(created))
        }
      }
      const created = await Model.create({ ...value, ...userFilter(req) })
      res.status(201).json(path === 'hunts' ? huntResponse(created) : path === 'games' ? gameResponse(created) : created)
    }))
    router.patch(`/${path}/:id`, route(async (req, res) => {
      const doc = await owned(Model, req.params.id, req)
      const patch = Object.fromEntries(Object.entries(req.body).filter(([key]) => key in schema.shape))
      const existing = JSON.parse(JSON.stringify(doc))
      if (path === 'games' && Array.isArray(patch.wishlistPlatforms) && !('wishlist' in patch)) {
        // An unchanged empty list can belong to a game wishlisted without a platform.
        if (existing.wishlistPlatforms?.length || patch.wishlistPlatforms.length) patch.wishlist = false
      }
      let value = schema.parse({ ...existing, ...patch, ...(path === 'hunts' ? { completion: { ...existing.completion, ...patch.completion } } : {}) })
      if (path === 'hunts') {
        value = reconcileHunt(value, patch)
        if (huntProgressChanged(existing, value)) value.lastProgressAt = new Date()
      }
      await validateReferences(value, req)
      const changedGameIdentity = path === 'games' && gameIdentityChanged(existing, value)
      if (changedGameIdentity) {
        await assertGameAvailable(Model, req.session.userId, value, doc._id)
        value = { ...value, ...gameIdentityKeys(value) }
      }
      doc.set(value)
      if (changedGameIdentity && value.igdbIdentity === undefined) doc.markModified('igdbIdentity')
      if (path === 'hunts' && v.z.boolean().optional().parse(req.body.enableBoard)) {
        await saveOnBoard(session => doc.save({ session }), value.gameId, req)
      } else await doc.save()
      res.json(path === 'hunts' ? huntResponse(doc) : path === 'games' ? gameResponse(doc) : doc)
    }))
    router.delete(`/${path}/:id`, route(async (req, res) => {
      const doc = await owned(Model, req.params.id, req)
      if (path === 'games') {
        await deleteGameWithRelations({ models: m, userId: req.session.userId, gameId: doc._id })
      } else await doc.deleteOne()
      res.json({ ok: true })
    }))
  }
  router.put('/hunts/:id/notebook', route(async (req, res) => {
    const value = v.notebook.parse(req.body)
    const hunt = await owned(m.Hunt, req.params.id, req)
    const changes = { notebook: { ...value, revision: value.revision + 1 } }
    if (notebookProgressChanged(normalizeNotebook(hunt.notebook), value)) changes.lastProgressAt = new Date()
    const doc = await m.Hunt.findOneAndUpdate({ _id: req.params.id, ...userFilter(req), 'notebook.revision': value.revision }, { $set: changes, $inc: { __v: 1 } }, { new: true })
    if (!doc) throw httpError(409, 'This notebook changed in another window. Reload the latest version before saving again.')
    res.json(huntResponse(doc))
  }))
  router.post('/hunts/:id/copy-notebook', route(async (req, res) => {
    const source = await owned(m.Hunt, req.params.id, req)
    const value = v.z.object({ targetId: v.objectId, revision: v.z.number().int().nonnegative() }).parse(req.body)
    if (value.targetId === req.params.id) throw httpError(400, 'Choose a different hunt')
    const target = await owned(m.Hunt, value.targetId, req)
    const notebook = v.notebook.parse(source.notebook)
    notebook.trophies = notebook.trophies.map(trophy => ({ ...trophy, done: false, current: 0 }))
    notebook.items = notebook.items.map(i => ({ ...i, done: false, current: 0 }))
    notebook.revision = value.revision + 1
    const result = await m.Hunt.findOneAndUpdate({ _id: target._id, ...userFilter(req), 'notebook.revision': value.revision }, { $set: { notebook }, $inc: { __v: 1 } }, { new: true })
    if (!result) throw httpError(409, 'The destination notebook changed. Reload and try again.')
    res.json(huntResponse(result))
  }))
  return router
}
module.exports = { createApi }
