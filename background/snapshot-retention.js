(() => {
  const api = globalThis.TabSnapshot

  const getTierIndex = (ageMinute, tiers) => {
    const index = tiers.findIndex((tier) => (
      tier.ageMaxMinute === null || ageMinute < tier.ageMaxMinute
    ))
    return index === -1 ? tiers.length - 1 : index
  }

  // Decide which snapshots to delete so that, inside each age tier, kept
  // snapshots are at least the tier spacing apart.
  //
  // Each tier is walked from its oldest snapshot toward its newest, and the
  // oldest snapshot of the tier is the anchor that is always kept. Snapshots
  // enter a tier at its young side (by aging out of the previous tier) and
  // leave at its old side, so the anchor only changes when it leaves the tier,
  // and the set of kept snapshots stays stable from one cleaning run to the
  // next. Anchoring on the newest snapshot of a tier instead would be
  // unstable: a newer snapshot enters the tier at every run, becomes the new
  // anchor, and the previously kept one (only one previous-tier spacing older
  // than it) gets deleted, so the tier never accumulates anything.
  api.getSnapshotIdsDeleteByRetention = (snapshotItems, config, timeNowMs = Date.now()) => {
    const itemsOldestFirst = [...snapshotItems].sort(
      (itemA, itemB) => itemA.snapshotGenerateAtMs - itemB.snapshotGenerateAtMs
    )
    if (itemsOldestFirst.length <= 1) return []

    const itemsByTier = config.retentionTiers.map(() => [])
    for (const item of itemsOldestFirst) {
      const ageMinute = Math.max(0, (timeNowMs - item.snapshotGenerateAtMs) / 60000)
      itemsByTier[getTierIndex(ageMinute, config.retentionTiers)].push(item)
    }

    const itemNewest = itemsOldestFirst[itemsOldestFirst.length - 1]
    const snapshotIdsKeep = new Set([itemNewest.snapshotId])
    for (let tierIndex = 0; tierIndex < itemsByTier.length; tierIndex += 1) {
      const itemsTier = itemsByTier[tierIndex]
      if (itemsTier.length === 0) continue
      const spacingMs = config.retentionTiers[tierIndex].spacingMinMinute * 60000
      let itemKeptLast = itemsTier[0]
      snapshotIdsKeep.add(itemKeptLast.snapshotId)
      for (const item of itemsTier.slice(1)) {
        if (item.isPinned === true) {
          snapshotIdsKeep.add(item.snapshotId)
          itemKeptLast = item
          continue
        }
        if (item.snapshotGenerateAtMs - itemKeptLast.snapshotGenerateAtMs >= spacingMs) {
          snapshotIdsKeep.add(item.snapshotId)
          itemKeptLast = item
        }
      }
    }

    return itemsOldestFirst
      .filter((item) => !snapshotIdsKeep.has(item.snapshotId))
      .map((item) => item.snapshotId)
  }

  api.cleanSnapshotsByRetention = async () => {
    const [catalog, config] = await Promise.all([
      api.getSnapshotCatalog(),
      api.getConfig()
    ])
    const snapshotIdsDelete = api.getSnapshotIdsDeleteByRetention(
      catalog.snapshotItems,
      config
    )
    if (snapshotIdsDelete.length > 0) {
      await api.deleteSnapshots(snapshotIdsDelete)
    }
    const timeMs = Date.now()
    await api.updateMaintenance({ retentionLastAtMs: timeMs })
    return {
      snapshotCountDeleted: snapshotIdsDelete.length,
      snapshotIdsDeleted: snapshotIdsDelete
    }
  }
})()
