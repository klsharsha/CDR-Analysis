import React, { useState } from 'react'
import { Box, Typography, Paper, TextField, Button, Stack } from '@mui/material'
import { askAI } from '../services/api'

export default function AskAI() {
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState('')
  const [loading, setLoading] = useState(false)

  const submit = async () => {
    if (!question.trim()) return
    setLoading(true)
    try {
      const res = await askAI({ question })
      setAnswer(res.data.answer)
    } catch (e) {
      setAnswer(e.response?.data?.detail || 'AI request failed')
    } finally {
      setLoading(false)
    }
  }

  return (
    <Box>
      <Typography variant="h5" gutterBottom>🤖 Ask Your Data with AI</Typography>
      <Paper sx={{ p:2 }}>
        <Stack spacing={2}>
          <TextField label="Your question" multiline minRows={3} value={question} onChange={e => setQuestion(e.target.value)} placeholder="e.g., What are the most common call types?" />
          <Button variant="contained" onClick={submit} disabled={loading}>Submit to AI</Button>
          {answer && (
            <Box>
              <Typography variant="subtitle1">AI Analysis</Typography>
              <Typography whiteSpace="pre-line">{answer}</Typography>
            </Box>
          )}
        </Stack>
      </Paper>
    </Box>
  )
}
