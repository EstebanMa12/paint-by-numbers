import { Route, Routes } from 'react-router-dom'
import { AssistantPage } from './pages/AssistantPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { StudioPage } from './pages/StudioPage'

export default function App() {
  return (
    <div className="app-shell">
      <Routes>
        <Route path="/" element={<StudioPage />} />
        <Route path="/p/:id" element={<AssistantPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </div>
  )
}
