import { Route, Routes } from 'react-router-dom'
import { AssistantPage } from './pages/AssistantPage'
import { StudioPage } from './pages/StudioPage'

export default function App() {
  return (
    <div className="app-shell">
      <Routes>
        <Route path="/" element={<StudioPage />} />
        <Route path="/p/:id" element={<AssistantPage />} />
      </Routes>
    </div>
  )
}
