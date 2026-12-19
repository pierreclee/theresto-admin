import '@testing-library/jest-dom'
import { configure } from '@testing-library/react'

// Suite complète en parallèle : les attentes (waitFor, findBy…) laissent 3 s au rendu.
configure({ asyncUtilTimeout: 3000 })

// Suppress console errors in tests for cleaner output
global.console.error = jest.fn()
global.console.warn = jest.fn()
