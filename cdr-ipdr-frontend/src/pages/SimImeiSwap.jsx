import React, { useState } from 'react'
import { Box, Typography, Paper, TextField, Button, Stack, Alert, Table, TableHead, TableBody, TableRow, TableCell } from '@mui/material'
import { fetchCdr } from '../services/api'

export default function SimImeiSwap() {
  const [phoneNumber, setPhoneNumber] = useState('')
  const [imeiChanges, setImeiChanges] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const analyzeSwaps = async () => {
    if (!phoneNumber) {
      setError('Please enter a phone number')
      return
    }
    
    setLoading(true)
    setError('')
    try {
      const res = await fetchCdr({ term: phoneNumber })
      const records = res.data.records || []
      
      // Sort by timestamp
      records.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp))
      
      // Track IMEI changes
      const changes = []
      let lastImei = null
      let lastTimestamp = null
      
      records.forEach(r => {
        const currentImei = r.imei
        const currentTime = r.timestamp
        
        if (lastImei && lastImei !== currentImei) {
          changes.push({
            timestamp: currentTime,
            oldImei: lastImei,
            newImei: currentImei,
            caller: r.caller,
            callee: r.callee
          })
        }
        
        lastImei = currentImei
        lastTimestamp = currentTime
      })
      
      setImeiChanges(changes)
      
    } catch (e) {
      setError(e.response?.data?.detail || 'Failed to analyze SIM/IMEI swaps')
    } finally {
      setLoading(false)
    }
  }

  return (
    <Box>
      <Typography variant="h5" gutterBottom>📱 SIM/IMEI Swap Analysis</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Track when a phone number switches to a different handset (IMEI change)
      </Typography>
      
      <Paper sx={{ p: 3, mb: 2 }}>
        <Stack spacing={2}>
          <TextField 
            label="Phone Number" 
            value={phoneNumber} 
            onChange={e => setPhoneNumber(e.target.value)}
            placeholder="+919876543210"
          />
          <Button 
            variant="contained" 
            onClick={analyzeSwaps} 
            disabled={loading}
          >
            {loading ? 'Analyzing...' : 'Analyze IMEI Changes'}
          </Button>
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </Paper>

      {imeiChanges.length > 0 && (
        <Paper sx={{ p: 3 }}>
          <Typography variant="h6" gutterBottom>
            IMEI Changes Detected: {imeiChanges.length}
          </Typography>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Timestamp</TableCell>
                <TableCell>Old IMEI</TableCell>
                <TableCell>New IMEI</TableCell>
                <TableCell>Call Details</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {imeiChanges.map((change, i) => (
                <TableRow key={i}>
                  <TableCell>{new Date(change.timestamp).toLocaleString()}</TableCell>
                  <TableCell fontFamily="monospace">{change.oldImei}</TableCell>
                  <TableCell fontFamily="monospace">{change.newImei}</TableCell>
                  <TableCell>{change.caller} → {change.callee}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Paper>
      )}
      
      {!loading && imeiChanges.length === 0 && phoneNumber && !error && (
        <Alert severity="info">No IMEI changes detected for this number</Alert>
      )}
    </Box>
  )
}
