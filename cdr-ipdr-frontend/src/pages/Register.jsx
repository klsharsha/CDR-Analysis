import React from 'react'
import { useForm } from 'react-hook-form'
import { Box, Paper, TextField, Button, Typography, Stack, Alert } from '@mui/material'
import { registerUser } from '../services/api'
import { Link, useNavigate } from 'react-router-dom'

export default function Register() {
  const navigate = useNavigate()
  const { register, handleSubmit, watch } = useForm()
  const [error, setError] = React.useState('')
  const [success, setSuccess] = React.useState('')

  const onSubmit = async (data) => {
    try {
      setError(''); setSuccess('')
      if (data.password !== data.confirm) {
        setError('Passwords do not match')
        return
      }
      // eslint-disable-next-line no-console
      console.debug('[Register] submit', { username: data.username })
      const res = await registerUser({ name: data.name, username: data.username, password: data.password })
      // eslint-disable-next-line no-console
      console.debug('[Register] success', res.status)
      setSuccess('Account created. Please login.')
      setTimeout(() => navigate('/login'), 600)
    } catch (e) {
      const detail = e.response?.data?.detail || 'Registration failed'
      setError(detail)
      // eslint-disable-next-line no-console
      console.error('[Register] error', detail)
    }
  }

  return (
    <Box sx={{ display:'flex', justifyContent:'center', alignItems:'center', height:'100vh', p:2 }}>
      <Paper sx={{ p:4, width: 380 }} elevation={3}>
        <Typography variant="h5" gutterBottom>📝 Register New User</Typography>
        {error && <Alert severity="error" sx={{ mb:2 }}>{error}</Alert>}
        {success && <Alert severity="success" sx={{ mb:2 }}>{success}</Alert>}
        <form onSubmit={handleSubmit(onSubmit)}>
          <Stack spacing={2}>
            <TextField label="Full Name" {...register('name', { required:true })} />
            <TextField label="Username" {...register('username', { required:true })} />
            <TextField label="Password" type="password" {...register('password', { required:true })} />
            <TextField label="Confirm Password" type="password" {...register('confirm', { required:true })} />
            <Button type="submit" variant="contained">Create Account</Button>
            <Typography variant="body2">Have an account? <Link to="/login">Login</Link></Typography>
          </Stack>
        </form>
      </Paper>
    </Box>
  )
}
