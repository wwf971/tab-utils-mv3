(() => {
  const api = globalThis.TabSnapshot
  if (api.isSnapshotMainRegistered) return
  api.isSnapshotMainRegistered = true

  const getStateRefreshed = async () => {
    await api.refreshStorageUsage()
    return api.getSnapshotState()
  }

  const runCommand = async (message) => {
    if (message.action === 'snapshotGetState') {
      return { success: true, state: await api.getSnapshotState() }
    }
    if (message.action === 'snapshotRefreshState') {
      return { success: true, state: await getStateRefreshed() }
    }
    if (message.action === 'snapshotGet') {
      return {
        success: true,
        snapshot: await api.getSnapshot(message.snapshotId)
      }
    }
    if (message.action === 'snapshotCreate') {
      await api.createSnapshot()
      await api.resetSnapshotAndCleanAlarms()
      return { success: true, state: await api.getSnapshotState() }
    }
    if (message.action === 'snapshotImport') {
      const imported = await api.importSnapshot(message.snapshot)
      return { success: true, imported, state: await api.getSnapshotState() }
    }
    if (message.action === 'snapshotSetPinned') {
      await api.enqueueStorageTask(() => api.setSnapshotsPinned(
        message.snapshotIds,
        message.isPinned === true
      ))
      return { success: true, state: await api.getSnapshotState() }
    }
    if (message.action === 'snapshotDelete') {
      await api.enqueueStorageTask(() => api.deleteSnapshots(message.snapshotIds))
      return { success: true, state: await api.getSnapshotState() }
    }
    if (message.action === 'snapshotRestore') {
      const restoreResult = await api.restoreSnapshot(
        message.snapshotId,
        message.isBatchRestore === true
      )
      return {
        success: true,
        restoreResult,
        state: await api.getSnapshotState()
      }
    }
    if (message.action === 'snapshotGetRecoverySource') {
      return {
        success: true,
        recovery: await api.enqueueStorageTask(() => api.getRecoverySource())
      }
    }
    if (message.action === 'snapshotReplayRecovery') {
      return {
        success: true,
        recovery: await api.enqueueStorageTask(() => api.replayRecovery(
          message.snapshotId,
          message.eventSequenceEnd ?? null
        ))
      }
    }
    if (message.action === 'snapshotRestoreRecovery') {
      const restoreResult = await api.restoreRecoveredState(
        message.snapshotId,
        message.eventSequenceLast,
        message.isBatchRestore === true
      )
      return {
        success: true,
        restoreResult,
        state: await api.getSnapshotState()
      }
    }
    if (message.action === 'snapshotClean') {
      const cleanResult = await api.enqueueStorageTask(() => api.cleanSnapshotsByRetention())
      await api.refreshStorageUsage()
      return {
        success: true,
        cleanResult,
        state: await api.getSnapshotState()
      }
    }
    if (message.action === 'snapshotUpdateConfig') {
      await api.updateConfig(message.changes)
      await api.refreshStorageUsage()
      return { success: true, state: await api.getSnapshotState() }
    }
    if (message.action === 'browserStateGet') {
      const state = await api.getBrowserState()
      return {
        success: true,
        stateId: state.stateId,
        stateRevision: state.stateRevision,
        result: state
      }
    }
    if (message.action === 'browserStateRefresh') {
      const state = await api.refreshBrowserState()
      return {
        success: true,
        stateId: state.stateId,
        stateRevision: state.stateRevision,
        result: state
      }
    }
    if (message.action === 'browserStateQueryTabs') {
      const result = await api.queryBrowserTabs(message.query)
      return {
        success: true,
        stateId: result.stateId,
        stateRevision: result.stateRevision,
        result
      }
    }
    if (message.action === 'browserStateQueryTabContext') {
      const result = await api.queryBrowserTabContext(message.query)
      return {
        success: true,
        stateId: result.stateId,
        stateRevision: result.stateRevision,
        result
      }
    }
    if (message.action === 'browserStateGetTabsSelected') {
      return {
        success: true,
        result: await api.getBrowserTabsSelected(message.query)
      }
    }
    if (message.action === 'browserTabAction') {
      return {
        success: true,
        result: await api.runBrowserTabAction(message)
      }
    }
    if (message.action === 'browserWindowAction') {
      return {
        success: true,
        result: await api.runBrowserWindowAction(message)
      }
    }
    return null
  }

  const recordBrowserRunStart = async () => {
    if (!chrome.storage.session) return
    const result = await chrome.storage.session.get(api.runtimeStorageKey)
    const runtimeState = result[api.runtimeStorageKey] ?? {}
    if (runtimeState.isStartEventRecorded) return
    const browserRunId = await api.ensureBrowserRunId()
    await chrome.storage.session.set({
      [api.runtimeStorageKey]: {
        schemaVersion: 1,
        browserRunId,
        isStartEventRecorded: true
      }
    })
    api.recordBrowserEvent('browserRunStarted')
  }

  api.registerEventListeners()

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (
      message?.action === 'snapshotRecoveryChanged' ||
      message?.action === 'browserStateChanged'
    ) return false
    if (
      !message?.action?.startsWith('snapshot') &&
      !message?.action?.startsWith('browser')
    ) return false
    runCommand(message)
      .then((response) => sendResponse(response))
      .catch(async (error) => {
        await api.recordSnapshotError(error)
        sendResponse({ success: false, error: api.toErrorText(error) })
      })
    return true
  })

  if (chrome.alarms) {
    chrome.alarms.onAlarm.addListener((alarm) => {
      if (alarm.name === api.alarmName) {
        api.createSnapshot().catch(() => undefined)
        return
      }
      if (alarm.name === api.alarmNameClean) {
        api.enqueueStorageTask(async () => {
          await api.cleanSnapshotsByRetention()
          await api.refreshStorageUsage()
        }).catch(() => undefined)
        return
      }
      if (alarm.name === api.browserStateAlarmName) {
        api.getConfig().then((config) => {
          if (!config.isSnapshotEnabled) {
            return api.refreshBrowserState()
          }
          return undefined
        }).catch(() => undefined)
      }
    })
  }

  Promise.all([
    api.ensureSnapshotAlarm(),
    api.ensureCleanAlarm(),
    api.ensureBrowserStateAlarm(),
    api.ensureBrowserRunId(),
    recordBrowserRunStart(),
    api.refreshBrowserState()
  ]).catch(() => undefined)
})()
