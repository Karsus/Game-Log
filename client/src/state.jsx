import React, { createContext, useContext, useEffect, useState, useRef, useCallback } from 'react'
import { api } from './lib/api'
import { useMembershipClock } from './lib/useMembershipClock'
const Context = createContext(null)
export function AppProvider({ children, overviewOnly = false }) {
  const [user, setUser] = useState(null), [data, setData] = useState(null), [loading, setLoading] = useState(true), [error, setError] = useState(''), [notice, setNotice] = useState(''), [demoMode, setDemoMode] = useState(false)
  const [loginBannerPending, setLoginBannerPending] = useState(false)
  const consumeLoginBanner = useCallback(() => setLoginBannerPending(false), [])
  const membershipNow = useMembershipClock(user?.memberships?.timeZone)
  const overviewRequested = useRef(overviewOnly), requestId = useRef(0)
  overviewRequested.current = overviewOnly
  const reload = useCallback(async () => {
    const id = ++requestId.current
    const next = await api(overviewRequested.current ? '/bootstrap?view=library' : '/bootstrap')
    if (id === requestId.current) { setData(next); setUser(next.user) }
    return next
  }, [])
  const needsFullData = Boolean(data?.overview && !overviewOnly)
  useEffect(() => {
    if (!needsFullData || loading || error) return
    let active = true
    reload().catch(e => { if (active) setError(e.message) })
    return () => { active = false }
  }, [needsFullData, loading, error, reload])
  async function initialize({ showLoginBanner = false } = {}) {
    setLoading(true); setError(''); setLoginBannerPending(false)
    try {
      const session = await api('/auth/session'); setDemoMode(session.demoMode); setUser(session.user)
      if (session.user) { await reload(); setLoginBannerPending(showLoginBanner === true) }
      else setData(null)
    }
    catch (e) { setError(e.message) } finally { setLoading(false) }
  }
  const started = useRef(false)
  useEffect(() => { if (!started.current) { started.current = true; initialize() } }, [])
  useEffect(() => { document.documentElement.dataset.theme = user?.preferences?.theme || 'dark' }, [user?.preferences?.theme])
  useEffect(() => { if (!notice) return; const timer = setTimeout(() => setNotice(''), 4000); return () => clearTimeout(timer) }, [notice])
  async function mutate(path, method, value, message) {
    const result = await api(path, method, value)
    await reload()
    if (message) setNotice(message)
    return result
  }
  async function preferences(patch) {
    const result = await api('/preferences', 'PUT', { ...user.preferences, ...patch })
    setUser(old => old ? { ...old, preferences: result.preferences } : old)
    setData(old => old?.user ? { ...old, user: { ...old.user, preferences: result.preferences } } : old)
  }
  async function saveMemberships(value) {
    const result = await api('/memberships', 'PUT', value)
    setUser(old => old ? { ...old, memberships: result.memberships } : old)
    setData(old => old?.user ? { ...old, user: { ...old.user, memberships: result.memberships } } : old)
    setNotice('Memberships updated')
    return result
  }
  async function logout() { await api('/auth/logout', 'POST'); requestId.current++; setLoginBannerPending(false); setUser(null); setData(null); await api('/auth/session') }
  return <Context.Provider value={{ user, data, demoMode, loading: loading || (needsFullData && !error), error, initialize, reload, mutate, preferences, saveMemberships, membershipNow, logout, notice, notify: setNotice, loginBannerPending, consumeLoginBanner }}>{children}</Context.Provider>
}
export const useApp = () => useContext(Context)
