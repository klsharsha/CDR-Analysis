import React, { useEffect, useState } from 'react'
import { Box, Typography, Paper, TextField, Button, Stack, Alert } from '@mui/material'
import { fetchCdr } from '../services/api'

export default function LinkAnalysis() {
  const [number1, setNumber1] = useState('')
  const [number2, setNumber2] = useState('')
  const [commonContacts, setCommonContacts] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const findCommonContacts = async () => {
    if (!number1 || !number2) {
      setError('Please enter both phone numbers')
      return
    }
    
    setLoading(true)
    setError('')
    try {
      // Fetch all CDR records for both numbers
      const res1 = await fetchCdr({ term: number1 })
      const res2 = await fetchCdr({ term: number2 })
      
      const records1 = res1.data.records || []
      const records2 = res2.data.records || []
      
      // Extract contacts for number1
      const contacts1 = new Set()
      records1.forEach(r => {
        if (r.caller === number1) contacts1.add(r.callee)
        if (r.callee === number1) contacts1.add(r.caller)
      })
      
      // Extract contacts for number2
      const contacts2 = new Set()
      records2.forEach(r => {
        if (r.caller === number2) contacts2.add(r.callee)
        if (r.callee === number2) contacts2.add(r.caller)
      })
      
      // Find intersection (common contacts)
      const common = [...contacts1].filter(c => contacts2.has(c) && c !== number1 && c !== number2)
      setCommonContacts(common)
      
    } catch (e) {
      setError(e.response?.data?.detail || 'Failed to analyze links')
    } finally {
      setLoading(false)
    }
  }

  return (
    <Box>
      <Typography variant="h5" gutterBottom>🕵‍♂ Link Analysis</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Find common contacts between two phone numbers to identify potential connections
      </Typography>
      
      <Paper sx={{ p: 3, mb: 2 }}>
        <Stack spacing={2}>
          <TextField 
            label="Phone Number 1" 
            value={number1} 
            onChange={e => setNumber1(e.target.value)}
            placeholder="+919876543210"
          />
          <TextField 
            label="Phone Number 2" 
            value={number2} 
            onChange={e => setNumber2(e.target.value)}
            placeholder="+919123456789"
          />
          <Button 
            variant="contained" 
            onClick={findCommonContacts} 
            disabled={loading}
          >
            {loading ? 'Analyzing...' : 'Find Common Contacts'}
          </Button>
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </Paper>

      {commonContacts.length > 0 && (
        <Paper sx={{ p: 3 }}>
          <Typography variant="h6" gutterBottom>
            Common Contacts Found: {commonContacts.length}
          </Typography>
          <Stack spacing={1}>
            {commonContacts.map((contact, i) => (
              <Box key={i} sx={{ p: 1, bgcolor: 'action.hover', borderRadius: 1 }}>
                <Typography variant="body1" fontFamily="monospace">{contact}</Typography>
              </Box>
            ))}
          </Stack>
        </Paper>
      )}
      
      {!loading && commonContacts.length === 0 && number1 && number2 && !error && (
        <Alert severity="info">No common contacts found between these numbers</Alert>
      )}
    </Box>
  )
}
