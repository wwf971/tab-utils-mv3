(() => {
  const api = globalThis.TabSnapshot

  api.captureSnapshotData = async (config, eventSequenceCutoff) => {
    const tree = await api.refreshBrowserState()
    const snapshotGenerateAtMs = Date.now()
    const snapshotId = api.createId(snapshotGenerateAtMs)
    const snapshot = {
      schemaVersion: 1,
      snapshotId,
      browserRunId: tree.browserRunId,
      snapshotGenerateAtMs,
      snapshotGenerateAtText: api.formatTime(snapshotGenerateAtMs),
      snapshotCaptureStartAtMs: tree.stateObserveStartAtMs,
      snapshotCaptureEndAtMs: snapshotGenerateAtMs,
      eventSequenceCutoff,
      windowFocusedSourceId: tree.windowFocusedSourceId,
      tabFocusedSourceId: tree.tabFocusedSourceId,
      metadata: {
        ...tree.metadata,
        snapshotSizeByte: 0,
      },
      windows: tree.windows
    }
    const snapshotSizeInput = api.cloneValue(snapshot)
    delete snapshotSizeInput.metadata.snapshotSizeByte
    snapshot.metadata.snapshotSizeByte = api.encodeSizeByte(snapshotSizeInput)
    return snapshot
  }

  api.createSnapshotNow = async () => {
    const config = await api.getConfig()
    const eventSequenceCutoff = await api.closeEventChunkActive()
    const snapshot = await api.captureSnapshotData(config, eventSequenceCutoff)
    const storageKey = api.getSnapshotStorageKey(snapshot.snapshotId)

    await chrome.storage.local.set({ [storageKey]: snapshot })
    const resultVerify = await chrome.storage.local.get(storageKey)
    if (resultVerify[storageKey]?.snapshotId !== snapshot.snapshotId) {
      throw new Error('Snapshot validation failed after storage write')
    }

    const catalog = await api.getSnapshotCatalog()
    catalog.snapshotItems.unshift({
      snapshotId: snapshot.snapshotId,
      storageKey,
      browserRunId: snapshot.browserRunId,
      snapshotGenerateAtMs: snapshot.snapshotGenerateAtMs,
      snapshotGenerateAtText: snapshot.snapshotGenerateAtText,
      windowCountTotal: snapshot.metadata.windowCountTotal,
      tabCountTotal: snapshot.metadata.tabCountTotal,
      snapshotSizeByte: snapshot.metadata.snapshotSizeByte,
      isPinned: false
    })
    await api.setSnapshotCatalog(catalog)

    await api.cleanEventChunks(snapshot.snapshotGenerateAtMs, config.eventOverlapMinute)
    const maintenance = await api.refreshStorageUsage()
    await api.updateMaintenance({
      ...maintenance,
      snapshotLastSuccessAtMs: snapshot.snapshotGenerateAtMs,
      snapshotLastSuccessAtText: snapshot.snapshotGenerateAtText,
      snapshotLastErrorAtMs: null,
      snapshotLastErrorText: null
    })
    api.notifyRecoveryChanged({
      browserRunId: snapshot.browserRunId,
      snapshotId: snapshot.snapshotId,
      changeType: 'snapshot'
    })
    return snapshot
  }

  // a snapshot brought into this browser from elsewhere (a copy kept in the cloud): written and
  // listed as one taken here, pinned so the cleaning keeps it until it is unpinned. one listed
  // already (the same snapshotId) is left as it is
  api.importSnapshotNow = async (snapshot) => {
    if (!snapshot || typeof snapshot.snapshotId !== 'string' || !Array.isArray(snapshot.windows)) {
      throw new Error('This is not a snapshot of Tab Utils (no snapshotId, no windows)')
    }
    const catalog = await api.getSnapshotCatalog()
    if (catalog.snapshotItems.some((item) => item.snapshotId === snapshot.snapshotId)) {
      return { isNew: false, snapshotId: snapshot.snapshotId }
    }
    const storageKey = api.getSnapshotStorageKey(snapshot.snapshotId)
    const metadata = snapshot.metadata ?? {}
    const sizeByte = metadata.snapshotSizeByte ?? api.encodeSizeByte(snapshot)
    await chrome.storage.local.set({ [storageKey]: snapshot })
    const tabCountTotal = metadata.tabCountTotal ?? snapshot.windows.reduce((sum, window) => sum + (window.tabs?.length ?? 0), 0)
    catalog.snapshotItems.push({
      snapshotId: snapshot.snapshotId,
      storageKey,
      browserRunId: snapshot.browserRunId ?? '',
      snapshotGenerateAtMs: snapshot.snapshotGenerateAtMs ?? 0,
      snapshotGenerateAtText: snapshot.snapshotGenerateAtText ?? snapshot.snapshotId,
      windowCountTotal: metadata.windowCountTotal ?? snapshot.windows.length,
      tabCountTotal,
      snapshotSizeByte: sizeByte,
      isPinned: true
    })
    // the newest first, as the catalog is kept
    catalog.snapshotItems.sort((one, other) => (other.snapshotGenerateAtMs ?? 0) - (one.snapshotGenerateAtMs ?? 0))
    await api.setSnapshotCatalog(catalog)
    await api.refreshStorageUsage()
    return { isNew: true, snapshotId: snapshot.snapshotId }
  }

  api.importSnapshot = (snapshot) => api.enqueueStorageTask(() => api.importSnapshotNow(snapshot))

  api.createSnapshot = () => api.enqueueStorageTask(async () => {
    try {
      return await api.createSnapshotNow()
    } catch (error) {
      await api.recordSnapshotError(error)
      throw error
    }
  })
})()
