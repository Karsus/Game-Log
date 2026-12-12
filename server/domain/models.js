const { Schema } = require('mongoose')
const { GAME_PASS_TIERS, PS_PLUS_TIERS, SUBSCRIPTION_SERVICES, membershipDefaults } = require('./memberships')
const { emptyNotebook } = require('./notebook')
const { STOREFRONT_IDS } = require('./storefronts')
function createModels(connection) {
  const opts = { timestamps: true, strict: 'throw', optimisticConcurrency: true }
  const owner = { type: Schema.Types.ObjectId, required: true, index: true }
  const acquisition = { acquiredOn: String, price: Number, currency: String, condition: String, state: String, location: String, lentTo: String, notes: String }
  const membership = tiers => new Schema({ tier: { type: String, enum: ['none', ...tiers], default: 'none' }, activeUntil: { type: String, default: null } }, { _id: false, strict: 'throw' })
  const memberships = new Schema({ timeZone: { type: String, default: null }, gamePass: { type: membership(GAME_PASS_TIERS), default: () => ({ tier: 'none', activeUntil: null }) }, psPlus: { type: membership(PS_PLUS_TIERS), default: () => ({ tier: 'none', activeUntil: null }) } }, { _id: false, strict: 'throw' })
  const schemas = {
    Account: new Schema({ name: String, email: { type: String, unique: true }, passwordHash: { type: String, select: false }, preferences: { type: Schema.Types.Mixed, default: () => ({ theme: 'dark', catalog: null, hunts: null }) }, memberships: { type: memberships, default: membershipDefaults }, resetHash: { type: String, select: false }, resetExpires: { type: Date, select: false } }, opts),
    PlatformRecord: new Schema({ _id: String, userId: { type: Schema.Types.ObjectId, default: null }, name: String, manufacturer: String, service: String, igdbId: Number, variants: [String] }, opts),
    LibraryGame: new Schema({ userId: owner, title: String, normalizedTitleKey: { type: String, select: false }, igdbIdentity: { type: Number, select: false }, description: String, cover: String, developer: String, publisher: String, genres: [String], releaseYear: Number, releases: [{ _id: false, platformId: String, date: String }], subscriptions: [{ _id: false, service: { type: String, enum: SUBSCRIPTION_SERVICES, required: true } }], igdbId: Number, sourceUrl: String, wishlist: Boolean, wishlistPlatforms: [String], showOnBoard: Boolean, rating: Number, notes: String }, opts),
    GameCopy: new Schema({ userId: owner, gameId: { type: Schema.Types.ObjectId, required: true, index: true }, platformId: String, format: String, storefront: { type: String, enum: ['', ...STOREFRONT_IDS], default: '' }, storefrontOther: { type: String, trim: true, maxlength: 100, default: '', required: function () { return this.storefront === 'other' } }, edition: String, region: String, packaging: String, ...acquisition }, opts),
    HardwareUnit: new Schema({ userId: owner, platformId: String, nickname: String, model: String, color: String, storage: String, region: String, serial: String, image: String, ...acquisition }, opts),
    Hunt: new Schema({ userId: owner, gameId: { type: Schema.Types.ObjectId, required: true, index: true }, platformId: String, service: String, variant: String, expectedDifficulty: { type: Number, min: 1, max: 10, validate: { validator: value => value == null || Number.isInteger(value), message: 'Difficulty must be a whole number' } }, expectedHours: Number, status: String, hasAchievements: Boolean, hasPlatinum: Boolean, goal: String, earned: Number, total: Number, lastProgressAt: { type: Date, default: null }, completion: { platinum: Boolean, base: Boolean, all: Boolean, manual: Boolean, completedOn: String }, notes: String, notebook: { type: Schema.Types.Mixed, default: emptyNotebook } }, opts),
  }
  schemas.Hunt.index({ userId: 1, lastProgressAt: -1, _id: 1 })
  schemas.Hunt.index({ userId: 1, gameId: 1, platformId: 1, service: 1, variant: 1 }, { unique: true })
  schemas.LibraryGame.index({ userId: 1, title: 1 })
  // Existing duplicates stay intact and editable. New games and identity changes
  // acquire these keys; preflight checks also cover older, unkeyed records.
  schemas.LibraryGame.index({ userId: 1, normalizedTitleKey: 1 }, { name: 'unique_game_title_per_owner', unique: true, partialFilterExpression: { normalizedTitleKey: { $type: 'string' } } })
  schemas.LibraryGame.index({ userId: 1, igdbIdentity: 1 }, { name: 'unique_game_igdb_per_owner', unique: true, partialFilterExpression: { igdbIdentity: { $type: 'number' } } })
  return Object.fromEntries(Object.entries(schemas).map(([name, schema]) => [name, connection.models[name] || connection.model(name, schema)]))
}
module.exports = { createModels }
