import React, { createContext, useContext, useState, useEffect } from 'react'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => localStorage.getItem('cdr_token'))
  const [user, setUser] = useState(() => localStorage.getItem('cdr_user'))

  useEffect(() => {
    if (token) localStorage.setItem('cdr_token', token)
    else localStorage.removeItem('cdr_token')
  }, [token])

  useEffect(() => {
    if (user) localStorage.setItem('cdr_user', user)
    else localStorage.removeItem('cdr_user')
  }, [user])

  const logout = () => {
    setToken(null)
    setUser(null)
  }

  return (
    <AuthContext.Provider value={{ token, setToken, user, setUser, logout }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  return useContext(AuthContext)
}
