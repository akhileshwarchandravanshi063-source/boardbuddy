import { Link, Route, Routes } from 'react-router-dom';
import { RequireAuth } from './auth';
import { AuthPage } from './pages/AuthPage';
import { BoardPage } from './pages/BoardPage';
import { Dashboard } from './pages/Dashboard';
import { Landing } from './pages/Landing';

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<AuthPage mode="login" />} />
      <Route path="/signup" element={<AuthPage mode="signup" />} />
      <Route path="/boards" element={<RequireAuth><Dashboard /></RequireAuth>} />
      <Route path="/b/:code" element={<RequireAuth><BoardPage /></RequireAuth>} />
      <Route
        path="*"
        element={
          <div className="page-center">
            <h1>Page not found</h1>
            <Link className="btn btn-primary" to="/">Go home</Link>
          </div>
        }
      />
    </Routes>
  );
}
