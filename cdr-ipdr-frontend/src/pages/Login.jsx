import React from 'react'
import { useForm } from 'react-hook-form'
import { Box, Paper, TextField, Button, Typography, Stack, Alert, Chip } from '@mui/material'
import { login } from '../services/api'
import { useAuth } from '../context/AuthContext'
import { useNavigate, Link } from 'react-router-dom'

export default function Login() {
  const { setToken, setUser } = useAuth()
  const navigate = useNavigate()
  const { register, handleSubmit } = useForm()

  const [error, setError] = React.useState('')

  const onSubmit = async (data) => {
    try {
      setError('')
      // eslint-disable-next-line no-console
      console.debug('[Login] attempt', { username: data.username })
      const res = await login(data)
      // eslint-disable-next-line no-console
      console.debug('[Login] success', res.status)
      setToken(res.data.token)
      setUser(res.data.name)
      navigate('/upload')
    } catch (e) {
      const detail = e.response?.data?.detail || 'Login failed'
      setError(detail)
      // eslint-disable-next-line no-console
      console.error('[Login] error', detail)
    }
  }
  // Read mock flag from env
  const useMock = true;

  // If mock auth is enabled, auto-sign-in and skip the login UI entirely
  React.useEffect(() => {
    if (useMock) {
      // eslint-disable-next-line no-console
      console.debug('[Login] mock mode – auto sign-in and redirect')
      setToken('mock-token')
      setUser('Mock User')
      navigate('/upload', { replace: true })
    }
  }, [useMock, setToken, setUser, navigate])
  const mockList = [
    { u:'admin', p:'admin123' },
    { u:'investigator', p:'Inv3stig@tor!' },
    { u:'analyst', p:'Analyst#2025' },
    { u:'demo', p:'DemoUser1!' }
  ]

  // When mock is on, we immediately redirect; render nothing
  if (useMock) return null

  return (
    <Box sx={{ display:'flex', justifyContent:'center', alignItems:'center', height:'100vh', p:2 }}>
      <Paper sx={{ p:4, width: 380 }} elevation={3}>
        <Typography variant="h5" gutterBottom>📡 Investigator Login {useMock && <Chip size="small" color="warning" label="MOCK" />}</Typography>
        {useMock && (
          <Alert severity="info" sx={{ mb:2 }}>Mock auth enabled – backend calls are skipped. Use one of the credentials below or register a new mock user.</Alert>
        )}
        {error && <Alert severity="error" sx={{ mb:2 }}>{error}</Alert>}
        {useMock && (
          <Stack direction="row" spacing={1} flexWrap="wrap" sx={{ mb:2 }}>
            {mockList.map(m => (
              <Chip key={m.u} label={`${m.u} / ${m.p}`} onClick={() => {
                // quick fill
                document.querySelector('input[name="username"]').value = m.u
                document.querySelector('input[name="password"]').value = m.p
              }} />
            ))}
          </Stack>
        )}
        <form onSubmit={handleSubmit(onSubmit)}>
          <Stack spacing={2}>
            <TextField label="Username" {...register('username', { required:true })} />
            <TextField label="Password" type="password" {...register('password', { required:true })} />
            <Button type="submit" variant="contained">Login</Button>
            <Typography variant="body2">No account? <Link to="/register">Register</Link></Typography>
          </Stack>
        </form>
      </Paper>
    </Box>
  )
}
