const milestoneKeys = ['platinum', 'base', 'all', 'manual']

function huntProgressChanged(previous, next) {
  return (previous?.earned ?? 0) !== next.earned ||
    milestoneKeys.some(key => Boolean(previous?.completion?.[key]) !== Boolean(next.completion?.[key]))
}

function notebookProgressChanged(previous, next) {
  return ['trophies', 'items'].some(key => {
    const before = new Map(previous?.[key]?.map(entry => [entry.id, entry]))
    return next[key].some(entry => {
      const old = before.get(entry.id)
      return entry.done !== (old?.done ?? false) ||
        (entry.type === 'counter' && entry.current !== (old?.type === 'counter' ? old.current : 0))
    })
  })
}

// Older hunts only have a general edit time. Capture it once for hunts
// that already have progress, before any other startup migrations edit them.
async function migrateHuntProgress(models) {
  const hasProgress = [
    { earned: { $gt: 0 } },
    ...milestoneKeys.map(key => ({ [`completion.${key}`]: true })),
  ]
  for (const key of ['notebook.trophies', 'notebook.items']) {
    hasProgress.push({ [key]: { $elemMatch: { $or: [{ done: true }, { type: 'counter', current: { $gt: 0 } }] } } })
  }
  await models.Hunt.updateMany({ lastProgressAt: { $exists: false }, $or: hasProgress }, [
    { $set: { lastProgressAt: { $ifNull: ['$updatedAt', '$createdAt'] } } },
  ], { timestamps: false })
}

module.exports = { huntProgressChanged, notebookProgressChanged, migrateHuntProgress }
